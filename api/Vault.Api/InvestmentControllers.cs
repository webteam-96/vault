using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Vault.Api;

public record InvestmentRequest(string? Kind, string? Name, long Invested, long? Value, string? Date, string? Quantity, string? Note, List<Guid>? Shared);

/// <summary>A person's own investments, and the ones their family members chose to show them. Only the person who added one can change it.</summary>
[ApiController, Authorize, Route("api/investments")]
public class InvestmentsController(VaultDb db) : OwnerController(db)
{
    private const long Max = 1_000_000_000;
    // The same list is in src/money.tsx.
    private static readonly string[] Kinds = ["Gold or silver", "Mutual fund", "Shares", "Fixed deposit", "PPF, EPF or NPS", "Property", "Other"];

    [HttpGet]
    public async Task<IActionResult> List()
    {
        var rows = await Db.Investments.AsNoTracking().Where(i => i.OwnerId == UserId).OrderByDescending(i => i.UpdatedAt).ToListAsync();
        var ids = rows.Select(r => r.Id).ToList();
        var shares = (await Db.InvestmentShares.AsNoTracking().Where(x => ids.Contains(x.InvestmentId)).ToListAsync()).ToLookup(x => x.InvestmentId, x => x.MemberId);
        return Ok(rows.Select(i => Row(i, shares[i.Id])));
    }

    /// <summary>What people in this owner's family list chose to show them.</summary>
    [HttpGet("family")]
    public async Task<IActionResult> Family()
    {
        var rows = await (from x in Db.InvestmentShares.AsNoTracking()
                          join m in Db.Members.AsNoTracking() on x.MemberId equals m.Id
                          join i in Db.Investments.AsNoTracking() on x.InvestmentId equals i.Id
                          where m.OwnerId == UserId
                          orderby i.UpdatedAt descending
                          select new { x.MemberId, i }).ToListAsync();
        return Ok(rows.GroupBy(r => r.MemberId).Select(g => new { memberId = g.Key, items = g.Select(r => Row(r.i, [])) }));
    }

    [HttpPost]
    public async Task<IActionResult> Add(InvestmentRequest req)
    {
        if (await ProblemWith(req) is { } problem) return Problem(problem, statusCode: 400);
        var i = new Investment { Id = Guid.NewGuid(), OwnerId = UserId, Kind = req.Kind!, Name = req.Name!.Trim() };
        Db.Investments.Add(i);
        Fill(i, req);
        Db.Audit(UserId, "investment-added");
        await Db.SaveChangesAsync();
        return Created($"/api/investments/{i.Id}", new { id = i.Id });
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Edit(Guid id, InvestmentRequest req)
    {
        var i = await Db.Investments.FirstOrDefaultAsync(x => x.Id == id && x.OwnerId == UserId);
        if (i is null) return NotFound();
        if (await ProblemWith(req) is { } problem) return Problem(problem, statusCode: 400);
        (i.Kind, i.Name) = (req.Kind!, req.Name!.Trim());
        Db.InvestmentShares.RemoveRange(await Db.InvestmentShares.Where(x => x.InvestmentId == id).ToListAsync());
        await using var tx = await Db.Database.BeginTransactionAsync();
        await Db.SaveChangesAsync(); // the old shares go first: the same person may be on the new list
        Fill(i, req);
        Db.Audit(UserId, "investment-changed");
        await Db.SaveChangesAsync();
        await tx.CommitAsync();
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id)
    {
        var i = await Db.Investments.FirstOrDefaultAsync(x => x.Id == id && x.OwnerId == UserId);
        if (i is null) return NotFound();
        Db.InvestmentShares.RemoveRange(await Db.InvestmentShares.Where(x => x.InvestmentId == id).ToListAsync());
        Db.Investments.Remove(i);
        Db.Audit(UserId, "investment-deleted");
        await Db.SaveChangesAsync();
        return NoContent();
    }

    private static object Row(Investment i, IEnumerable<Guid> shared) =>
        new { id = i.Id, kind = i.Kind, name = i.Name, invested = i.Invested, value = i.Value, date = i.Date, quantity = i.Quantity, note = i.Note, updatedAt = i.UpdatedAt, shared };

    private void Fill(Investment i, InvestmentRequest req)
    {
        (i.Invested, i.Value, i.Date, i.UpdatedAt) = (req.Invested, req.Value, req.Date, Db.Now);
        i.Quantity = string.IsNullOrWhiteSpace(req.Quantity) ? null : req.Quantity.Trim();
        i.Note = string.IsNullOrWhiteSpace(req.Note) ? null : req.Note.Trim();
        foreach (var m in req.Shared ?? []) Db.InvestmentShares.Add(new InvestmentShare { InvestmentId = i.Id, MemberId = m });
    }

    private async Task<string?> ProblemWith(InvestmentRequest r)
    {
        if (!Kinds.Contains(r.Kind)) return "Choose what kind of investment it is.";
        if (r.Name?.Trim() is not { Length: > 0 and <= 80 }) return "Enter a name for this investment.";
        if (r.Invested is < 1 or > Max) return "Enter the amount invested in rupees.";
        if (r.Value is < 0 or > Max) return "Enter the value today in rupees.";
        if (r.Date is not null && !(DateOnly.TryParseExact(r.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) && d <= DateOnly.FromDateTime(Db.Now.AddHours(5.5))))
            return "Enter the date of the investment. It cannot be in the future."; // India time
        if (r.Quantity is { Length: > 40 }) return "Keep the quantity under 40 characters.";
        if (r.Note is { Length: > 500 }) return "Keep the note under 500 characters.";
        var ids = r.Shared ?? [];
        if (ids.Distinct().Count() != ids.Count) return "A person is listed twice.";
        // It can be shown only to someone who has this person in their family list.
        var phone = await Db.Users.Where(u => u.Id == UserId).Select(u => u.Phone).FirstAsync();
        return await Db.Members.CountAsync(m => m.Phone == phone && ids.Contains(m.Id)) == ids.Count ? null : "One of these people has not added you to their family.";
    }
}
