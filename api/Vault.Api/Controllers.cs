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
    private const int CodesPerHour = 5, TriesPerCode = 3;
    private static readonly TimeSpan CodeLife = TimeSpan.FromMinutes(5), SessionLife = TimeSpan.FromDays(30);

    public record OtpRequest(string? Phone);
    public record VerifyRequest(string? Phone, string? Code);

    [HttpPost("otp")]
    public async Task<IActionResult> RequestCode(OtpRequest req)
    {
        if (!Phones.IsIndianMobile(req.Phone))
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
        db.OtpCodes.Add(new OtpCode { Phone = req.Phone!, CodeHash = Hashing.Hash($"{req.Phone}:{code}"), CreatedAt = now, ExpiresAt = now + CodeLife, TriesLeft = TriesPerCode });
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
