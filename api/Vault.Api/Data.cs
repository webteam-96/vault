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

    public DateTime Now => clock.GetUtcNow().UtcDateTime;

    public void Audit(Guid? userId, string action) => AuditEntries.Add(new AuditEntry { UserId = userId, Action = action, At = Now });

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>().HasIndex(u => u.Phone).IsUnique();
        b.Entity<Session>().HasIndex(s => s.TokenHash).IsUnique();
        b.Entity<OtpCode>().HasIndex(c => c.Phone);
        b.Entity<AuditEntry>().HasIndex(a => a.UserId);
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

public static class Hashing
{
    public static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    public static bool Same(string a, string b) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));
}
