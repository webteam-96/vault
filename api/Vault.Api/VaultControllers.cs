using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Vault.Api;

public record AccessMember(Guid Id, string? WrappedKey);
public record AccessRequest(string? Who, List<AccessMember>? Members);
public record EditRequest(string? Tab, string? Body, string? Reminder);
public record MemberRequest(string? Name, string? Relation, string? Phone, string? YourName);
public record ItemRequest(string? Tab, string? Kind, bool Sealed, string? Who, List<AccessMember>? Members, string? Body,
    string? WrappedKey, string? Reminder, string? FileName, string? FileType, string? File);

/// <summary>Every query here is filtered by the signed-in owner. Someone else's row is a 404, never a 403.</summary>
public abstract class OwnerController(VaultDb db) : ControllerBase
{
    /// <summary>A record can be shown only to someone who has this person in their family list.</summary>
    protected async Task<string?> SharingProblem(List<Guid>? shared)
    {
        var ids = shared ?? [];
        if (ids.Distinct().Count() != ids.Count) return "A person is listed twice.";
        var phone = await Db.Users.Where(u => u.Id == UserId).Select(u => u.Phone).FirstAsync();
        return await Db.Members.CountAsync(m => m.Phone == phone && ids.Contains(m.Id)) == ids.Count ? null : "One of these people has not added you to their family.";
    }

    protected VaultDb Db => db;
    protected Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    protected async Task<string?> AccessProblem(string? who, List<AccessMember>? members)
    {
        members ??= [];
        if (who is not ("me" or "now" or "after")) return "Choose who sees this item.";
        if (who == "me") return members.Count == 0 ? null : "An item only you see cannot name family members.";
        if (members.Count == 0) return "Pick at least one family member.";
        var ids = members.Select(m => m.Id).Distinct().ToList();
        if (ids.Count != members.Count) return "A family member is listed twice.";
        if (members.Any(m => m.WrappedKey is { Length: > 2000 })) return "That is not a wrapped item key.";
        return await db.Members.CountAsync(m => m.OwnerId == UserId && ids.Contains(m.Id)) == ids.Count ? null : "One of these people is not in your family list.";
    }
}

[ApiController, Authorize, Route("api/members")]
public class MembersController(VaultDb db) : OwnerController(db)
{
    [HttpGet]
    public async Task<IActionResult> List()
    {
        var rows = await (from m in Db.Members.AsNoTracking().Where(m => m.OwnerId == UserId)
                          join u in Db.Users.AsNoTracking() on m.Phone equals u.Phone into joined
                          from u in joined.DefaultIfEmpty()
                          orderby m.CreatedAt
                          select new { m.Id, m.Name, m.Relation, m.Phone, PublicKey = u == null ? null : u.PublicKey }).ToListAsync();
        // Joined means they have signed up and set keys, so sealed items can be wrapped for them.
        return Ok(rows.Select(r => new
        {
            id = r.Id, name = r.Name, relation = r.Relation, phone = r.Phone, joined = r.PublicKey is not null,
            publicKey = r.PublicKey is null ? (JsonElement?)null : JsonSerializer.Deserialize<JsonElement>(r.PublicKey),
        }));
    }

    [HttpPost]
    public async Task<IActionResult> Invite(MemberRequest req)
    {
        var name = req.Name?.Trim() ?? "";
        var relation = req.Relation?.Trim() ?? "";
        if (name.Length is 0 or > 80) return Problem("Enter their name.", statusCode: 400);
        if (relation.Length is 0 or > 40) return Problem("Choose their relationship to you.", statusCode: 400);
        if (!Phones.IsIndianMobile(req.Phone)) return Problem("Enter a 10-digit Indian mobile number.", statusCode: 400);
        if (await Db.Users.AnyAsync(u => u.Id == UserId && u.Phone == req.Phone)) return Problem("That is your own number.", statusCode: 400);
        if (await Db.Members.AnyAsync(m => m.OwnerId == UserId && m.Phone == req.Phone)) return Problem("This person is already in your family list.", statusCode: 409);

        // ponytail: no invite SMS is sent, because no SMS provider is chosen yet. The member joins by signing up with this number.
        var member = new Member { Id = Guid.NewGuid(), OwnerId = UserId, Name = name, Relation = relation, Phone = req.Phone!, CreatedAt = Db.Now };
        Db.Members.Add(member);
        if (req.YourName?.Trim() is { Length: > 0 and <= 80 } mine) await Staff.SetName(Db, UserId, mine);
        Db.Audit(UserId, "member-invited");
        await Db.SaveChangesAsync();
        return Created($"/api/members/{member.Id}", new { id = member.Id });
    }
}

[ApiController, Authorize, Route("api/items")]
public class ItemsController(VaultDb db) : OwnerController(db)
{
    private const int MaxFileBytes = 8 * 1024 * 1024;

    [HttpGet]
    public async Task<IActionResult> List()
    {
        // Projected so the file bytes are never loaded for a list.
        var items = await Db.Items.AsNoTracking().Where(i => i.OwnerId == UserId).OrderByDescending(i => i.CreatedAt).Select(i => new
        {
            id = i.Id, tab = i.Tab, kind = i.Kind, @sealed = i.Sealed, who = i.Who, body = i.Body, wrappedKey = i.WrappedKey, reminder = i.Reminder,
            fileName = i.FileName, fileType = i.FileType, hasFile = i.File != null, createdAt = i.CreatedAt,
            members = i.Access.Select(a => new { id = a.MemberId, hasKey = a.WrappedKey != null }).ToList(),
        }).ToListAsync();
        return Ok(items);
    }

    [HttpPost, RequestSizeLimit(16 * 1024 * 1024)]
    public async Task<IActionResult> Add(ItemRequest req)
    {
        if (req.Tab is not ("family" or "business")) return Problem("Choose Family or Business.", statusCode: 400);
        if (req.Kind is not ("photo" or "file" or "note")) return Problem("Unknown kind of item.", statusCode: 400);
        if (req.Body is not { Length: > 0 and <= 20_000 }) return Problem("The item has no details, or too many.", statusCode: 400);
        if (req.Sealed && req.WrappedKey is not { Length: > 0 and <= 2000 }) return Problem("A sealed item must carry its wrapped key.", statusCode: 400);
        if (req.Sealed && req.Reminder is not null) return Problem("A sealed item cannot have a reminder, because Vault cannot read it.", statusCode: 400);
        if (!req.Sealed && req.WrappedKey is not null) return Problem("Only sealed items carry a key.", statusCode: 400);
        if (req.Reminder is not null && !DateOnly.TryParseExact(req.Reminder, "yyyy-MM-dd", out _)) return Problem("The reminder date is not valid.", statusCode: 400);
        if (req.FileName is { Length: > 200 } || req.FileType is { Length: > 100 }) return Problem("The file name is too long.", statusCode: 400);
        if (await AccessProblem(req.Who, req.Members) is { } problem) return Problem(problem, statusCode: 400);

        byte[]? file = null;
        if (req.File is not null)
        {
            try { file = Convert.FromBase64String(req.File); } catch (FormatException) { return Problem("The file did not arrive intact.", statusCode: 400); }
            if (file.Length > MaxFileBytes) return Problem("Files can be up to 8 MB.", statusCode: 400);
        }

        var item = new Item
        {
            Id = Guid.NewGuid(), OwnerId = UserId, Tab = req.Tab, Kind = req.Kind, Sealed = req.Sealed, Who = req.Who!, Body = req.Body,
            WrappedKey = req.WrappedKey, Reminder = req.Reminder, FileName = req.FileName, FileType = req.FileType, File = file, CreatedAt = Db.Now,
            Access = (req.Members ?? []).Select(m => new ItemAccess { MemberId = m.Id, WrappedKey = m.WrappedKey }).ToList(),
        };
        Db.Items.Add(item);
        Db.Audit(UserId, "item-added");
        await Db.SaveChangesAsync();
        return Created($"/api/items/{item.Id}", new { id = item.Id });
    }

    [HttpGet("{id:guid}/file")]
    public async Task<IActionResult> File(Guid id)
    {
        var f = await Db.Items.AsNoTracking().Where(i => i.Id == id && i.OwnerId == UserId).Select(i => new { i.File }).FirstOrDefaultAsync();
        // Always octet-stream: a sealed file is ciphertext, and a smart one must never be run by the browser from our origin.
        return f?.File is null ? NotFound() : File(f.File, "application/octet-stream");
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Edit(Guid id, EditRequest req)
    {
        var item = await Db.Items.FirstOrDefaultAsync(i => i.Id == id && i.OwnerId == UserId);
        if (item is null) return NotFound();
        if (req.Tab is not ("family" or "business")) return Problem("Choose Family or Business.", statusCode: 400);
        if (req.Body is not { Length: > 0 and <= 20_000 }) return Problem("The item has no details, or too many.", statusCode: 400);
        if (item.Sealed && req.Reminder is not null) return Problem("A sealed item cannot have a reminder, because Vault cannot read it.", statusCode: 400);
        if (req.Reminder is not null && !DateOnly.TryParseExact(req.Reminder, "yyyy-MM-dd", out _)) return Problem("The reminder date is not valid.", statusCode: 400);

        (item.Tab, item.Body, item.Reminder) = (req.Tab, req.Body, req.Reminder);
        Db.Audit(UserId, "item-edited");
        await Db.SaveChangesAsync();
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id)
    {
        // Access rows go with it (cascade), so no family member keeps a key to a deleted item.
        var item = await Db.Items.FirstOrDefaultAsync(i => i.Id == id && i.OwnerId == UserId);
        if (item is null) return NotFound();
        Db.PartnerFiles.RemoveRange(await Db.PartnerFiles.Where(f => f.ItemId == id).ToListAsync());
        Db.Items.Remove(item);
        Db.Audit(UserId, "item-deleted");
        await Db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPut("{id:guid}/access")]
    public async Task<IActionResult> SetAccess(Guid id, AccessRequest req)
    {
        var item = await Db.Items.Include(i => i.Access).FirstOrDefaultAsync(i => i.Id == id && i.OwnerId == UserId);
        if (item is null) return NotFound();
        if (await AccessProblem(req.Who, req.Members) is { } problem) return Problem(problem, statusCode: 400);

        item.Who = req.Who!;
        item.Access.Clear();
        item.Access.AddRange((req.Members ?? []).Select(m => new ItemAccess { MemberId = m.Id, WrappedKey = m.WrappedKey }));
        Db.Audit(UserId, "item-access-changed");
        await Db.SaveChangesAsync();
        return NoContent();
    }
}
