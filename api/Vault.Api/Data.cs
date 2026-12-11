using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;

namespace Vault.Api;

public class User
{
    public Guid Id { get; set; }
    public required string Phone { get; set; }
    public DateTime CreatedAt { get; set; }
    /// <summary>The owner's wrapped vault keys, exactly as the device sent them. The server cannot open them.</summary>
    public string? KeyBundle { get; set; }
    /// <summary>Public half of the identity key (JWK), copied out of the bundle so other owners can share items with this person.</summary>
    public string? PublicKey { get; set; }
}

public class Member
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public required string Name { get; set; }
    public required string Relation { get; set; }
    public required string Phone { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class Item
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public required string Tab { get; set; }
    public required string Kind { get; set; }
    public bool Sealed { get; set; }
    public required string Who { get; set; }
    /// <summary>Smart item: readable JSON. Sealed item: ciphertext the server cannot open.</summary>
    public required string Body { get; set; }
    /// <summary>Sealed items only: the item key, wrapped by the owner's vault key.</summary>
    public string? WrappedKey { get; set; }
    public string? Reminder { get; set; }
    public string? FileName { get; set; }
    public string? FileType { get; set; }
    public byte[]? File { get; set; } // ponytail: file bytes in the database row, capped at 8 MB. Move to object storage before launch.
    public DateTime CreatedAt { get; set; }
    public List<ItemAccess> Access { get; set; } = [];
}

public class ItemAccess
{
    public long Id { get; set; }
    public Guid ItemId { get; set; }
    public Guid MemberId { get; set; }
    /// <summary>Sealed items only: the item key wrapped for this member's public key. Held back until release.</summary>
    public string? WrappedKey { get; set; }
}

public class OtpCode
{
    public long Id { get; set; }
    public required string Phone { get; set; }
    public required string CodeHash { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public int TriesLeft { get; set; }
}

public class Loan
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    /// <summary>The owner's name as the other person knows them; shown on the confirmation page.</summary>
    public required string OwnerName { get; set; }
    public required string Dir { get; set; }
    public required string Person { get; set; }
    public required string Phone { get; set; }
    public long Amount { get; set; } // whole rupees
    public required string Date { get; set; }
    public string? Note { get; set; }
    public string Status { get; set; } = "waiting";
    public string? Dispute { get; set; }
    public string? Reminder { get; set; }
    public required string LinkHash { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? AnsweredAt { get; set; }
}

public class Session
{
    public long Id { get; set; }
    public required string TokenHash { get; set; }
    public Guid UserId { get; set; }
    public DateTime ExpiresAt { get; set; }
}

public class AuditEntry
{
    public long Id { get; set; }
    public Guid? UserId { get; set; }
    public required string Action { get; set; }
    public DateTime At { get; set; }
}

public class VaultDb(DbContextOptions<VaultDb> options, TimeProvider clock) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<OtpCode> OtpCodes => Set<OtpCode>();
    public DbSet<Session> Sessions => Set<Session>();
    public DbSet<AuditEntry> AuditEntries => Set<AuditEntry>();
    public DbSet<Member> Members => Set<Member>();
    public DbSet<Item> Items => Set<Item>();
    public DbSet<ItemAccess> ItemAccess => Set<ItemAccess>();
    public DbSet<Loan> Loans => Set<Loan>();

    public DateTime Now => clock.GetUtcNow().UtcDateTime;

    /// <summary>Creates the database, and adds tables that are new since an existing database file was made.</summary>
    // ponytail: only adds whole tables and indexes; it cannot add a column to an existing table. Replace with EF
    // migrations when moving to PostgreSQL, before any real data exists.
    public void EnsureSchema()
    {
        if (Database.EnsureCreated()) return;
        Database.ExecuteSqlRaw(Database.GenerateCreateScript()
            .Replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ")
            .Replace("CREATE UNIQUE INDEX ", "CREATE UNIQUE INDEX IF NOT EXISTS ")
            .Replace("CREATE INDEX ", "CREATE INDEX IF NOT EXISTS "));
    }

    public void Audit(Guid? userId, string action) => AuditEntries.Add(new AuditEntry { UserId = userId, Action = action, At = Now });

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>().HasIndex(u => u.Phone).IsUnique();
        b.Entity<Loan>().HasIndex(l => l.LinkHash).IsUnique();
        b.Entity<Loan>().HasIndex(l => l.OwnerId);
        b.Entity<Session>().HasIndex(s => s.TokenHash).IsUnique();
        b.Entity<OtpCode>().HasIndex(c => c.Phone);
        b.Entity<AuditEntry>().HasIndex(a => a.UserId);
        b.Entity<Member>().HasIndex(m => new { m.OwnerId, m.Phone }).IsUnique();
        b.Entity<Item>().HasIndex(i => i.OwnerId);
        b.Entity<Item>().HasMany(i => i.Access).WithOne().HasForeignKey(a => a.ItemId).OnDelete(DeleteBehavior.Cascade);
    }

    // The audit log is append-only. Every save goes through one of these two overrides.
    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        GuardAudit();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken ct = default)
    {
        GuardAudit();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, ct);
    }

    private void GuardAudit()
    {
        if (ChangeTracker.Entries<AuditEntry>().Any(e => e.State is EntityState.Modified or EntityState.Deleted))
            throw new InvalidOperationException("The audit log is append-only.");
    }
}

public static partial class Phones
{
    [System.Text.RegularExpressions.GeneratedRegex(@"^[6-9]\d{9}$")]
    private static partial System.Text.RegularExpressions.Regex IndianMobile();

    public static bool IsIndianMobile(string? phone) => phone is not null && IndianMobile().IsMatch(phone);
}

/// <summary>One-time codes. The key says what the code is for, so a sign-in code cannot confirm a loan.</summary>
public static class Otps
{
    private const int CodesPerHour = 5, TriesPerCode = 3;
    private static readonly TimeSpan CodeLife = TimeSpan.FromMinutes(5);

    /// <summary>Returns a new code, or null when too many were asked for in the last hour. Saves.</summary>
    public static async Task<string?> Issue(VaultDb db, string key)
    {
        var now = db.Now;
        var hourAgo = now.AddHours(-1);
        if (await db.OtpCodes.CountAsync(c => c.Phone == key && c.CreatedAt > hourAgo) >= CodesPerHour) return null;

        // Only the newest code for a key is ever valid.
        await db.OtpCodes.Where(c => c.Phone == key).ExecuteUpdateAsync(s => s.SetProperty(c => c.TriesLeft, 0));
        var code = System.Security.Cryptography.RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        db.OtpCodes.Add(new OtpCode { Phone = key, CodeHash = Hashing.Hash($"{key}:{code}"), CreatedAt = now, ExpiresAt = now + CodeLife, TriesLeft = TriesPerCode });
        await db.SaveChangesAsync();
        return code;
    }

    /// <summary>A wrong code is counted and saved at once. A right code is spent; the caller saves it with its own change.</summary>
    public static async Task<(bool ok, object? problem)> Check(VaultDb db, string key, string? code)
    {
        var now = db.Now;
        var otp = await db.OtpCodes.Where(c => c.Phone == key && c.ExpiresAt > now && c.TriesLeft > 0).OrderByDescending(c => c.Id).FirstOrDefaultAsync();
        if (otp is null) return (false, new { error = "This code has expired. Ask for a new one.", triesLeft = 0 });
        if (!Hashing.Same(otp.CodeHash, Hashing.Hash($"{key}:{code}")))
        {
            otp.TriesLeft--;
            await db.SaveChangesAsync();
            return (false, new { error = "That code is not right.", triesLeft = otp.TriesLeft });
        }
        otp.TriesLeft = 0; // a code works once
        return (true, null);
    }
}

public static class Hashing
{
    public static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    public static bool Same(string a, string b) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));
}
