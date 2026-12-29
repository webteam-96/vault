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
    /// <summary>Profile photo, a small JPEG in base64. Shown only to this person.</summary>
    public string? Photo { get; set; }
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

/// <summary>Marks a loan as paid back. Its own table because it came after loans were first stored.</summary>
public class LoanRepayment
{
    [System.ComponentModel.DataAnnotations.Key] public Guid LoanId { get; set; }
    public DateTime At { get; set; }
}

/// <summary>A number a partner firm invited. The firm learns nothing about it until that person allows it.</summary>
public class PartnerClient
{
    public long Id { get; set; }
    public required string PartnerPhone { get; set; }
    public required string Phone { get; set; }
    public string? Name { get; set; } // the firm's own label for this client; Vault never fills it in
    public string Status { get; set; } = "invited"; // invited, active, declined
    public DateTime InvitedAt { get; set; }
}

/// <summary>Money owed to a bank, a finance company or on a card. `Left` is what is still to pay; 0 means it is paid off.</summary>
public class BankLoan
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public required string Kind { get; set; }
    public required string Lender { get; set; }
    public long Amount { get; set; }
    public long Left { get; set; }
    public long? Emi { get; set; }
    public int? EmiDay { get; set; }
    public decimal? Rate { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? Last4 { get; set; }
    public string? Note { get; set; }
    public DateTime UpdatedAt { get; set; }
}

/// <summary>Who may see a bank loan. The member row is the one in the other person's family list that names this person.</summary>
public class BankLoanShare
{
    public long Id { get; set; }
    public Guid BankLoanId { get; set; }
    public Guid MemberId { get; set; }
}

/// <summary>One file a client chose to show a firm they allowed. Readable (not sealed) files only: a firm has no key.</summary>
public class PartnerFile
{
    public long Id { get; set; }
    public long ClientId { get; set; }
    public Guid ItemId { get; set; }
}

/// <summary>An extra paper the claimant sent after a reviewer asked for one.</summary>
public class ClaimDocument
{
    public long Id { get; set; }
    public Guid ClaimId { get; set; }
    public required string Name { get; set; }
    public required string Type { get; set; }
    public required byte[] Bytes { get; set; }
    public DateTime At { get; set; }
}

/// <summary>Something a person has invested in. They may show it to an owner who named them as family.</summary>
public class Investment
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public required string Kind { get; set; }
    public required string Name { get; set; }
    public long Invested { get; set; } // whole rupees
    /// <summary>What it is worth now, as last typed by its owner. Vault does not look prices up.</summary>
    public long? Value { get; set; }
    public string? Date { get; set; }
    public string? Quantity { get; set; }
    public string? Note { get; set; }
    public DateTime UpdatedAt { get; set; }
}

/// <summary>MemberId is the sharer's own place in the other person's family list, so it says who may look.</summary>
public class InvestmentShare
{
    public long Id { get; set; }
    public Guid InvestmentId { get; set; }
    public Guid MemberId { get; set; }
}

/// <summary>A user's display name. Its own table because the name is optional and came after sign-up.</summary>
public class Profile
{
    [System.ComponentModel.DataAnnotations.Key] public Guid UserId { get; set; }
    public required string Name { get; set; }
}

public class ReleaseSetting
{
    [System.ComponentModel.DataAnnotations.Key] public Guid OwnerId { get; set; }
    public int Days { get; set; } = 14;
    /// <summary>Member ids, comma separated. Two of these people must agree before anything is released.</summary>
    public string Trusted { get; set; } = "";
    public Guid[] TrustedIds => Trusted.Length == 0 ? [] : Trusted.Split(',').Select(Guid.Parse).ToArray();
}

public class DeathClaim
{
    public Guid Id { get; set; }
    public Guid OwnerId { get; set; }
    public Guid MemberId { get; set; } // who reported it
    public required string DateOfDeath { get; set; }
    public required string CertName { get; set; }
    public required string CertType { get; set; }
    public required byte[] Cert { get; set; }
    public DateTime RaisedAt { get; set; }
    /// <summary>Until this moment the owner alone can act (cancel). After it, reviewers can.</summary>
    public DateTime ReviewAt { get; set; }
    /// <summary>open, or cancelled by the owner. Everything else is worked out from the dates.</summary>
    public string Status { get; set; } = "open";
    public bool CertVerified { get; set; }
    public bool NeedsMore { get; set; }
    public DateTime? ReleaseAt { get; set; }
    public bool Paused { get; set; }

    public string Stage(DateTime now) =>
        Status != "open" ? Status
        : ReleaseAt is { } r ? (!Paused && now >= r ? "released" : "waiting")
        : now >= ReviewAt ? "review" : "raised";
}

public class ClaimApproval
{
    public long Id { get; set; }
    public Guid ClaimId { get; set; }
    public required string ReviewerPhone { get; set; }
    public DateTime At { get; set; }
}

public class ClaimAgreement
{
    public long Id { get; set; }
    public Guid ClaimId { get; set; }
    public Guid MemberId { get; set; }
    public DateTime At { get; set; }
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
    public DbSet<Profile> Profiles => Set<Profile>();
    public DbSet<ReleaseSetting> ReleaseSettings => Set<ReleaseSetting>();
    public DbSet<DeathClaim> Claims => Set<DeathClaim>();
    public DbSet<ClaimApproval> ClaimApprovals => Set<ClaimApproval>();
    public DbSet<ClaimAgreement> ClaimAgreements => Set<ClaimAgreement>();
    public DbSet<LoanRepayment> LoanRepayments => Set<LoanRepayment>();
    public DbSet<PartnerClient> PartnerClients => Set<PartnerClient>();
    public DbSet<PartnerFile> PartnerFiles => Set<PartnerFile>();
    public DbSet<BankLoan> BankLoans => Set<BankLoan>();
    public DbSet<BankLoanShare> BankLoanShares => Set<BankLoanShare>();
    public DbSet<Investment> Investments => Set<Investment>();
    public DbSet<InvestmentShare> InvestmentShares => Set<InvestmentShare>();
    public DbSet<ClaimDocument> ClaimDocuments => Set<ClaimDocument>();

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
        // ponytail: the columns added after the first database files were made. EF migrations replace this.
        if (Database.SqlQueryRaw<int>("SELECT COUNT(*) AS Value FROM pragma_table_info('PartnerClients') WHERE name = 'Name'").AsEnumerable().Single() == 0)
            Database.ExecuteSqlRaw("ALTER TABLE PartnerClients ADD COLUMN Name TEXT");
        if (Database.SqlQueryRaw<int>("SELECT COUNT(*) AS Value FROM pragma_table_info('Users') WHERE name = 'Photo'").AsEnumerable().Single() == 0)
            Database.ExecuteSqlRaw("ALTER TABLE Users ADD COLUMN Photo TEXT");
        // Gold and silver used to be one kind.
        Database.ExecuteSqlRaw("UPDATE Investments SET Kind = CASE WHEN Name LIKE '%silver%' AND Name NOT LIKE '%gold%' THEN 'Silver' ELSE 'Gold' END WHERE Kind = 'Gold or silver'");
    }

    public void Audit(Guid? userId, string action) => AuditEntries.Add(new AuditEntry { UserId = userId, Action = action, At = Now });

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>().HasIndex(u => u.Phone).IsUnique();
        b.Entity<Loan>().HasIndex(l => l.LinkHash).IsUnique();
        b.Entity<Loan>().HasIndex(l => l.OwnerId);
        b.Entity<DeathClaim>().HasIndex(c => c.OwnerId);
        b.Entity<ClaimApproval>().HasIndex(a => new { a.ClaimId, a.ReviewerPhone }).IsUnique();
        b.Entity<ClaimAgreement>().HasIndex(a => new { a.ClaimId, a.MemberId }).IsUnique();
        b.Entity<Session>().HasIndex(s => s.TokenHash).IsUnique();
        b.Entity<PartnerClient>().HasIndex(p => new { p.PartnerPhone, p.Phone }).IsUnique();
        b.Entity<PartnerClient>().HasIndex(p => p.Phone);
        b.Entity<ClaimDocument>().HasIndex(d => d.ClaimId);
        b.Entity<PartnerFile>().HasIndex(f => new { f.ClientId, f.ItemId }).IsUnique();
        b.Entity<BankLoan>().HasIndex(l => l.OwnerId);
        b.Entity<BankLoanShare>().HasIndex(s => new { s.BankLoanId, s.MemberId }).IsUnique();
        b.Entity<BankLoanShare>().HasIndex(s => s.MemberId);
        b.Entity<Investment>().HasIndex(i => i.OwnerId);
        b.Entity<InvestmentShare>().HasIndex(s => new { s.InvestmentId, s.MemberId }).IsUnique();
        b.Entity<InvestmentShare>().HasIndex(s => s.MemberId);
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
    public static string Mask(string phone) => phone[..2] + "••••••" + phone[^2..];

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
