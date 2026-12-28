using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Vault.Api;

public static class Staff
{
    // ponytail: reviewers are a list of staff mobile numbers in configuration ("Reviewers"). Move to staff accounts
    // with their own sign-in and two-factor before launch.
    public static bool IsReviewer(IConfiguration cfg, string phone) => (cfg.GetSection("Reviewers").Get<string[]>() ?? []).Contains(phone);

    // ponytail: partner firms are also a list in configuration ("Partners": { "<mobile>": "<firm name>" }).
    public static string? PartnerFirm(IConfiguration cfg, string phone) => cfg[$"Partners:{phone}"];

    public static async Task SetName(VaultDb db, Guid userId, string name)
    {
        if (await db.Profiles.FirstOrDefaultAsync(p => p.UserId == userId) is { } p) p.Name = name;
        else db.Profiles.Add(new Profile { UserId = userId, Name = name });
    }

    public static async Task<string> NameOf(VaultDb db, Guid userId) =>
        await db.Profiles.Where(p => p.UserId == userId).Select(p => p.Name).FirstOrDefaultAsync()
        ?? "The owner of +91 " + Phones.Mask(await db.Users.Where(u => u.Id == userId).Select(u => u.Phone).FirstAsync());
}

public record ReleaseRequest(int Days, List<Guid>? Trusted);
public record ClaimRequest(string? DateOfDeath, string? CertName, string? CertType, string? Cert);
public record VerifyCertRequest(bool Ok);
public record PauseRequest(bool Paused);

[ApiController, Authorize, Route("api/release")]
public class ReleaseController(VaultDb db) : OwnerController(db)
{
    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var s = await Db.ReleaseSettings.AsNoTracking().FirstOrDefaultAsync(x => x.OwnerId == UserId) ?? new ReleaseSetting();
        return Ok(new { days = s.Days, trusted = s.TrustedIds });
    }

    [HttpPut]
    public async Task<IActionResult> Put(ReleaseRequest req)
    {
        var ids = (req.Trusted ?? []).Distinct().ToList();
        if (req.Days is not (7 or 14 or 30)) return Problem("Choose a waiting period of 7, 14 or 30 days.", statusCode: 400);
        if (ids.Count is < 2 or > 3) return Problem("Pick 2 or 3 trusted people.", statusCode: 400);
        if (await Db.Members.CountAsync(m => m.OwnerId == UserId && ids.Contains(m.Id)) != ids.Count) return Problem("One of these people is not in your family list.", statusCode: 400);

        var s = await Db.ReleaseSettings.FirstOrDefaultAsync(x => x.OwnerId == UserId);
        if (s is null) Db.ReleaseSettings.Add(s = new ReleaseSetting { OwnerId = UserId });
        (s.Days, s.Trusted) = (req.Days, string.Join(',', ids));
        Db.Audit(UserId, "release-settings-changed");
        await Db.SaveChangesAsync();
        return NoContent();
    }
}

/// <summary>The owner's side of a claim: see that their death was reported, and cancel it.</summary>
[ApiController, Authorize, Route("api/me/claim")]
public class OwnerClaimController(VaultDb db) : OwnerController(db)
{
    private async Task<DeathClaim?> Open()
    {
        var c = await Db.Claims.Where(x => x.OwnerId == UserId && x.Status == "open").OrderByDescending(x => x.RaisedAt).FirstOrDefaultAsync();
        return c is null || c.Stage(Db.Now) == "released" ? null : c;
    }

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        if (await Open() is not { } c) return NoContent();
        var m = await Db.Members.AsNoTracking().FirstAsync(x => x.Id == c.MemberId);
        var days = (await Db.ReleaseSettings.AsNoTracking().FirstOrDefaultAsync(x => x.OwnerId == UserId))?.Days ?? 14;
        return Ok(new { id = c.Id, stage = c.Stage(Db.Now), claimantName = m.Name, relation = m.Relation, raisedAt = c.RaisedAt, reviewAt = c.ReviewAt, releaseAt = c.ReleaseAt, days });
    }

    // Allowed at any point before release: while alerted, in review and in the waiting period.
    [HttpPost("cancel")]
    public async Task<IActionResult> Cancel()
    {
        if (await Open() is not { } c) return Problem("There is no open claim to cancel.", statusCode: 409);
        c.Status = "cancelled";
        Db.Audit(UserId, "claim-cancelled");
        await Db.SaveChangesAsync();
        return NoContent();
    }
}

/// <summary>A signed-in person seen as a family member: matched by their mobile number to the owners who named them.</summary>
[ApiController, Authorize, Route("api/family")]
public class FamilyController(VaultDb db) : OwnerController(db)
{
    private const int MaxCertBytes = 8 * 1024 * 1024;
    private static readonly TimeSpan OwnerWindow = TimeSpan.FromDays(3);

    private Task<string> MyPhone() => Db.Users.Where(u => u.Id == UserId).Select(u => u.Phone).FirstAsync();
    private Task<DeathClaim?> Latest(Guid ownerId) => Db.Claims.AsNoTracking().Where(c => c.OwnerId == ownerId).OrderByDescending(c => c.RaisedAt).FirstOrDefaultAsync();

    [HttpGet]
    public async Task<IActionResult> List()
    {
        var phone = await MyPhone();
        var now = Db.Now;
        var result = new List<object>();
        // ponytail: a few queries per owner. Fine while a person is in a handful of families.
        foreach (var m in await Db.Members.AsNoTracking().Where(x => x.Phone == phone).OrderBy(x => x.CreatedAt).ToListAsync())
        {
            var setting = await Db.ReleaseSettings.AsNoTracking().FirstOrDefaultAsync(x => x.OwnerId == m.OwnerId) ?? new ReleaseSetting();
            var c = await Latest(m.OwnerId);
            var released = c?.Stage(now) == "released";
            var items = await Db.Items.AsNoTracking()
                .Where(i => i.OwnerId == m.OwnerId && i.Access.Any(a => a.MemberId == m.Id) && (i.Who == "now" || (released && i.Who == "after")))
                .OrderByDescending(i => i.CreatedAt)
                .Select(i => new
                {
                    id = i.Id, tab = i.Tab, kind = i.Kind, @sealed = i.Sealed, who = i.Who, body = i.Body, fileName = i.FileName, fileType = i.FileType, hasFile = i.File != null,
                    // This member's copy of the item key. The owner's own wrapped key never leaves the owner.
                    wrappedKey = i.Access.Where(a => a.MemberId == m.Id).Select(a => a.WrappedKey).FirstOrDefault(),
                }).ToListAsync();
            object? claim = c is null ? null : new
            {
                id = c.Id, stage = c.Stage(now), mine = c.MemberId == m.Id, raisedAt = c.RaisedAt, reviewAt = c.ReviewAt, releaseAt = c.ReleaseAt, paused = c.Paused, needsMore = c.NeedsMore,
                agreed = await Db.ClaimAgreements.AnyAsync(a => a.ClaimId == c.Id && a.MemberId == m.Id),
                agreedCount = await Db.ClaimAgreements.CountAsync(a => a.ClaimId == c.Id),
                claimantName = await Db.Members.Where(x => x.Id == c.MemberId).Select(x => x.Name).FirstAsync(),
            };
            result.Add(new { memberId = m.Id, relation = m.Relation, ownerName = await Staff.NameOf(Db, m.OwnerId), trusted = setting.TrustedIds.Contains(m.Id), days = setting.Days, claim, items });
        }
        return Ok(result);
    }

    [HttpGet("items/{id:guid}/file")]
    public async Task<IActionResult> File(Guid id)
    {
        var phone = await MyPhone();
        var item = await Db.Items.AsNoTracking()
            .Where(i => i.Id == id && i.File != null && i.Access.Any(a => Db.Members.Any(m => m.Id == a.MemberId && m.Phone == phone && m.OwnerId == i.OwnerId)))
            .Select(i => new { i.OwnerId, i.Who, i.File }).FirstOrDefaultAsync();
        if (item is null) return NotFound();
        if (item.Who != "now" && !(item.Who == "after" && (await Latest(item.OwnerId))?.Stage(Db.Now) == "released")) return NotFound();
        return File(item.File!, "application/octet-stream");
    }

    [HttpPost("{memberId:guid}/claim"), RequestSizeLimit(16 * 1024 * 1024)]
    public async Task<IActionResult> Raise(Guid memberId, ClaimRequest req)
    {
        var phone = await MyPhone();
        // Only someone the owner named can report the death. Anyone else gets the same answer as a wrong address.
        var m = await Db.Members.AsNoTracking().FirstOrDefaultAsync(x => x.Id == memberId && x.Phone == phone);
        if (m is null) return NotFound();

        var today = DateOnly.FromDateTime(Db.Now.AddHours(5.5));
        if (!DateOnly.TryParseExact(req.DateOfDeath, "yyyy-MM-dd", out var date) || date > today) return Problem("Enter the date of death. It cannot be in the future.", statusCode: 400);
        if (req.CertName is not { Length: > 0 and <= 200 } || req.CertType is not { Length: > 0 and <= 100 } || string.IsNullOrEmpty(req.Cert)) return Problem("Attach the death certificate.", statusCode: 400);
        byte[] cert;
        try { cert = Convert.FromBase64String(req.Cert); } catch (FormatException) { return Problem("The certificate did not arrive intact.", statusCode: 400); }
        if (cert.Length is 0 or > MaxCertBytes) return Problem("The certificate can be up to 8 MB.", statusCode: 400);
        if (await Db.Claims.AnyAsync(c => c.OwnerId == m.OwnerId && c.Status == "open")) return Problem("A claim for this person is already open.", statusCode: 409);

        var now = Db.Now;
        var claim = new DeathClaim { Id = Guid.NewGuid(), OwnerId = m.OwnerId, MemberId = m.Id, DateOfDeath = req.DateOfDeath!, CertName = req.CertName, CertType = req.CertType, Cert = cert, RaisedAt = now, ReviewAt = now + OwnerWindow };
        Db.Claims.Add(claim);
        // Reporting the death counts as agreeing, when the person who reports it is one of the trusted people.
        if ((await Db.ReleaseSettings.AsNoTracking().FirstOrDefaultAsync(x => x.OwnerId == m.OwnerId))?.TrustedIds.Contains(m.Id) == true)
            Db.ClaimAgreements.Add(new ClaimAgreement { ClaimId = claim.Id, MemberId = m.Id, At = now });
        // ponytail: the owner is alerted in the app only. Push and SMS need a provider.
        Db.Audit(m.OwnerId, "claim-raised");
        await Db.SaveChangesAsync();
        return Created($"/api/family/claims/{claim.Id}", new { id = claim.Id });
    }

    public record DocumentRequest(string? Name, string? Type, string? File);

    [HttpPost("claims/{id:guid}/document"), RequestSizeLimit(16 * 1024 * 1024)]
    public async Task<IActionResult> AddDocument(Guid id, DocumentRequest req)
    {
        var phone = await MyPhone();
        var c = await Db.Claims.FirstOrDefaultAsync(x => x.Id == id);
        // Only the person who raised the claim can add to it.
        if (c is null || !await Db.Members.AnyAsync(m => m.Id == c.MemberId && m.Phone == phone)) return NotFound();
        if (!c.NeedsMore || c.Stage(Db.Now) != "review") return Problem("Vault has not asked for another document.", statusCode: 409);
        if (req.Name is not { Length: > 0 and <= 200 } || req.Type is not { Length: > 0 and <= 100 } || string.IsNullOrEmpty(req.File)) return Problem("Attach the document.", statusCode: 400);
        byte[] bytes;
        try { bytes = Convert.FromBase64String(req.File); } catch (FormatException) { return Problem("The document did not arrive intact.", statusCode: 400); }
        if (bytes.Length is 0 or > MaxCertBytes) return Problem("The document can be up to 8 MB.", statusCode: 400);

        Db.ClaimDocuments.Add(new ClaimDocument { ClaimId = id, Name = req.Name, Type = req.Type, Bytes = bytes, At = Db.Now });
        c.NeedsMore = false; // the reviewer can now look again
        Db.Audit(c.OwnerId, "claim-document-added");
        await Db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("claims/{id:guid}/agree")]
    public async Task<IActionResult> Agree(Guid id)
    {
        var phone = await MyPhone();
        var c = await Db.Claims.FirstOrDefaultAsync(x => x.Id == id);
        var m = c is null ? null : await Db.Members.AsNoTracking().FirstOrDefaultAsync(x => x.OwnerId == c.OwnerId && x.Phone == phone);
        if (c is null || m is null) return NotFound();
        if ((await Db.ReleaseSettings.AsNoTracking().FirstOrDefaultAsync(x => x.OwnerId == c.OwnerId))?.TrustedIds.Contains(m.Id) != true) return StatusCode(403);
        if (c.Stage(Db.Now) is not ("raised" or "review")) return Problem("This claim is no longer waiting for agreement.", statusCode: 409);
        if (!await Db.ClaimAgreements.AnyAsync(a => a.ClaimId == id && a.MemberId == m.Id))
        {
            Db.ClaimAgreements.Add(new ClaimAgreement { ClaimId = id, MemberId = m.Id, At = Db.Now });
            Db.Audit(c.OwnerId, "claim-agreed");
            await Db.SaveChangesAsync();
        }
        return NoContent();
    }
}

/// <summary>Vault staff. They see the claim and the certificate, never anything inside a vault.</summary>
[ApiController, Authorize, Route("api/review/claims")]
public class ReviewController(VaultDb db, IConfiguration cfg, IHostEnvironment env) : ControllerBase
{
    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private Task<string> MyPhone() => db.Users.Where(u => u.Id == UserId).Select(u => u.Phone).FirstAsync();
    private IActionResult No(string why) => Problem(why, statusCode: 409);

    /// <summary>Runs the action for a reviewer on an existing claim; 403 for anyone else.</summary>
    private async Task<IActionResult> For(Guid id, Func<DeathClaim, string, string, Task<IActionResult>> act)
    {
        var phone = await MyPhone();
        if (!Staff.IsReviewer(cfg, phone)) return StatusCode(403);
        var c = await db.Claims.FirstOrDefaultAsync(x => x.Id == id);
        return c is null ? NotFound() : await act(c, phone, c.Stage(db.Now));
    }

    private async Task<IActionResult> Saved(DeathClaim c, string action)
    {
        db.Audit(c.OwnerId, action);
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpGet]
    public async Task<IActionResult> List()
    {
        var phone = await MyPhone();
        if (!Staff.IsReviewer(cfg, phone)) return StatusCode(403);
        var now = db.Now;
        var result = new List<object>();
        // Everything but the certificate bytes. A claim is listed from the start, but nothing can be done to it
        // until the owner has had their 3 days to answer: each action checks the stage.
        var claims = await db.Claims.AsNoTracking().Where(c => c.Status == "open").OrderBy(c => c.RaisedAt)
            .Select(c => new DeathClaim { Id = c.Id, OwnerId = c.OwnerId, MemberId = c.MemberId, DateOfDeath = c.DateOfDeath, CertName = c.CertName, CertType = c.CertType, Cert = Array.Empty<byte>(), RaisedAt = c.RaisedAt, ReviewAt = c.ReviewAt, Status = c.Status, CertVerified = c.CertVerified, NeedsMore = c.NeedsMore, ReleaseAt = c.ReleaseAt, Paused = c.Paused })
            .ToListAsync();
        foreach (var c in claims)
        {
            var m = await db.Members.AsNoTracking().FirstAsync(x => x.Id == c.MemberId);
            var setting = await db.ReleaseSettings.AsNoTracking().FirstOrDefaultAsync(x => x.OwnerId == c.OwnerId) ?? new ReleaseSetting();
            var approvals = await db.ClaimApprovals.AsNoTracking().Where(a => a.ClaimId == c.Id).OrderBy(a => a.At).ToListAsync();
            result.Add(new
            {
                id = c.Id, stage = c.Stage(now), ownerName = await Staff.NameOf(db, c.OwnerId), claimantName = m.Name, relation = m.Relation, dateOfDeath = c.DateOfDeath,
                raisedAt = c.RaisedAt, reviewAt = c.ReviewAt, certName = c.CertName, certType = c.CertType, certVerified = c.CertVerified, needsMore = c.NeedsMore,
                approvals = approvals.Select(a => new { reviewer = "+91 " + Phones.Mask(a.ReviewerPhone), at = a.At }), approvedByMe = approvals.Any(a => a.ReviewerPhone == phone),
                documents = await db.ClaimDocuments.AsNoTracking().Where(d => d.ClaimId == c.Id).OrderBy(d => d.Id).Select(d => new { id = d.Id, name = d.Name, type = d.Type }).ToListAsync(),
                agreedCount = await db.ClaimAgreements.CountAsync(a => a.ClaimId == c.Id), trustedCount = setting.TrustedIds.Length, days = setting.Days, releaseAt = c.ReleaseAt, paused = c.Paused,
            });
        }
        return Ok(result);
    }

    [HttpGet("{id:guid}/certificate")]
    public Task<IActionResult> Certificate(Guid id) => For(id, (c, _, _) => Task.FromResult<IActionResult>(File(c.Cert, "application/octet-stream")));

    [HttpGet("{id:guid}/documents/{docId:long}")]
    public Task<IActionResult> Document(Guid id, long docId) => For(id, async (_, _, _) =>
        await db.ClaimDocuments.AsNoTracking().Where(d => d.Id == docId && d.ClaimId == id).Select(d => d.Bytes).FirstOrDefaultAsync() is { } bytes
            ? File(bytes, "application/octet-stream") : NotFound());

    [HttpPost("{id:guid}/verify")]
    public Task<IActionResult> Verify(Guid id, VerifyCertRequest req) => For(id, async (c, _, stage) =>
    {
        if (stage != "review") return No("This claim is not in review.");
        (c.CertVerified, c.NeedsMore) = (req.Ok, !req.Ok);
        return await Saved(c, req.Ok ? "claim-certificate-verified" : "claim-more-documents-asked");
    });

    [HttpPost("{id:guid}/approve")]
    public Task<IActionResult> Approve(Guid id) => For(id, async (c, phone, stage) =>
    {
        if (stage != "review") return No("This claim is not in review.");
        if (!c.CertVerified) return No("Verify the certificate first.");
        var approvals = await db.ClaimApprovals.Where(a => a.ClaimId == id).Select(a => a.ReviewerPhone).ToListAsync();
        if (approvals.Contains(phone)) return No("The second approval must come from a different reviewer.");
        if (approvals.Count == 1 && await db.ClaimAgreements.CountAsync(a => a.ClaimId == id) < 2) return No("Blocked until 2 trusted people agree.");

        db.ClaimApprovals.Add(new ClaimApproval { ClaimId = id, ReviewerPhone = phone, At = db.Now });
        if (approvals.Count == 1)
            c.ReleaseAt = db.Now.AddDays((await db.ReleaseSettings.AsNoTracking().FirstOrDefaultAsync(x => x.OwnerId == c.OwnerId))?.Days ?? 14);
        return await Saved(c, "claim-approved");
    });

    // A family dispute or a court order: nothing is released while a claim is paused.
    [HttpPost("{id:guid}/pause")]
    public Task<IActionResult> Pause(Guid id, PauseRequest req) => For(id, async (c, _, stage) =>
    {
        if (stage != "waiting") return No("Only a claim in its waiting period can be paused.");
        c.Paused = req.Paused;
        return await Saved(c, req.Paused ? "claim-paused" : "claim-pause-lifted");
    });

    // Development only, so the 3 days and the waiting period can be tried without waiting. It does not exist elsewhere.
    [HttpPost("{id:guid}/skip-wait")]
    public async Task<IActionResult> SkipWait(Guid id)
    {
        if (!env.IsDevelopment()) return NotFound();
        return await For(id, async (c, _, stage) =>
        {
            if (stage == "raised") c.ReviewAt = db.Now;
            else if (stage == "waiting" && !c.Paused) c.ReleaseAt = db.Now;
            else return No("There is no wait to skip.");
            return await Saved(c, "claim-wait-skipped-in-development");
        });
    }
}

/// <summary>A partner firm (such as a CA firm): who they invited, who allowed them, and how many renewals are near.</summary>
[ApiController, Authorize, Route("api/partner/clients")]
public class PartnerController(VaultDb db, IConfiguration cfg) : ControllerBase
{
    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private Task<string> MyPhone() => db.Users.Where(u => u.Id == UserId).Select(u => u.Phone).FirstAsync();
    public record InviteRequest(string[]? Phones);
    public record EditRequest(string? Name, string? Phone);

    [HttpGet]
    public async Task<IActionResult> List()
    {
        var me = await MyPhone();
        if (Staff.PartnerFirm(cfg, me) is not { } firm) return StatusCode(403);
        var today = DateOnly.FromDateTime(db.Now.AddHours(5.5));
        string from = today.ToString("yyyy-MM-dd"), to = today.AddDays(30).ToString("yyyy-MM-dd");
        var clients = new List<object>();
        foreach (var c in await db.PartnerClients.AsNoTracking().Where(p => p.PartnerPhone == me).OrderByDescending(p => p.Id).ToListAsync())
        {
            // Until the person allows it, the firm is told nothing: not even whether the number uses Vault.
            int? renewals = null;
            if (c.Status == "active" && await db.Users.Where(u => u.Phone == c.Phone).Select(u => (Guid?)u.Id).FirstOrDefaultAsync() is { } uid)
                renewals = await db.Items.CountAsync(i => i.OwnerId == uid && i.Reminder != null && string.Compare(i.Reminder, from) >= 0 && string.Compare(i.Reminder, to) <= 0)
                         + await db.Loans.CountAsync(l => l.OwnerId == uid && l.Reminder != null && string.Compare(l.Reminder, from) >= 0 && string.Compare(l.Reminder, to) <= 0);
            clients.Add(new { id = c.Id, phone = c.Phone, name = c.Name, status = c.Status == "active" ? "active" : "invited", invitedAt = c.InvitedAt, renewals, files = await Files(c).OrderByDescending(i => i.CreatedAt)
                .Select(i => new { id = i.Id, kind = i.Kind, body = i.Body, fileName = i.FileName, fileType = i.FileType, hasFile = i.File != null }).ToListAsync() });
        }
        return Ok(new { firm, clients });
    }

    /// <summary>What this client shows the firm right now. Every read goes through here, so taking access away works at once.</summary>
    private IQueryable<Item> Files(PartnerClient c) => db.Items.AsNoTracking().Where(i => c.Status == "active" && !i.Sealed
        && db.PartnerFiles.Any(f => f.ClientId == c.Id && f.ItemId == i.Id) && db.Users.Any(u => u.Id == i.OwnerId && u.Phone == c.Phone));

    [HttpGet("{id:long}/files/{itemId:guid}")]
    public async Task<IActionResult> OpenFile(long id, Guid itemId)
    {
        var me = await MyPhone();
        if (Staff.PartnerFirm(cfg, me) is null) return StatusCode(403);
        var row = await db.PartnerClients.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id && p.PartnerPhone == me);
        if (row is null || await Files(row).Where(i => i.Id == itemId).Select(i => i.File).FirstOrDefaultAsync() is not { } bytes) return NotFound();
        return File(bytes, "application/octet-stream");
    }

    [HttpPost]
    public async Task<IActionResult> Invite(InviteRequest req)
    {
        var me = await MyPhone();
        if (Staff.PartnerFirm(cfg, me) is null) return StatusCode(403);
        if (req.Phones is not { Length: > 0 and <= 200 }) return Problem("Send between 1 and 200 mobile numbers.", statusCode: 400);

        var invalid = req.Phones.Where(p => !Phones.IsIndianMobile(p) || p == me).Distinct().ToList();
        var good = req.Phones.Where(p => !invalid.Contains(p)).ToList();
        var have = await db.PartnerClients.Where(p => p.PartnerPhone == me).Select(p => p.Phone).ToListAsync();
        var fresh = good.Distinct().Except(have).ToList();
        db.PartnerClients.AddRange(fresh.Select(p => new PartnerClient { PartnerPhone = me, Phone = p, InvitedAt = db.Now }));
        db.Audit(UserId, "partner-clients-invited");
        await db.SaveChangesAsync();
        // ponytail: no SMS provider, so no message goes out. The person sees the request inside the app.
        return Ok(new { added = fresh.Count, invalid, already = good.Count - fresh.Count });
    }

    [HttpPut("{id:long}")]
    public async Task<IActionResult> Edit(long id, EditRequest req)
    {
        var me = await MyPhone();
        if (Staff.PartnerFirm(cfg, me) is null) return StatusCode(403);
        var row = await db.PartnerClients.FirstOrDefaultAsync(p => p.Id == id && p.PartnerPhone == me);
        if (row is null) return NotFound();
        var name = req.Name?.Trim() ?? "";
        if (name.Length > 60) return Problem("Keep the name to 60 letters or fewer.", statusCode: 400);
        if (req.Phone is not { } phone || !Phones.IsIndianMobile(phone) || phone == me) return Problem("Enter a 10-digit Indian mobile number.", statusCode: 400);
        if (phone != row.Phone)
        {
            if (await db.PartnerClients.AnyAsync(p => p.PartnerPhone == me && p.Phone == phone)) return Problem("This number is already on your list.", statusCode: 409);
            // A new number is a new person, who has allowed nothing yet.
            db.PartnerFiles.RemoveRange(await db.PartnerFiles.Where(f => f.ClientId == id).ToListAsync());
            row.Phone = phone; row.Status = "invited"; row.InvitedAt = db.Now;
        }
        row.Name = name.Length == 0 ? null : name;
        db.Audit(UserId, "partner-client-edited");
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpDelete("{id:long}")]
    public async Task<IActionResult> Remove(long id)
    {
        var me = await MyPhone();
        if (Staff.PartnerFirm(cfg, me) is null) return StatusCode(403);
        var row = await db.PartnerClients.FirstOrDefaultAsync(p => p.Id == id && p.PartnerPhone == me);
        if (row is null) return NotFound();
        db.PartnerFiles.RemoveRange(await db.PartnerFiles.Where(f => f.ClientId == id).ToListAsync());
        db.PartnerClients.Remove(row);
        db.Audit(UserId, "partner-client-removed");
        await db.SaveChangesAsync();
        return NoContent();
    }
}

/// <summary>The client's side: firms that asked to see their status, and the answer.</summary>
[ApiController, Authorize, Route("api/me/partners")]
public class MyPartnersController(VaultDb db, IConfiguration cfg) : ControllerBase
{
    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private Task<string> MyPhone() => db.Users.Where(u => u.Id == UserId).Select(u => u.Phone).FirstAsync();
    public record AnswerRequest(bool Allow);

    [HttpGet]
    public async Task<IActionResult> List()
    {
        var me = await MyPhone();
        var rows = await db.PartnerClients.AsNoTracking().Where(p => p.Phone == me).OrderBy(p => p.Id).ToListAsync();
        var ids = rows.Select(p => p.Id).ToList();
        var files = (await db.PartnerFiles.AsNoTracking().Where(f => ids.Contains(f.ClientId)).ToListAsync()).ToLookup(f => f.ClientId, f => f.ItemId);
        return Ok(rows.Where(p => Staff.PartnerFirm(cfg, p.PartnerPhone) is not null).Select(p => new { id = p.Id, firm = Staff.PartnerFirm(cfg, p.PartnerPhone), status = p.Status, files = files[p.Id] }));
    }

    [HttpPost("{id:long}")]
    public async Task<IActionResult> Answer(long id, AnswerRequest req)
    {
        var me = await MyPhone();
        var row = await db.PartnerClients.FirstOrDefaultAsync(p => p.Id == id && p.Phone == me);
        if (row is null) return NotFound();
        if (!req.Allow) db.PartnerFiles.RemoveRange(await db.PartnerFiles.Where(f => f.ClientId == id).ToListAsync()); // allowing again starts from nothing
        row.Status = req.Allow ? "active" : "declined";
        db.Audit(UserId, req.Allow ? "partner-allowed" : "partner-declined");
        await db.SaveChangesAsync();
        return NoContent();
    }

    public record FilesRequest(List<Guid>? Items);

    /// <summary>The whole list of files this firm may open; anything left out is no longer shown to it.</summary>
    [HttpPut("{id:long}/files")]
    public async Task<IActionResult> Share(long id, FilesRequest req)
    {
        var me = await MyPhone();
        var row = await db.PartnerClients.FirstOrDefaultAsync(p => p.Id == id && p.Phone == me);
        if (row is null) return NotFound();
        if (row.Status != "active") return Problem("Allow this firm first.", statusCode: 409);
        var ids = (req.Items ?? []).Distinct().ToList();
        var found = await db.Items.Where(i => i.OwnerId == UserId && ids.Contains(i.Id)).Select(i => i.Sealed).ToListAsync();
        if (found.Count != ids.Count) return Problem("One of these files is not in your vault.", statusCode: 400);
        if (found.Contains(true)) return Problem("A sealed file cannot be shared with a partner, because only you can open it.", statusCode: 400);
        var have = await db.PartnerFiles.Where(f => f.ClientId == id).ToListAsync();
        db.PartnerFiles.RemoveRange(have.Where(f => !ids.Contains(f.ItemId)));
        db.PartnerFiles.AddRange(ids.Except(have.Select(f => f.ItemId)).Select(i => new PartnerFile { ClientId = id, ItemId = i }));
        db.Audit(UserId, "partner-files-changed");
        await db.SaveChangesAsync();
        return NoContent();
    }
}
