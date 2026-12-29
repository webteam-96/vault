using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Vault.Api;

[ApiController, Route("api/auth")]
public class AuthController(VaultDb db, IHostEnvironment env) : ControllerBase
{
    private static readonly TimeSpan SessionLife = TimeSpan.FromDays(30);

    public record OtpRequest(string? Phone);
    public record VerifyRequest(string? Phone, string? Code);

    [HttpPost("otp")]
    public async Task<IActionResult> RequestCode(OtpRequest req)
    {
        if (!Phones.IsIndianMobile(req.Phone))
            return Problem("Enter a 10-digit Indian mobile number.", statusCode: 400);

        // ponytail: no SMS provider is chosen yet (PRD open question). Outside development we refuse rather than
        // pretend a message was sent. Send the code here once a provider exists, and stop returning devCode.
        if (!env.IsDevelopment())
            return Problem("Sign-up is not available yet.", statusCode: 503);

        return await Otps.Issue(db, req.Phone!) is { } code
            ? Ok(new { devCode = code })
            : Problem("Too many codes requested. Try again in an hour.", statusCode: 429);
    }

    [HttpPost("verify")]
    public async Task<IActionResult> Verify(VerifyRequest req)
    {
        var now = db.Now;
        var (ok, problem) = await Otps.Check(db, req.Phone ?? "", req.Code);
        if (!ok) return BadRequest(problem);

        var user = await db.Users.FirstOrDefaultAsync(u => u.Phone == req.Phone);
        var isNew = user is null;
        if (user is null) db.Users.Add(user = new User { Id = Guid.NewGuid(), Phone = req.Phone!, CreatedAt = now });

        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        db.Sessions.Add(new Session { TokenHash = Hashing.Hash(token), UserId = user.Id, ExpiresAt = now + SessionLife });
        db.Audit(user.Id, isNew ? "signed-up" : "signed-in");
        await db.SaveChangesAsync();
        return Ok(new { token, isNew, hasKeys = user.KeyBundle is not null });
    }

    [HttpDelete("session"), Authorize]
    public async Task<IActionResult> EndSession()
    {
        var sid = long.Parse(User.FindFirstValue("sid")!);
        await db.Sessions.Where(s => s.Id == sid).ExecuteDeleteAsync();
        db.Audit(Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!), "signed-out");
        await db.SaveChangesAsync();
        return NoContent();
    }
}

[ApiController, Authorize, Route("api/me")]
public class MeController(VaultDb db, IConfiguration cfg, IHostEnvironment env) : ControllerBase
{
    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var u = await db.Users.AsNoTracking().FirstAsync(x => x.Id == UserId);
        var name = await db.Profiles.Where(p => p.UserId == u.Id).Select(p => p.Name).FirstOrDefaultAsync();
        return Ok(new { phone = u.Phone, hasKeys = u.KeyBundle is not null, name, photo = u.Photo, isReviewer = Staff.IsReviewer(cfg, u.Phone), partnerFirm = Staff.PartnerFirm(cfg, u.Phone) });
    }

    public record NameRequest(string? Name);

    [HttpPut("name")]
    public async Task<IActionResult> PutName(NameRequest req)
    {
        var name = req.Name?.Trim() ?? "";
        if (name.Length is 0 or > 80) return Problem("Enter your name.", statusCode: 400);
        await Staff.SetName(db, UserId, name);
        await db.SaveChangesAsync();
        return NoContent();
    }

    public record PhotoRequest(string? Photo);

    /// <summary>The app sends a small square JPEG in base64; null removes the photo.</summary>
    [HttpPut("photo")]
    public async Task<IActionResult> PutPhoto(PhotoRequest req)
    {
        const int max = 100 * 1024;
        if (req.Photo is { } p)
        {
            var bytes = new byte[max + 3]; // decoding stops, and fails, when the picture is larger than this
            if (!Convert.TryFromBase64String(p, bytes, out var n) || n > max || !bytes.AsSpan(0, n).StartsWith(new byte[] { 0xFF, 0xD8, 0xFF }))
                return Problem("Choose a JPG picture of up to 100 KB.", statusCode: 400);
        }
        (await db.Users.FirstAsync(x => x.Id == UserId)).Photo = req.Photo;
        await db.SaveChangesAsync();
        return NoContent();
    }

    // Deleting the account cannot be undone, so it needs a fresh code even from a signed-in device.
    [HttpPost("delete-code")]
    public async Task<IActionResult> DeleteCode()
    {
        if (!env.IsDevelopment()) return Problem("Deleting an account is not available yet.", statusCode: 503); // no SMS provider
        return await Otps.Issue(db, $"delete:{UserId}") is { } code ? Ok(new { devCode = code }) : Problem("Too many codes requested. Try again in an hour.", statusCode: 429);
    }

    public record DeleteRequest(string? Code);

    [HttpPost("delete")]
    public async Task<IActionResult> Delete(DeleteRequest req)
    {
        var id = UserId;
        var (ok, problem) = await Otps.Check(db, $"delete:{id}", req.Code);
        if (!ok) return BadRequest(problem);
        // A reported death must be cancelled first, or the family would lose what was left for them without a word.
        if (await db.Claims.AnyAsync(c => c.OwnerId == id && c.Status == "open"))
            return Problem("Someone has reported your death. Cancel that claim before deleting your account.", statusCode: 409);

        var phone = await db.Users.Where(u => u.Id == id).Select(u => u.Phone).FirstAsync();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SaveChangesAsync(); // the spent code, before the bulk deletes below remove its row
        var claims = db.Claims.Where(c => c.OwnerId == id).Select(c => c.Id);
        await db.ClaimApprovals.Where(a => claims.Contains(a.ClaimId)).ExecuteDeleteAsync();
        await db.ClaimAgreements.Where(a => claims.Contains(a.ClaimId)).ExecuteDeleteAsync();
        await db.ClaimDocuments.Where(d => claims.Contains(d.ClaimId)).ExecuteDeleteAsync();
        await db.Claims.Where(c => c.OwnerId == id).ExecuteDeleteAsync();
        var items = db.Items.Where(i => i.OwnerId == id).Select(i => i.Id);
        await db.PartnerFiles.Where(f => items.Contains(f.ItemId) || db.PartnerClients.Any(p => p.Id == f.ClientId && p.Phone == phone)).ExecuteDeleteAsync();
        await db.ItemAccess.Where(a => items.Contains(a.ItemId)).ExecuteDeleteAsync();
        await db.Items.Where(i => i.OwnerId == id).ExecuteDeleteAsync();
        // Their own investments, and the link to what their family showed them. The family keeps its own records.
        await db.InvestmentShares.Where(x => db.Investments.Any(i => i.Id == x.InvestmentId && i.OwnerId == id) || db.Members.Any(m => m.Id == x.MemberId && m.OwnerId == id)).ExecuteDeleteAsync();
        await db.Investments.Where(i => i.OwnerId == id).ExecuteDeleteAsync();
        await db.BankLoanShares.Where(x => db.BankLoans.Any(l => l.Id == x.BankLoanId && l.OwnerId == id) || db.Members.Any(m => m.Id == x.MemberId && m.OwnerId == id)).ExecuteDeleteAsync();
        await db.BankLoans.Where(l => l.OwnerId == id).ExecuteDeleteAsync();
        await db.Members.Where(m => m.OwnerId == id).ExecuteDeleteAsync();
        var loans = db.Loans.Where(l => l.OwnerId == id).Select(l => l.Id);
        await db.LoanRepayments.Where(r => loans.Contains(r.LoanId)).ExecuteDeleteAsync();
        await db.Loans.Where(l => l.OwnerId == id).ExecuteDeleteAsync();
        await db.ReleaseSettings.Where(r => r.OwnerId == id).ExecuteDeleteAsync();
        await db.Profiles.Where(p => p.UserId == id).ExecuteDeleteAsync();
        await db.PartnerClients.Where(p => p.Phone == phone).ExecuteDeleteAsync();
        await db.Sessions.Where(s => s.UserId == id).ExecuteDeleteAsync();
        await db.OtpCodes.Where(c => c.Phone == phone || c.Phone == $"delete:{id}").ExecuteDeleteAsync();
        await db.Users.Where(u => u.Id == id).ExecuteDeleteAsync();
        // The audit trail stays: it holds actions and times, never contents.
        db.Audit(id, "account-deleted");
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return NoContent();
    }

    [HttpGet("keys")]
    public async Task<IActionResult> GetKeys()
    {
        var bundle = await db.Users.Where(x => x.Id == UserId).Select(x => x.KeyBundle).FirstAsync();
        return bundle is null ? NotFound() : Content(bundle, "application/json");
    }

    [HttpPut("keys")]
    public async Task<IActionResult> PutKeys([FromBody] JsonElement bundle)
    {
        if (!LooksLikeKeyBundle(bundle)) return Problem("That is not a Vault key bundle.", statusCode: 400);

        var u = await db.Users.FirstAsync(x => x.Id == UserId);
        // Replacing keys would orphan every sealed item. Changing a password gets its own endpoint later.
        if (u.KeyBundle is not null) return Problem("Keys are already set for this account.", statusCode: 409);

        u.KeyBundle = bundle.GetRawText();
        u.PublicKey = bundle.GetProperty("identity").GetProperty("publicKey").GetRawText();
        db.Audit(u.Id, "keys-set");
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpGet("audit")]
    public async Task<IActionResult> Audit() =>
        Ok(await db.AuditEntries.AsNoTracking().Where(a => a.UserId == UserId).OrderByDescending(a => a.Id).Select(a => new { action = a.Action, at = a.At }).ToListAsync());

    // Changing the password re-wraps the same vault key on the device; only that one copy is replaced here.
    // ponytail: the server cannot check that the new copy wraps the right key. A wrong one locks the password path
    // only; the recovery key still opens the vault.
    [HttpPut("keys/password")]
    public async Task<IActionResult> PutPasswordCopy([FromBody] JsonElement wrapped)
    {
        var ok = wrapped.ValueKind == JsonValueKind.Object && new[] { "salt", "iv", "key" }.All(p =>
            wrapped.TryGetProperty(p, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 and <= 200 });
        if (!ok) return Problem("That is not a wrapped key.", statusCode: 400);

        var u = await db.Users.FirstAsync(x => x.Id == UserId);
        if (u.KeyBundle is null) return Problem("Set up your keys first.", statusCode: 409);

        var bundle = System.Text.Json.Nodes.JsonNode.Parse(u.KeyBundle)!.AsObject();
        bundle["password"] = new System.Text.Json.Nodes.JsonObject
        {
            ["salt"] = wrapped.GetProperty("salt").GetString(), ["iv"] = wrapped.GetProperty("iv").GetString(), ["key"] = wrapped.GetProperty("key").GetString(),
        };
        u.KeyBundle = bundle.ToJsonString();
        db.Audit(u.Id, "password-changed");
        await db.SaveChangesAsync();
        return NoContent();
    }

    // The server cannot read the keys, but it can refuse anything that is plainly not wrapped keys (such as a raw password
    // or the private half of the identity key).
    private static bool LooksLikeKeyBundle(JsonElement b)
    {
        static bool Text(JsonElement parent, string name, int max) =>
            parent.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s && s.Length <= max;
        static bool Wrapped(JsonElement parent, string name) =>
            parent.TryGetProperty(name, out var w) && w.ValueKind == JsonValueKind.Object && new[] { "salt", "iv", "key" }.All(p => Text(w, p, 200));
        static bool Identity(JsonElement parent) =>
            parent.TryGetProperty("identity", out var id) && id.ValueKind == JsonValueKind.Object && Text(id, "privateKey", 600)
            && id.TryGetProperty("publicKey", out var pk) && pk.ValueKind == JsonValueKind.Object
            && Text(pk, "kty", 10) && pk.GetProperty("kty").GetString() == "EC" && Text(pk, "crv", 10) && Text(pk, "x", 100) && Text(pk, "y", 100)
            && !pk.TryGetProperty("d", out _);

        return b.ValueKind == JsonValueKind.Object && b.GetRawText().Length <= 4000
            && b.TryGetProperty("v", out var v) && v.ValueKind == JsonValueKind.Number && v.GetInt32() == 1
            && b.TryGetProperty("iterations", out var i) && i.ValueKind == JsonValueKind.Number && i.GetInt32() >= 100_000
            && Wrapped(b, "password") && Wrapped(b, "recovery") && Identity(b);
    }
}
