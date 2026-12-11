using System.Security.Cryptography;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Vault.Api;

public record LoanRequest(string? Dir, string? Person, string? Phone, long Amount, string? Date, string? Note, string? YourName);
public record ReminderRequest(string? Reminder);
public record RepaidRequest(bool Repaid);
public record ConfirmRequest(string? Code);
public record DisputeRequest(string? Reason, string? Note);

[ApiController, Authorize, Route("api/loans")]
public class LoansController(VaultDb db) : OwnerController(db)
{
    [HttpGet]
    public async Task<IActionResult> List() => Ok(await Db.Loans.AsNoTracking().Where(l => l.OwnerId == UserId).OrderByDescending(l => l.CreatedAt).Select(l => new
    {
        id = l.Id, dir = l.Dir, person = l.Person, phone = l.Phone, amount = l.Amount, date = l.Date, note = l.Note, status = l.Status,
        dispute = l.Dispute, reminder = l.Reminder, createdAt = l.CreatedAt, answeredAt = l.AnsweredAt,
        repaidAt = Db.LoanRepayments.Where(r => r.LoanId == l.Id).Select(r => (DateTime?)r.At).FirstOrDefault(),
    }).ToListAsync());

    [HttpPost]
    public async Task<IActionResult> Record(LoanRequest req)
    {
        var person = req.Person?.Trim() ?? "";
        var yourName = req.YourName?.Trim() ?? "";
        // ponytail: "today" is taken in India time (UTC+5:30), the only market for now.
        var today = DateOnly.FromDateTime(Db.Now.AddHours(5.5));
        if (req.Dir is not ("lent" or "borrowed")) return Problem("Choose whether you lent or borrowed.", statusCode: 400);
        if (person.Length is 0 or > 80) return Problem("Enter the other person's name.", statusCode: 400);
        if (yourName.Length is 0 or > 80) return Problem("Enter your name, so they know who is asking.", statusCode: 400);
        if (!Phones.IsIndianMobile(req.Phone)) return Problem("Enter a 10-digit Indian mobile number.", statusCode: 400);
        if (req.Amount is < 1 or > 1_000_000_000) return Problem("Enter the amount in rupees.", statusCode: 400);
        if (!DateOnly.TryParseExact(req.Date, "yyyy-MM-dd", out var date) || date > today) return Problem("Enter the date of the loan. It cannot be in the future.", statusCode: 400);
        if (req.Note is { Length: > 500 }) return Problem("Keep the note under 500 characters.", statusCode: 400);
        if (await Db.Users.AnyAsync(u => u.Id == UserId && u.Phone == req.Phone)) return Problem("That is your own number.", statusCode: 400);

        // The link is the only way in for the other person, so only its hash is kept, like a session token.
        var link = Convert.ToBase64String(RandomNumberGenerator.GetBytes(18)).Replace('+', '-').Replace('/', '_');
        var loan = new Loan
        {
            Id = Guid.NewGuid(), OwnerId = UserId, OwnerName = yourName, Dir = req.Dir, Person = person, Phone = req.Phone!, Amount = req.Amount,
            Date = req.Date!, Note = string.IsNullOrWhiteSpace(req.Note) ? null : req.Note.Trim(), LinkHash = Hashing.Hash(link), CreatedAt = Db.Now,
        };
        Db.Loans.Add(loan);
        await Staff.SetName(Db, UserId, yourName);
        Db.Audit(UserId, "loan-recorded");
        await Db.SaveChangesAsync();
        // ponytail: no SMS provider, so the owner gets the link back to send themselves. It cannot be fetched again.
        return Created($"/api/loans/{loan.Id}", new { id = loan.Id, link });
    }

    [HttpPut("{id:guid}/reminder")]
    public async Task<IActionResult> SetReminder(Guid id, ReminderRequest req)
    {
        var loan = await Db.Loans.FirstOrDefaultAsync(l => l.Id == id && l.OwnerId == UserId);
        if (loan is null) return NotFound();
        if (req.Reminder is not null && !DateOnly.TryParseExact(req.Reminder, "yyyy-MM-dd", out _)) return Problem("The reminder date is not valid.", statusCode: 400);
        loan.Reminder = req.Reminder;
        await Db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPut("{id:guid}/repaid")]
    public async Task<IActionResult> SetRepaid(Guid id, RepaidRequest req)
    {
        if (!await Db.Loans.AnyAsync(l => l.Id == id && l.OwnerId == UserId)) return NotFound();
        var done = await Db.LoanRepayments.FirstOrDefaultAsync(r => r.LoanId == id);
        if (req.Repaid && done is null) Db.LoanRepayments.Add(new LoanRepayment { LoanId = id, At = Db.Now });
        if (!req.Repaid && done is not null) Db.LoanRepayments.Remove(done);
        Db.Audit(UserId, req.Repaid ? "loan-repaid" : "loan-repaid-undone");
        await Db.SaveChangesAsync();
        return NoContent();
    }

    // Deleting also kills the other person's link, because the link is looked up on this row.
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id)
    {
        var loan = await Db.Loans.FirstOrDefaultAsync(l => l.Id == id && l.OwnerId == UserId);
        if (loan is null) return NotFound();
        Db.Loans.Remove(loan);
        await Db.LoanRepayments.Where(r => r.LoanId == id).ExecuteDeleteAsync();
        Db.Audit(UserId, "loan-deleted");
        await Db.SaveChangesAsync();
        return NoContent();
    }
}

/// <summary>The other person's side: no account, only the link from the message.</summary>
[ApiController, Route("api/l/{link}")]
public class LoanLinkController(VaultDb db, IHostEnvironment env) : ControllerBase
{
    private Task<Loan?> Find(string link) => db.Loans.FirstOrDefaultAsync(l => l.LinkHash == Hashing.Hash(link));
    private static string Key(Loan l) => $"loan:{l.Id}";
    private IActionResult Answered() => Problem("This loan has already been answered.", statusCode: 409);

    [HttpGet]
    public async Task<IActionResult> Get(string link) => await Find(link) is not { } l ? NotFound() : Ok(new
    {
        ownerName = l.OwnerName, person = l.Person, dir = l.Dir, amount = l.Amount, date = l.Date, note = l.Note, status = l.Status,
        phone = l.Phone[..2] + "••••••" + l.Phone[^2..],
    });

    [HttpPost("otp")]
    public async Task<IActionResult> RequestCode(string link)
    {
        if (await Find(link) is not { } l) return NotFound();
        if (l.Status != "waiting") return Answered();
        // Same rule as sign-up: with no SMS provider, refuse outside development rather than pretend.
        if (!env.IsDevelopment()) return Problem("Confirming by code is not available yet.", statusCode: 503);
        return await Otps.Issue(db, Key(l)) is { } code ? Ok(new { devCode = code }) : Problem("Too many codes requested. Try again in an hour.", statusCode: 429);
    }

    [HttpPost("confirm")]
    public async Task<IActionResult> Confirm(string link, ConfirmRequest req)
    {
        if (await Find(link) is not { } l) return NotFound();
        if (l.Status != "waiting") return Answered();
        var (ok, problem) = await Otps.Check(db, Key(l), req.Code);
        if (!ok) return BadRequest(problem);
        return await Answer(l, "confirmed", null);
    }

    // A dispute needs no code: it only tells the owner something is wrong, and it never counts as money owed.
    [HttpPost("dispute")]
    public async Task<IActionResult> Dispute(string link, DisputeRequest req)
    {
        if (await Find(link) is not { } l) return NotFound();
        if (l.Status != "waiting") return Answered();
        var reason = req.Reason?.Trim() ?? "";
        if (reason.Length is 0 or > 100 || req.Note is { Length: > 500 }) return Problem("Say what is wrong.", statusCode: 400);
        return await Answer(l, "disputed", string.IsNullOrWhiteSpace(req.Note) ? reason : $"{reason} {req.Note.Trim()}");
    }

    private async Task<IActionResult> Answer(Loan l, string status, string? dispute)
    {
        (l.Status, l.Dispute, l.AnsweredAt) = (status, dispute, db.Now);
        db.Audit(l.OwnerId, "loan-" + status);
        await db.SaveChangesAsync();
        return NoContent();
    }
}
