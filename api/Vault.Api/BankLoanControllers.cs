using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Vault.Api;

public record BankLoanRequest(string? Kind, string? Lender, long Amount, long Left, long? Emi, int? EmiDay, decimal? Rate, string? Start, string? End, string? Last4, string? Note, List<Guid>? Shared);

/// <summary>What a person owes a bank, a finance company or on a card, and what their family members chose to show them.
/// Loans between people are in LoansController: those need the other person's confirmation, these do not.</summary>
[ApiController, Authorize, Route("api/bank-loans")]
public class BankLoansController(VaultDb db) : OwnerController(db)
{
    private const long Max = 1_000_000_000;
    // The same list is in src/bankloans.tsx.
    private static readonly string[] Kinds = ["Home loan", "Car loan", "Two-wheeler loan", "Gold loan", "Education loan", "Personal loan", "Business loan", "Loan against property", "Credit card dues", "Other loan"];

    [HttpGet]
    public async Task<IActionResult> List()
    {
        var rows = await Db.BankLoans.AsNoTracking().Where(l => l.OwnerId == UserId).OrderByDescending(l => l.UpdatedAt).ToListAsync();
        var ids = rows.Select(r => r.Id).ToList();
        var shares = (await Db.BankLoanShares.AsNoTracking().Where(x => ids.Contains(x.BankLoanId)).ToListAsync()).ToLookup(x => x.BankLoanId, x => x.MemberId);
        return Ok(rows.Select(l => Row(l, shares[l.Id])));
    }

    /// <summary>What people in this owner's family list chose to show them.</summary>
    [HttpGet("family")]
    public async Task<IActionResult> Family()
    {
        var rows = await (from x in Db.BankLoanShares.AsNoTracking()
                          join m in Db.Members.AsNoTracking() on x.MemberId equals m.Id
                          join l in Db.BankLoans.AsNoTracking() on x.BankLoanId equals l.Id
                          where m.OwnerId == UserId
                          orderby l.UpdatedAt descending
                          select new { x.MemberId, l }).ToListAsync();
        return Ok(rows.GroupBy(r => r.MemberId).Select(g => new { memberId = g.Key, items = g.Select(r => Row(r.l, [])) }));
    }

    [HttpPost]
    public async Task<IActionResult> Add(BankLoanRequest req)
    {
        if (await ProblemWith(req) is { } problem) return Problem(problem, statusCode: 400);
        var l = new BankLoan { Id = Guid.NewGuid(), OwnerId = UserId, Kind = req.Kind!, Lender = req.Lender!.Trim() };
        Db.BankLoans.Add(l);
        Fill(l, req);
        Db.Audit(UserId, "bank-loan-added");
        await Db.SaveChangesAsync();
        return Created($"/api/bank-loans/{l.Id}", new { id = l.Id });
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Edit(Guid id, BankLoanRequest req)
    {
        var l = await Db.BankLoans.FirstOrDefaultAsync(x => x.Id == id && x.OwnerId == UserId);
        if (l is null) return NotFound();
        if (await ProblemWith(req) is { } problem) return Problem(problem, statusCode: 400);
        await using var tx = await Db.Database.BeginTransactionAsync();
        Db.BankLoanShares.RemoveRange(await Db.BankLoanShares.Where(x => x.BankLoanId == id).ToListAsync());
        await Db.SaveChangesAsync(); // the old shares go first: the same person may be on the new list
        (l.Kind, l.Lender) = (req.Kind!, req.Lender!.Trim());
        Fill(l, req);
        Db.Audit(UserId, "bank-loan-changed");
        await Db.SaveChangesAsync();
        await tx.CommitAsync();
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id)
    {
        var l = await Db.BankLoans.FirstOrDefaultAsync(x => x.Id == id && x.OwnerId == UserId);
        if (l is null) return NotFound();
        Db.BankLoanShares.RemoveRange(await Db.BankLoanShares.Where(x => x.BankLoanId == id).ToListAsync());
        Db.BankLoans.Remove(l);
        Db.Audit(UserId, "bank-loan-deleted");
        await Db.SaveChangesAsync();
        return NoContent();
    }

    private static object Row(BankLoan l, IEnumerable<Guid> shared) => new
    {
        id = l.Id, kind = l.Kind, lender = l.Lender, amount = l.Amount, left = l.Left, emi = l.Emi, emiDay = l.EmiDay, rate = l.Rate,
        start = l.Start, end = l.End, last4 = l.Last4, note = l.Note, updatedAt = l.UpdatedAt, shared,
    };

    private void Fill(BankLoan l, BankLoanRequest r)
    {
        (l.Amount, l.Left, l.Emi, l.EmiDay, l.Rate, l.Start, l.End, l.Last4, l.UpdatedAt) = (r.Amount, r.Left, r.Emi, r.EmiDay, r.Rate, r.Start, r.End, r.Last4, Db.Now);
        l.Note = string.IsNullOrWhiteSpace(r.Note) ? null : r.Note.Trim();
        foreach (var m in r.Shared ?? []) Db.BankLoanShares.Add(new BankLoanShare { BankLoanId = l.Id, MemberId = m });
    }

    private async Task<string?> ProblemWith(BankLoanRequest r)
    {
        static bool Day(string? s) => s is null || DateOnly.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
        if (!Kinds.Contains(r.Kind)) return "Choose what kind of loan it is.";
        if (r.Lender?.Trim() is not { Length: > 0 and <= 80 }) return "Enter the name of the bank or company.";
        if (r.Amount is < 1 or > Max) return "Enter the loan amount in rupees.";
        if (r.Left is < 0 or > Max) return "Enter how much is still to pay, in rupees.";
        if (r.Emi is < 1 or > Max) return "Enter the monthly EMI in rupees.";
        if (r.EmiDay is < 1 or > 31) return "The EMI day is a number from 1 to 31.";
        if (r.Rate is < 0 or > 100) return "Enter the interest rate as a percentage, such as 8.5.";
        if (!Day(r.Start) || !Day(r.End)) return "The date is not valid.";
        if (r.Start is not null && r.End is not null && string.CompareOrdinal(r.End, r.Start) < 0) return "The loan cannot end before it starts.";
        if (r.Last4 is not null && !(r.Last4.Length == 4 && r.Last4.All(char.IsAsciiDigit))) return "Enter only the last 4 digits of the account.";
        if (r.Note is { Length: > 500 }) return "Keep the note under 500 characters.";
        return await SharingProblem(r.Shared);
    }
}
