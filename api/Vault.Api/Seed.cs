using System.Text;
using System.Text.Json;

namespace Vault.Api;

/// <summary>Development only: sample owners, claims and partner clients, so the reviewer and partner pages have
/// something to show. Runs once; it does nothing when the first sample owner is already there.
/// The same people are in src/fake.ts (the server-less build). Keep the two lists alike.</summary>
public static class Seed
{
    private const string Sample = "9811100031"; // the sample owner the mobile app opens (src/demo.ts)

    public static void Run(VaultDb db, IConfiguration cfg)
    {
        var now = db.Now;
        var reviewers = cfg.GetSection("Reviewers").Get<string[]>() ?? [];
        // Before the check below, so a database that already has the samples gets the staff names too.
        foreach (var (phone, name) in new[] { ("9000000001", "Asha Patil"), ("9000000002", "Rahul Verma"), ("9000000011", "Nitin Mehta") })
        {
            if (!Staff.IsReviewer(cfg, phone) && Staff.PartnerFirm(cfg, phone) is null) continue;
            var u = db.Users.FirstOrDefault(x => x.Phone == phone);
            if (u is null) db.Users.Add(u = new User { Id = Guid.NewGuid(), Phone = phone, CreatedAt = now.AddDays(-60) });
            if (!db.Profiles.Any(p => p.UserId == u.Id)) db.Profiles.Add(new Profile { UserId = u.Id, Name = name });
        }
        db.SaveChanges();
        if (db.Users.Any(u => u.Phone == "9822000001")) return;
        var firm = cfg.GetSection("Partners").GetChildren().FirstOrDefault()?.Key;
        string Day(int d) => now.AddDays(d).AddHours(5.5).ToString("yyyy-MM-dd"); // India time

        (User u, List<Member> ms) Owner(string name, string phone, int days, params (string name, string relation, string phone)[] family)
        {
            var u = new User { Id = Guid.NewGuid(), Phone = phone, CreatedAt = now.AddDays(-60) };
            var ms = family.Select(f => new Member { Id = Guid.NewGuid(), OwnerId = u.Id, Name = f.name, Relation = f.relation, Phone = f.phone, CreatedAt = now.AddDays(-50) }).ToList();
            db.Users.Add(u);
            db.Profiles.Add(new Profile { UserId = u.Id, Name = name });
            db.Members.AddRange(ms);
            db.ReleaseSettings.Add(new ReleaseSetting { OwnerId = u.Id, Days = days, Trusted = string.Join(',', ms.Take(2).Select(m => m.Id)) });
            return (u, ms);
        }

        void Paper((User u, List<Member> ms) o, string title, string type, int? renewsIn, Member? sharedNow = null) => db.Items.Add(new Item
        {
            Id = Guid.NewGuid(), OwnerId = o.u.Id, Tab = "family", Kind = "note", Who = sharedNow is null ? "me" : "now", Reminder = renewsIn is { } r ? Day(r) : null, CreatedAt = now.AddDays(-20),
            Body = JsonSerializer.Serialize(new { title, type, fields = new[] { new[] { "Note", "Sample paper." } }, raw = new { date = renewsIn is { } d ? Day(d) : "", amount = "", note = "Sample paper." } }),
            Access = sharedNow is null ? [] : [new ItemAccess { MemberId = sharedNow.Id }],
        });

        void Claim((User u, List<Member> ms) o, string name, int raisedDaysAgo, int agreed, bool verified = false, int approvals = 0, int? approvedDaysAgo = null, int? releaseIn = null, bool paused = false, bool needsMore = false)
        {
            var date = Day(-raisedDaysAgo - 2);
            var c = new DeathClaim
            {
                Id = Guid.NewGuid(), OwnerId = o.u.Id, MemberId = o.ms[0].Id, DateOfDeath = date, CertName = "death-certificate.svg", CertType = "image/svg+xml",
                Cert = Encoding.UTF8.GetBytes($"""<svg xmlns="http://www.w3.org/2000/svg" width="600" height="760" font-family="Georgia,serif"><rect width="600" height="760" fill="#fbfaf5"/><rect x="18" y="18" width="564" height="724" fill="none" stroke="#8e1b2b" stroke-width="3"/><text x="300" y="96" font-size="30" text-anchor="middle" fill="#2c1019">Certificate of Death</text><text x="300" y="128" font-size="15" text-anchor="middle" fill="#7a5d65">Sample document</text><text x="70" y="220" font-size="19" fill="#2c1019">Name of the deceased: {name}</text><text x="70" y="264" font-size="19" fill="#2c1019">Date of death: {date}</text><text x="70" y="308" font-size="19" fill="#2c1019">Place of death: Pune, Maharashtra</text><text x="70" y="352" font-size="19" fill="#2c1019">Registration number: D-2026-04417</text><circle cx="470" cy="610" r="52" fill="#8e1b2b"/><text x="470" y="617" font-size="15" text-anchor="middle" fill="#fff">REGISTRAR</text></svg>"""),
                RaisedAt = now.AddDays(-raisedDaysAgo), ReviewAt = now.AddDays(3 - raisedDaysAgo), CertVerified = verified, NeedsMore = needsMore,
                ReleaseAt = releaseIn is { } r ? now.AddDays(r) : null, Paused = paused,
            };
            db.Claims.Add(c);
            // With one approval it is the second reviewer's, so the first reviewer listed can give the other one.
            foreach (var phone in approvals == 1 ? reviewers.Skip(1).Take(1) : reviewers.Take(approvals))
                db.ClaimApprovals.Add(new ClaimApproval { ClaimId = c.Id, ReviewerPhone = phone, At = now.AddDays(-(approvedDaysAgo ?? 1)) });
            foreach (var m in o.ms.Take(agreed))
                db.ClaimAgreements.Add(new ClaimAgreement { ClaimId = c.Id, MemberId = m.Id, At = now.AddDays(-raisedDaysAgo) });
        }

        var ramesh = Owner("Ramesh Kulkarni", "9822000001", 14, ("Anita Kulkarni", "Wife", "9822000011"), ("Rohan Kulkarni", "Son", "9822000012"), ("Mahesh Joshi", "Brother", Sample));
        Paper(ramesh, "Family land papers, Satara", "Property paper", null, ramesh.ms[2]);
        Paper(ramesh, "Car insurance", "Insurance policy", 8);
        Paper(ramesh, "Term policy", "Insurance policy", 19);
        var lata = Owner("Lata Deshmukh", "9822000002", 7, ("Vivek Deshmukh", "Son", "9822000021"), ("Neha Deshmukh", "Daughter", "9822000022"));
        Paper(lata, "Health insurance", "Insurance policy", 12);
        Claim(lata, "Lata Deshmukh", 0, 1);
        var suresh = Owner("Suresh Nair", "9822000003", 14, ("Priya Nair", "Wife", "9822000031"), ("Arjun Nair", "Son", "9822000032"), ("Meena Pillai", "Sister", "9822000033"));
        Claim(suresh, "Suresh Nair", 5, 2);
        var farida = Owner("Farida Shaikh", "9822000004", 30, ("Imran Shaikh", "Son", "9822000041"), ("Sana Shaikh", "Daughter", "9822000042"));
        Claim(farida, "Farida Shaikh", 6, 1, verified: true, approvals: 1);
        var gopal = Owner("Gopal Iyer", "9822000005", 14, ("Shanta Iyer", "Wife", "9822000051"), ("Karthik Iyer", "Son", "9822000052"));
        Claim(gopal, "Gopal Iyer", 12, 2, verified: true, approvals: 2, approvedDaysAgo: 5, releaseIn: 9);
        var kamala = Owner("Kamala Reddy", "9822000006", 7, ("Ravi Reddy", "Son", "9822000061"), ("Divya Reddy", "Daughter", "9822000062"));
        Claim(kamala, "Kamala Reddy", 20, 2, verified: true, approvals: 2, approvedDaysAgo: 10, releaseIn: -3);
        var vinod = Owner("Vinod Agarwal", "9822000007", 14, ("Sarita Agarwal", "Wife", "9822000071"), ("Nikhil Agarwal", "Son", "9822000072"));
        Paper(vinod, "Shop insurance", "Insurance policy", 5);
        Paper(vinod, "Fixed deposit", "Bank or investment", 24);
        Claim(vinod, "Vinod Agarwal", 1, 1);
        var shobha = Owner("Shobha Menon", "9822000008", 14, ("Deepa Menon", "Daughter", "9822000081"), ("Ajay Menon", "Son", "9822000082"));
        Paper(shobha, "Home loan papers", "Bank or investment", 15);
        Claim(shobha, "Shobha Menon", 4, 2, needsMore: true);
        var joseph = Owner("Joseph D'Souza", "9822000009", 30, ("Maria D'Souza", "Wife", "9822000091"), ("Kevin D'Souza", "Son", "9822000092"));
        Claim(joseph, "Joseph D'Souza", 9, 2, verified: true, approvals: 2, approvedDaysAgo: 2, releaseIn: 28, paused: true);
        var anil = Owner("Anil Bhosale", "9822000010", 7, ("Sunanda Bhosale", "Wife", "9822000101"), ("Tejas Bhosale", "Son", "9822000102"));
        Claim(anil, "Anil Bhosale", 30, 2, verified: true, approvals: 2, approvedDaysAgo: 18, releaseIn: -11);
        var rekha = Owner("Rekha Pandey", "9822000011", 14, ("Amit Pandey", "Son", "9822000111"), ("Pooja Pandey", "Daughter", "9822000112"));
        Paper(rekha, "Health insurance", "Insurance policy", 3);
        Paper(rekha, "Locker rent", "Bill or receipt", 27);

        if (firm is not null)
        {
            void Client(string phone, string status, int daysAgo, string? name = null) => db.PartnerClients.Add(new PartnerClient { PartnerPhone = firm, Phone = phone, Name = name, Status = status, InvitedAt = now.AddDays(-daysAgo) });
            Client(ramesh.u.Phone, "active", 40, "Ramesh Kulkarni"); Client(lata.u.Phone, "active", 33, "Lata Deshmukh"); Client(gopal.u.Phone, "active", 21, "Gopal Iyer");
            Client(vinod.u.Phone, "active", 18, "Vinod Agarwal"); Client(shobha.u.Phone, "active", 12, "Shobha Menon"); Client(rekha.u.Phone, "active", 6, "Rekha Pandey");
            Client(Sample, "invited", 2, "Mahesh Joshi"); Client("9833300007", "invited", 9, "Sunil Gokhale"); Client("9833300008", "invited", 15, "Farhan Qureshi"); Client("9833300010", "invited", 4, "Kavita Shinde");
            Client("9833300011", "invited", 1, "Leela Rao"); Client("9833300009", "declined", 26, "Prakash Menon"); Client("9833300012", "declined", 30, "Usha Bhatt");
        }
        db.SaveChanges();
        // Two active clients already show the firm a file each.
        foreach (var (u, title) in new[] { (ramesh.u, "Car insurance"), (vinod.u, "Fixed deposit") })
            if (db.PartnerClients.FirstOrDefault(p => p.Phone == u.Phone && p.PartnerPhone == firm) is { } c)
                db.PartnerFiles.Add(new PartnerFile { ClientId = c.Id, ItemId = db.Items.First(i => i.OwnerId == u.Id && i.Body.Contains(title)).Id });
        db.SaveChanges();
    }
}
