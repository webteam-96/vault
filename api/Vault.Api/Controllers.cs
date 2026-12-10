using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Vault.Api;

[ApiController, Route("api/auth")]
public partial class AuthController(VaultDb db, IHostEnvironment env) : ControllerBase
{
    private const int CodesPerHour = 5, TriesPerCode = 3;
    private static readonly TimeSpan CodeLife = TimeSpan.FromMinutes(5), SessionLife = TimeSpan.FromDays(30);

    public record OtpRequest(string? Phone);
    public record VerifyRequest(string? Phone, string? Code);

    [GeneratedRegex(@"^[6-9]\d{9}$")]
    private static partial Regex IndianMobile();

    [HttpPost("otp")]
    public async Task<IActionResult> RequestCode(OtpRequest req)
    {
        if (req.Phone is null || !IndianMobile().IsMatch(req.Phone))
            return Problem("Enter a 10-digit Indian mobile number.", statusCode: 400);

        var now = db.Now;
        var hourAgo = now.AddHours(-1);
        if (await db.OtpCodes.CountAsync(c => c.Phone == req.Phone && c.CreatedAt > hourAgo) >= CodesPerHour)
            return Problem("Too many codes requested. Try again in an hour.", statusCode: 429);

        // ponytail: no SMS provider is chosen yet (PRD open question). Outside development we refuse rather than
        // pretend a message was sent. Send the code here once a provider exists, and stop returning devCode.
        if (!env.IsDevelopment())
            return Problem("Sign-up is not available yet.", statusCode: 503);

        // Only the newest code for a phone is ever valid.
        await db.OtpCodes.Where(c => c.Phone == req.Phone).ExecuteUpdateAsync(s => s.SetProperty(c => c.TriesLeft, 0));
        var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        db.OtpCodes.Add(new OtpCode { Phone = req.Phone, CodeHash = Hashing.Hash($"{req.Phone}:{code}"), CreatedAt = now, ExpiresAt = now + CodeLife, TriesLeft = TriesPerCode });
        await db.SaveChangesAsync();
        return Ok(new { devCode = code });
    }

    [HttpPost("verify")]
    public async Task<IActionResult> Verify(VerifyRequest req)
    {
        var now = db.Now;
        var otp = await db.OtpCodes.Where(c => c.Phone == req.Phone && c.ExpiresAt > now && c.TriesLeft > 0).OrderByDescending(c => c.Id).FirstOrDefaultAsync();
        if (otp is null) return BadRequest(new { error = "This code has expired. Ask for a new one.", triesLeft = 0 });

        if (!Hashing.Same(otp.CodeHash, Hashing.Hash($"{req.Phone}:{req.Code}")))
        {
            otp.TriesLeft--;
            await db.SaveChangesAsync();
            return BadRequest(new { error = "That code is not right.", triesLeft = otp.TriesLeft });
        }
        otp.TriesLeft = 0; // a code works once

        var user = await db.Users.FirstOrDefaultAsync(u => u.Phone == otp.Phone);
        var isNew = user is null;
        if (user is null) db.Users.Add(user = new User { Id = Guid.NewGuid(), Phone = otp.Phone, CreatedAt = now });

        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        db.Sessions.Add(new Session { TokenHash = Hashing.Hash(token), UserId = user.Id, ExpiresAt = now + SessionLife });
        db.Audit(user.Id, isNew ? "signed-up" : "signed-in");
        await db.SaveChangesAsync();
        return Ok(new { token, isNew, hasKeys = user.KeyBundle is not null });
    }
}

[ApiController, Authorize, Route("api/me")]
public class MeController(VaultDb db) : ControllerBase
{
    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var u = await db.Users.AsNoTracking().FirstAsync(x => x.Id == UserId);
        return Ok(new { phone = u.Phone, hasKeys = u.KeyBundle is not null });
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
        db.Audit(u.Id, "keys-set");
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpGet("audit")]
    public async Task<IActionResult> Audit() =>
        Ok(await db.AuditEntries.AsNoTracking().Where(a => a.UserId == UserId).OrderByDescending(a => a.Id).Select(a => new { action = a.Action, at = a.At }).ToListAsync());

    // The server cannot read the keys, but it can refuse anything that is plainly not wrapped keys (such as a raw password).
    private static bool LooksLikeKeyBundle(JsonElement b)
    {
        static bool Wrapped(JsonElement parent, string name) =>
            parent.TryGetProperty(name, out var w) && w.ValueKind == JsonValueKind.Object &&
            new[] { "salt", "iv", "key" }.All(p => w.TryGetProperty(p, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 and <= 200 });

        return b.ValueKind == JsonValueKind.Object && b.GetRawText().Length <= 2000
            && b.TryGetProperty("v", out var v) && v.ValueKind == JsonValueKind.Number && v.GetInt32() == 1
            && b.TryGetProperty("iterations", out var i) && i.ValueKind == JsonValueKind.Number && i.GetInt32() >= 100_000
            && Wrapped(b, "password") && Wrapped(b, "recovery");
    }
}
