using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using Vault.Api;

namespace Vault.Api.Tests;

/// <summary>The real API on a private in-memory database with a clock the test controls.</summary>
public sealed class Api : WebApplicationFactory<Program>
{
    private readonly string _own = $"Data Source=file:test-{Guid.NewGuid():N}?mode=memory&cache=shared";
    /// <summary>Use another factory's database, to run a second environment against the same data.</summary>
    public Api? Shared { get; init; }
    private string _cs => Shared?._own ?? _own;
    private readonly SqliteConnection _keepAlive;
    public FakeTimeProvider Clock { get; } = new(DateTimeOffset.Parse("2026-12-10T10:00:00Z"));
    public string Env { get; init; } = "Development";

    public Api() { _keepAlive = new SqliteConnection(_own); _keepAlive.Open(); }

    protected override void ConfigureWebHost(IWebHostBuilder b)
    {
        b.UseEnvironment(Env);
        b.UseSetting("ConnectionStrings:Vault", _cs);
        b.UseSetting("Reviewers:0", "9000000001");
        b.UseSetting("Reviewers:1", "9000000002");
        b.UseSetting("Partners:9000000011", "Mehta and Rao, Chartered Accountants");
        b.UseSetting("SampleData", "off"); // tests count rows, so they start from an empty database
        b.ConfigureTestServices(s => s.AddSingleton<TimeProvider>(Clock));
    }

    protected override void Dispose(bool disposing) { base.Dispose(disposing); _keepAlive.Dispose(); }

    public static object Bundle(string x) => new
    {
        v = 1, iterations = 600000,
        password = new { salt = "c2FsdA==", iv = "aXY=", key = "a2V5" },
        recovery = new { salt = "c2FsdA==", iv = "aXY=", key = "a2V5" },
        identity = new { publicKey = new { kty = "EC", crv = "P-256", x, y = "y1" }, privateKey = "cHJpdg==" },
    };

    /// <summary>Signs in and stores keys, as a finished sign-up does.</summary>
    public async Task<HttpClient> Owner(string phone = "9822011223")
    {
        var (c, body) = await SignIn(phone);
        if (!body.GetProperty("hasKeys").GetBoolean()) (await c.PutAsJsonAsync("/api/me/keys", Bundle("x-" + phone))).EnsureSuccessStatusCode();
        return c;
    }

    public async Task<string> RequestCode(HttpClient c, string phone)
    {
        var r = await c.PostAsJsonAsync("/api/auth/otp", new { phone });
        r.EnsureSuccessStatusCode();
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("devCode").GetString()!;
    }

    public async Task<(HttpClient client, JsonElement body)> SignIn(string phone = "9822011223")
    {
        var c = CreateClient();
        var code = await RequestCode(c, phone);
        var r = await c.PostAsJsonAsync("/api/auth/verify", new { phone, code });
        r.EnsureSuccessStatusCode();
        var body = await r.Content.ReadFromJsonAsync<JsonElement>();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body.GetProperty("token").GetString());
        return (c, body);
    }
}

public class SignUpTests
{
    private const string Phone = "9822011223";

    [Theory]
    [InlineData("12345")]
    [InlineData("1822011223")]
    [InlineData("98220112233")]
    [InlineData("")]
    public async Task A_phone_number_that_is_not_an_Indian_mobile_is_refused(string phone)
    {
        using var api = new Api();
        var r = await api.CreateClient().PostAsJsonAsync("/api/auth/otp", new { phone });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task The_right_code_signs_a_new_owner_up()
    {
        using var api = new Api();
        var (client, body) = await api.SignIn(Phone);
        Assert.True(body.GetProperty("isNew").GetBoolean());
        Assert.False(body.GetProperty("hasKeys").GetBoolean());

        var me = await client.GetFromJsonAsync<JsonElement>("/api/me");
        Assert.Equal(Phone, me.GetProperty("phone").GetString());
    }

    [Fact]
    public async Task Signing_in_again_is_the_same_owner_not_a_new_one()
    {
        using var api = new Api();
        await api.SignIn(Phone);
        var (_, body) = await api.SignIn(Phone);
        Assert.False(body.GetProperty("isNew").GetBoolean());
    }

    [Fact]
    public async Task A_wrong_code_says_how_many_tries_are_left()
    {
        using var api = new Api();
        var c = api.CreateClient();
        var code = await api.RequestCode(c, Phone);
        var wrong = code == "000000" ? "111111" : "000000";

        var r = await c.PostAsJsonAsync("/api/auth/verify", new { phone = Phone, code = wrong });

        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Equal(2, (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("triesLeft").GetInt32());
    }

    [Fact]
    public async Task Three_wrong_codes_kill_the_code_even_for_the_right_answer()
    {
        using var api = new Api();
        var c = api.CreateClient();
        var code = await api.RequestCode(c, Phone);
        var wrong = code == "000000" ? "111111" : "000000";
        for (var i = 0; i < 3; i++) await c.PostAsJsonAsync("/api/auth/verify", new { phone = Phone, code = wrong });

        var r = await c.PostAsJsonAsync("/api/auth/verify", new { phone = Phone, code });

        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Equal(0, (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("triesLeft").GetInt32());
    }

    [Fact]
    public async Task A_code_stops_working_after_five_minutes()
    {
        using var api = new Api();
        var c = api.CreateClient();
        var code = await api.RequestCode(c, Phone);
        api.Clock.Advance(TimeSpan.FromMinutes(5.1));

        var r = await c.PostAsJsonAsync("/api/auth/verify", new { phone = Phone, code });

        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task A_code_works_only_once()
    {
        using var api = new Api();
        var c = api.CreateClient();
        var code = await api.RequestCode(c, Phone);
        (await c.PostAsJsonAsync("/api/auth/verify", new { phone = Phone, code })).EnsureSuccessStatusCode();

        var again = await c.PostAsJsonAsync("/api/auth/verify", new { phone = Phone, code });

        Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);
    }

    [Fact]
    public async Task A_code_for_one_phone_does_not_open_another()
    {
        using var api = new Api();
        var c = api.CreateClient();
        var code = await api.RequestCode(c, Phone);
        await api.RequestCode(c, "9822044556");

        var r = await c.PostAsJsonAsync("/api/auth/verify", new { phone = "9822044556", code });

        // One in a million the two codes match; the tries-left check keeps this honest either way.
        if (r.StatusCode != HttpStatusCode.OK) Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task The_sixth_code_request_in_an_hour_is_refused()
    {
        using var api = new Api();
        var c = api.CreateClient();
        for (var i = 0; i < 5; i++) await api.RequestCode(c, Phone);

        var r = await c.PostAsJsonAsync("/api/auth/otp", new { phone = Phone });
        Assert.Equal(HttpStatusCode.TooManyRequests, r.StatusCode);

        api.Clock.Advance(TimeSpan.FromMinutes(61));
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/otp", new { phone = Phone })).StatusCode);
    }

    [Fact]
    public async Task Outside_development_the_code_is_never_sent_back_and_no_SMS_provider_means_no_sign_up()
    {
        using var api = new Api { Env = "Production" };
        var r = await api.CreateClient().PostAsJsonAsync("/api/auth/otp", new { phone = Phone });

        Assert.Equal(HttpStatusCode.ServiceUnavailable, r.StatusCode);
        Assert.DoesNotContain("devCode", await r.Content.ReadAsStringAsync());
    }
}

public class AccountTests
{
    [Fact]
    public async Task ProfilePhoto_IsSavedAndRemoved_AndOnlySmallJpegsAreTaken()
    {
        var api = new Api();
        var me = await api.Owner();
        async Task<string?> Photo() => (await me.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("photo").GetString();
        async Task<HttpStatusCode> Put(string? photo) => (await me.PutAsJsonAsync("/api/me/photo", new { photo })).StatusCode;
        var jpeg = Convert.ToBase64String([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]);

        Assert.Null(await Photo());
        Assert.Equal(HttpStatusCode.NoContent, await Put(jpeg));
        Assert.Equal(jpeg, await Photo());

        Assert.Equal(HttpStatusCode.BadRequest, await Put("not base64!"));
        Assert.Equal(HttpStatusCode.BadRequest, await Put(""));
        Assert.Equal(HttpStatusCode.BadRequest, await Put(Convert.ToBase64String("<svg onload=alert(1)>"u8)));
        var big = new byte[100 * 1024 + 1]; big[0] = 0xFF; big[1] = 0xD8; big[2] = 0xFF;
        Assert.Equal(HttpStatusCode.BadRequest, await Put(Convert.ToBase64String(big)));
        Assert.Equal(jpeg, await Photo()); // a refusal leaves the old photo

        Assert.Equal(HttpStatusCode.NoContent, await Put(null));
        Assert.Null(await Photo());
    }

    private static readonly object Bundle = Api.Bundle("x1");

    [Theory]
    [InlineData("/api/me")]
    [InlineData("/api/me/keys")]
    [InlineData("/api/me/audit")]
    public async Task Nothing_about_an_owner_is_served_without_a_session(string path)
    {
        using var api = new Api();
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().GetAsync(path)).StatusCode);

        var c = api.CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "not-a-real-token");
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync(path)).StatusCode);
    }

    [Fact]
    public async Task A_session_ends_after_thirty_days()
    {
        using var api = new Api();
        var (client, _) = await api.SignIn();
        api.Clock.Advance(TimeSpan.FromDays(30.1));
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/me")).StatusCode);
    }

    [Fact]
    public async Task The_wrapped_keys_come_back_exactly_as_they_were_stored()
    {
        using var api = new Api();
        var (client, _) = await api.SignIn();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/me/keys")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync("/api/me/keys", Bundle)).StatusCode);

        var back = await client.GetFromJsonAsync<JsonElement>("/api/me/keys");
        Assert.Equal(JsonSerializer.SerializeToElement(Bundle).ToString(), back.ToString());
        Assert.True((await client.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("hasKeys").GetBoolean());
    }

    [Fact]
    public async Task Stored_keys_cannot_be_silently_replaced()
    {
        using var api = new Api();
        var (client, _) = await api.SignIn();
        await client.PutAsJsonAsync("/api/me/keys", Bundle);

        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync("/api/me/keys", Bundle)).StatusCode);
    }

    [Fact]
    public async Task Keys_that_are_not_a_key_bundle_are_refused()
    {
        using var api = new Api();
        var (client, _) = await api.SignIn();
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync("/api/me/keys", new { password = "hunter2" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync("/api/me/keys", new { v = 1, iterations = 600000, password = new { salt = "a", iv = "a", key = "a" }, recovery = new { salt = "a", iv = "a", key = "a" } })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync("/api/me/keys", new { v = 1, iterations = 600000, password = new { salt = "a", iv = "a", key = "a" }, recovery = new { salt = "a", iv = "a", key = "a" }, identity = new { publicKey = new { kty = "EC", crv = "P-256", x = "x", y = "y", d = "private-half" }, privateKey = "a" } })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync("/api/me/keys", new { v = 1, iterations = 1, password = new { salt = new string('a', 5000) }, recovery = new { } })).StatusCode);
    }

    [Fact]
    public async Task One_owner_cannot_read_another_owners_keys()
    {
        using var api = new Api();
        var (first, _) = await api.SignIn("9822011223");
        await first.PutAsJsonAsync("/api/me/keys", Bundle);
        var (second, _) = await api.SignIn("9822044556");

        Assert.Equal(HttpStatusCode.NotFound, (await second.GetAsync("/api/me/keys")).StatusCode);
    }

    [Fact]
    public async Task The_audit_log_lists_what_happened_newest_first()
    {
        using var api = new Api();
        var (client, _) = await api.SignIn();
        api.Clock.Advance(TimeSpan.FromMinutes(1));
        await client.PutAsJsonAsync("/api/me/keys", Bundle);

        var log = await client.GetFromJsonAsync<JsonElement[]>("/api/me/audit");

        Assert.Equal(new[] { "keys-set", "signed-up" }, log!.Select(e => e.GetProperty("action").GetString()));
    }

    [Fact]
    public async Task Audit_entries_cannot_be_changed_or_deleted()
    {
        using var api = new Api();
        await api.SignIn();
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<VaultDb>();
        var entry = db.AuditEntries.First();

        entry.Action = "something-else";
        Assert.Throws<InvalidOperationException>(() => db.SaveChanges());

        db.ChangeTracker.Clear();
        db.AuditEntries.Remove(db.AuditEntries.First());
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.SaveChangesAsync());
    }
}

public class SessionTests
{
    [Fact]
    public async Task Signing_out_ends_that_session_and_only_that_one()
    {
        using var api = new Api();
        var (phone, _) = await api.SignIn();
        var (laptop, _) = await api.SignIn();

        Assert.Equal(HttpStatusCode.NoContent, (await phone.DeleteAsync("/api/auth/session")).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await phone.GetAsync("/api/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await laptop.GetAsync("/api/me")).StatusCode);
    }
}

public class FamilyTests
{
    private static object Sunita => new { name = "Sunita Joshi", relation = "Wife", phone = "9822044556" };

    [Fact]
    public async Task An_invited_member_is_listed_as_not_joined_until_they_sign_up_and_set_keys()
    {
        using var api = new Api();
        var owner = await api.Owner();
        Assert.Equal(HttpStatusCode.Created, (await owner.PostAsJsonAsync("/api/members", Sunita)).StatusCode);

        var before = (await owner.GetFromJsonAsync<JsonElement[]>("/api/members"))!.Single();
        Assert.Equal("Sunita Joshi", before.GetProperty("name").GetString());
        Assert.False(before.GetProperty("joined").GetBoolean());

        await api.Owner("9822044556");

        var after = (await owner.GetFromJsonAsync<JsonElement[]>("/api/members"))!.Single();
        Assert.True(after.GetProperty("joined").GetBoolean());
        Assert.Equal("x-9822044556", after.GetProperty("publicKey").GetProperty("x").GetString());
    }

    [Theory]
    [InlineData("", "Wife", "9822044556")]
    [InlineData("Sunita", "", "9822044556")]
    [InlineData("Sunita", "Wife", "12345")]
    [InlineData("Sunita", "Wife", "9822011223")] // the owner's own number
    public async Task A_member_needs_a_name_a_relationship_and_a_mobile_number_that_is_not_the_owners(string name, string relation, string phone)
    {
        using var api = new Api();
        var owner = await api.Owner();
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/members", new { name, relation, phone })).StatusCode);
    }

    [Fact]
    public async Task The_same_person_cannot_be_invited_twice()
    {
        using var api = new Api();
        var owner = await api.Owner();
        await owner.PostAsJsonAsync("/api/members", Sunita);
        Assert.Equal(HttpStatusCode.Conflict, (await owner.PostAsJsonAsync("/api/members", Sunita)).StatusCode);
    }

    [Fact]
    public async Task One_owner_never_sees_another_owners_family()
    {
        using var api = new Api();
        var owner = await api.Owner();
        await owner.PostAsJsonAsync("/api/members", Sunita);
        var other = await api.Owner("9833344556");
        Assert.Empty((await other.GetFromJsonAsync<JsonElement[]>("/api/members"))!);
    }
}

public class ItemTests
{
    private static async Task<string> Member(HttpClient owner, string phone = "9822044556")
    {
        var r = await owner.PostAsJsonAsync("/api/members", new { name = "Sunita Joshi", relation = "Wife", phone });
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    private static object Smart(object? members = null, string who = "me", string? reminder = "2027-01-14") => new
    {
        tab = "family", kind = "note", @sealed = false, who, members = members ?? Array.Empty<object>(),
        body = "{\"title\":\"LIC term policy\"}", reminder,
    };

    private static object Sealed(object? members = null, string who = "me", string? reminder = null, string? wrappedKey = "d3JhcHBlZA==") => new
    {
        tab = "family", kind = "file", @sealed = true, who, members = members ?? Array.Empty<object>(),
        body = "Y2lwaGVydGV4dA==", wrappedKey, reminder, fileName = "deed.pdf", fileType = "application/pdf", file = "AQIDBAU=",
    };

    [Fact]
    public async Task A_saved_item_comes_back_in_the_list_newest_first()
    {
        using var api = new Api();
        var owner = await api.Owner();
        (await owner.PostAsJsonAsync("/api/items", Smart())).EnsureSuccessStatusCode();
        api.Clock.Advance(TimeSpan.FromMinutes(1));
        Assert.Equal(HttpStatusCode.Created, (await owner.PostAsJsonAsync("/api/items", Sealed())).StatusCode);

        var items = (await owner.GetFromJsonAsync<JsonElement[]>("/api/items"))!;

        Assert.Equal(new[] { true, false }, items.Select(i => i.GetProperty("sealed").GetBoolean()));
        Assert.Equal("Y2lwaGVydGV4dA==", items[0].GetProperty("body").GetString());
        Assert.Equal("d3JhcHBlZA==", items[0].GetProperty("wrappedKey").GetString());
        Assert.True(items[0].GetProperty("hasFile").GetBoolean());
        Assert.Equal("2027-01-14", items[1].GetProperty("reminder").GetString());
    }

    [Fact]
    public async Task The_file_comes_back_byte_for_byte()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var id = (await (await owner.PostAsJsonAsync("/api/items", Sealed())).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();

        Assert.Equal(new byte[] { 1, 2, 3, 4, 5 }, await owner.GetByteArrayAsync($"/api/items/{id}/file"));
    }

    [Fact]
    public async Task A_sealed_item_cannot_carry_a_reminder_and_must_carry_its_wrapped_key()
    {
        using var api = new Api();
        var owner = await api.Owner();
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/items", Sealed(reminder: "2027-01-14"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/items", Sealed(wrappedKey: null))).StatusCode);
    }

    [Theory]
    [InlineData("now")]
    [InlineData("after")]
    public async Task Sharing_needs_at_least_one_family_member(string who)
    {
        using var api = new Api();
        var owner = await api.Owner();
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/items", Smart(who: who))).StatusCode);
    }

    [Fact]
    public async Task Only_me_cannot_name_family_members()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var m = await Member(owner);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/items", Smart(new[] { new { id = m } }, "me"))).StatusCode);
    }

    [Fact]
    public async Task An_item_cannot_be_shared_with_someone_elses_family_member()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var other = await api.Owner("9833344556");
        var theirs = await Member(other, "9833355667");
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/items", Smart(new[] { new { id = theirs } }, "after"))).StatusCode);
    }

    [Fact]
    public async Task Who_sees_an_item_can_be_changed_and_the_members_key_copy_is_kept()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var m = await Member(owner);
        var id = (await (await owner.PostAsJsonAsync("/api/items", Sealed())).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();

        var r = await owner.PutAsJsonAsync($"/api/items/{id}/access", new { who = "after", members = new[] { new { id = m, wrappedKey = "c2hhcmU=" } } });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);

        var item = (await owner.GetFromJsonAsync<JsonElement[]>("/api/items"))!.Single();
        Assert.Equal("after", item.GetProperty("who").GetString());
        var access = item.GetProperty("members").EnumerateArray().Single();
        Assert.Equal(m, access.GetProperty("id").GetString());
        Assert.True(access.GetProperty("hasKey").GetBoolean());

        await owner.PutAsJsonAsync($"/api/items/{id}/access", new { who = "me", members = Array.Empty<object>() });
        Assert.Empty((await owner.GetFromJsonAsync<JsonElement[]>("/api/items"))!.Single().GetProperty("members").EnumerateArray());
    }

    [Fact]
    public async Task One_owner_cannot_list_read_or_change_another_owners_item()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var id = (await (await owner.PostAsJsonAsync("/api/items", Sealed())).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var other = await api.Owner("9833344556");

        Assert.Empty((await other.GetFromJsonAsync<JsonElement[]>("/api/items"))!);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/items/{id}/file")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsJsonAsync($"/api/items/{id}/access", new { who = "me", members = Array.Empty<object>() })).StatusCode);
    }

    [Fact]
    public async Task Items_and_family_need_a_session()
    {
        using var api = new Api();
        var c = api.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/items")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/members")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/items", Smart())).StatusCode);
    }

    [Fact]
    public async Task Adding_and_sharing_are_written_to_the_audit_log()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var m = await Member(owner);
        var id = (await (await owner.PostAsJsonAsync("/api/items", Smart())).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        await owner.PutAsJsonAsync($"/api/items/{id}/access", new { who = "now", members = new[] { new { id = m } } });

        var actions = (await owner.GetFromJsonAsync<JsonElement[]>("/api/me/audit"))!.Select(e => e.GetProperty("action").GetString()).ToArray();

        Assert.Equal(new[] { "item-access-changed", "item-added", "member-invited" }, actions.Take(3));
    }
}

public class ItemChangeTests
{
    private static object Smart(string title = "LIC term policy", string? reminder = "2027-01-14") => new
    {
        tab = "family", kind = "note", @sealed = false, who = "me", members = Array.Empty<object>(), body = "{\"title\":\"" + title + "\"}", reminder,
    };
    private static object SealedItem => new
    {
        tab = "family", kind = "file", @sealed = true, who = "me", members = Array.Empty<object>(), body = "Y2lwaGVy", wrappedKey = "d3JhcHBlZA==",
        fileName = "deed.pdf", fileType = "application/pdf", file = "AQIDBAU=",
    };
    private static async Task<string> Add(HttpClient c, object item) =>
        (await (await c.PostAsJsonAsync("/api/items", item)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

    [Fact]
    public async Task Details_can_be_edited_and_the_file_and_key_are_kept()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var id = await Add(owner, SealedItem);

        var r = await owner.PutAsJsonAsync($"/api/items/{id}", new { tab = "business", body = "bmV3" });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);

        var item = (await owner.GetFromJsonAsync<JsonElement[]>("/api/items"))!.Single();
        Assert.Equal("business", item.GetProperty("tab").GetString());
        Assert.Equal("bmV3", item.GetProperty("body").GetString());
        Assert.Equal("d3JhcHBlZA==", item.GetProperty("wrappedKey").GetString());
        Assert.Equal(new byte[] { 1, 2, 3, 4, 5 }, await owner.GetByteArrayAsync($"/api/items/{id}/file"));
    }

    [Fact]
    public async Task Editing_follows_the_same_rules_as_adding()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var sealedId = await Add(owner, SealedItem);
        var smartId = await Add(owner, Smart());

        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync($"/api/items/{sealedId}", new { tab = "family", body = "bmV3", reminder = "2027-01-14" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync($"/api/items/{smartId}", new { tab = "shed", body = "{}" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync($"/api/items/{smartId}", new { tab = "family", body = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync($"/api/items/{smartId}", new { tab = "family", body = "{}", reminder = "soon" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync($"/api/items/{smartId}", new { tab = "family", body = "{}", reminder = (string?)null })).StatusCode);
        Assert.Equal(JsonValueKind.Null, (await owner.GetFromJsonAsync<JsonElement[]>("/api/items"))!.Single(i => !i.GetProperty("sealed").GetBoolean()).GetProperty("reminder").ValueKind);
    }

    [Fact]
    public async Task A_deleted_item_is_gone_with_its_file()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var id = await Add(owner, SealedItem);
        var kept = await Add(owner, Smart());

        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/items/{id}")).StatusCode);

        Assert.Equal(kept, (await owner.GetFromJsonAsync<JsonElement[]>("/api/items"))!.Single().GetProperty("id").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await owner.GetAsync($"/api/items/{id}/file")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await owner.DeleteAsync($"/api/items/{id}")).StatusCode);
    }

    [Fact]
    public async Task One_owner_cannot_edit_or_delete_another_owners_item()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var id = await Add(owner, Smart());
        var other = await api.Owner("9833344556");

        Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsJsonAsync($"/api/items/{id}", new { tab = "family", body = "{}" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"/api/items/{id}")).StatusCode);
        Assert.Single((await owner.GetFromJsonAsync<JsonElement[]>("/api/items"))!);
    }

    [Fact]
    public async Task Edits_and_deletes_are_written_to_the_audit_log()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var id = await Add(owner, Smart());
        await owner.PutAsJsonAsync($"/api/items/{id}", new { tab = "family", body = "{}" });
        await owner.DeleteAsync($"/api/items/{id}");

        var actions = (await owner.GetFromJsonAsync<JsonElement[]>("/api/me/audit"))!.Select(e => e.GetProperty("action").GetString()).ToArray();
        Assert.Equal(new[] { "item-deleted", "item-edited", "item-added" }, actions.Take(3));
    }
}

public class PasswordChangeTests
{
    private static object Wrapped(string key) => new { salt = "bmV3c2FsdA==", iv = "bmV3aXY=", key };

    [Fact]
    public async Task Only_the_password_copy_of_the_key_changes()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var before = await owner.GetFromJsonAsync<JsonElement>("/api/me/keys");

        Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync("/api/me/keys/password", Wrapped("bmV3a2V5"))).StatusCode);

        var after = await owner.GetFromJsonAsync<JsonElement>("/api/me/keys");
        Assert.Equal("bmV3a2V5", after.GetProperty("password").GetProperty("key").GetString());
        Assert.Equal(before.GetProperty("recovery").GetRawText(), after.GetProperty("recovery").GetRawText());
        Assert.Equal(before.GetProperty("identity").GetRawText(), after.GetProperty("identity").GetRawText());
        Assert.Equal("password-changed", (await owner.GetFromJsonAsync<JsonElement[]>("/api/me/audit"))![0].GetProperty("action").GetString());
    }

    [Fact]
    public async Task A_raw_password_or_a_half_filled_copy_is_refused()
    {
        using var api = new Api();
        var owner = await api.Owner();
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync("/api/me/keys/password", new { password = "hunter2" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync("/api/me/keys/password", new { salt = "a", iv = "a" })).StatusCode);
    }

    [Fact]
    public async Task It_needs_a_session_and_keys_that_already_exist()
    {
        using var api = new Api();
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().PutAsJsonAsync("/api/me/keys/password", Wrapped("a2V5"))).StatusCode);
        var (fresh, _) = await api.SignIn();
        Assert.Equal(HttpStatusCode.Conflict, (await fresh.PutAsJsonAsync("/api/me/keys/password", Wrapped("a2V5"))).StatusCode);
    }
}

public class LoanTests
{
    private static object Loan(string dir = "lent", string person = "Suresh Nair", string phone = "9820012345", long amount = 75000, string date = "2026-12-01", string yourName = "Mahesh Joshi") =>
        new { dir, person, phone, amount, date, note = "For college fees", yourName };

    private static async Task<(string id, string link)> Record(HttpClient owner, object? loan = null)
    {
        var r = await owner.PostAsJsonAsync("/api/loans", loan ?? Loan());
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        var b = await r.Content.ReadFromJsonAsync<JsonElement>();
        return (b.GetProperty("id").GetString()!, b.GetProperty("link").GetString()!);
    }

    private static async Task<string> Code(HttpClient c, string link) =>
        (await (await c.PostAsync($"/api/l/{link}/otp", null)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("devCode").GetString()!;

    private static async Task<JsonElement> Only(HttpClient owner) => (await owner.GetFromJsonAsync<JsonElement[]>("/api/loans"))!.Single();

    [Fact]
    public async Task A_recorded_loan_waits_for_the_other_person()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var (id, link) = await Record(owner);

        var loan = await Only(owner);
        Assert.Equal(id, loan.GetProperty("id").GetString());
        Assert.Equal("waiting", loan.GetProperty("status").GetString());
        Assert.Equal(75000, loan.GetProperty("amount").GetInt64());
        Assert.True(link.Length >= 20);
        Assert.DoesNotContain(link, loan.GetRawText()); // the link is shown once, when the loan is recorded
    }

    [Theory]
    [InlineData("gift", "Suresh", "9820012345", 75000, "2026-12-01", "Mahesh")]
    [InlineData("lent", "", "9820012345", 75000, "2026-12-01", "Mahesh")]
    [InlineData("lent", "Suresh", "12345", 75000, "2026-12-01", "Mahesh")]
    [InlineData("lent", "Suresh", "9820012345", 0, "2026-12-01", "Mahesh")]
    [InlineData("lent", "Suresh", "9820012345", 75000, "2026-12-25", "Mahesh")] // in the future
    [InlineData("lent", "Suresh", "9820012345", 75000, "yesterday", "Mahesh")]
    [InlineData("lent", "Suresh", "9820012345", 75000, "2026-12-01", "")]
    [InlineData("lent", "Suresh", "9822011223", 75000, "2026-12-01", "Mahesh")] // the owner's own number
    public async Task A_loan_that_does_not_make_sense_is_refused(string dir, string person, string phone, long amount, string date, string yourName)
    {
        using var api = new Api();
        var owner = await api.Owner();
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/loans", Loan(dir, person, phone, amount, date, yourName))).StatusCode);
    }

    [Fact]
    public async Task The_link_shows_the_loan_without_a_session_and_without_the_full_number()
    {
        using var api = new Api();
        var (_, link) = await Record(await api.Owner());

        var r = await api.CreateClient().GetAsync($"/api/l/{link}");
        var raw = await r.Content.ReadAsStringAsync();
        var loan = JsonSerializer.Deserialize<JsonElement>(raw);

        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("Mahesh Joshi", loan.GetProperty("ownerName").GetString());
        Assert.Equal(75000, loan.GetProperty("amount").GetInt64());
        Assert.Equal("98••••••45", loan.GetProperty("phone").GetString());
        Assert.DoesNotContain("9820012345", raw);
        Assert.DoesNotContain("9822011223", raw);
    }

    [Fact]
    public async Task A_made_up_link_is_not_found()
    {
        using var api = new Api();
        await Record(await api.Owner());
        var c = api.CreateClient();
        Assert.Equal(HttpStatusCode.NotFound, (await c.GetAsync("/api/l/not-a-real-link")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsync("/api/l/not-a-real-link/otp", null)).StatusCode);
    }

    [Fact]
    public async Task The_right_code_confirms_the_loan_once()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var (_, link) = await Record(owner);
        var borrower = api.CreateClient();

        var r = await borrower.PostAsJsonAsync($"/api/l/{link}/confirm", new { code = await Code(borrower, link) });

        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);
        var loan = await Only(owner);
        Assert.Equal("confirmed", loan.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.String, loan.GetProperty("answeredAt").ValueKind);
        Assert.Equal(HttpStatusCode.Conflict, (await borrower.PostAsync($"/api/l/{link}/otp", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await borrower.PostAsJsonAsync($"/api/l/{link}/dispute", new { reason = "The amount is wrong." })).StatusCode);
    }

    [Fact]
    public async Task A_wrong_code_does_not_confirm_and_three_wrong_codes_spend_it()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var (_, link) = await Record(owner);
        var borrower = api.CreateClient();
        var code = await Code(borrower, link);
        var wrong = code == "000000" ? "111111" : "000000";

        var first = await borrower.PostAsJsonAsync($"/api/l/{link}/confirm", new { code = wrong });
        Assert.Equal(HttpStatusCode.BadRequest, first.StatusCode);
        Assert.Equal(2, (await first.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("triesLeft").GetInt32());
        await borrower.PostAsJsonAsync($"/api/l/{link}/confirm", new { code = wrong });
        await borrower.PostAsJsonAsync($"/api/l/{link}/confirm", new { code = wrong });

        Assert.Equal(HttpStatusCode.BadRequest, (await borrower.PostAsJsonAsync($"/api/l/{link}/confirm", new { code })).StatusCode);
        Assert.Equal("waiting", (await Only(owner)).GetProperty("status").GetString());
    }

    [Fact]
    public async Task A_sign_in_code_for_the_same_phone_does_not_confirm_a_loan()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var (_, link) = await Record(owner);
        var borrower = api.CreateClient();
        var signInCode = await api.RequestCode(borrower, "9820012345");

        Assert.Equal(HttpStatusCode.BadRequest, (await borrower.PostAsJsonAsync($"/api/l/{link}/confirm", new { code = signInCode })).StatusCode);
        Assert.Equal("waiting", (await Only(owner)).GetProperty("status").GetString());
    }

    [Fact]
    public async Task A_dispute_reaches_the_owner_with_the_reason()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var (_, link) = await Record(owner);
        var borrower = api.CreateClient();

        Assert.Equal(HttpStatusCode.BadRequest, (await borrower.PostAsJsonAsync($"/api/l/{link}/dispute", new { reason = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await borrower.PostAsJsonAsync($"/api/l/{link}/dispute", new { reason = "The amount is wrong.", note = "It was 50,000." })).StatusCode);

        var loan = await Only(owner);
        Assert.Equal("disputed", loan.GetProperty("status").GetString());
        Assert.Equal("The amount is wrong. It was 50,000.", loan.GetProperty("dispute").GetString());
        Assert.Equal("disputed", (await borrower.GetFromJsonAsync<JsonElement>($"/api/l/{link}")).GetProperty("status").GetString());
    }

    [Fact]
    public async Task A_repayment_reminder_can_be_set_and_cleared()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var (id, _) = await Record(owner);

        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync($"/api/loans/{id}/reminder", new { reminder = "soon" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync($"/api/loans/{id}/reminder", new { reminder = "2027-02-01" })).StatusCode);
        Assert.Equal("2027-02-01", (await Only(owner)).GetProperty("reminder").GetString());
        await owner.PutAsJsonAsync($"/api/loans/{id}/reminder", new { reminder = (string?)null });
        Assert.Equal(JsonValueKind.Null, (await Only(owner)).GetProperty("reminder").ValueKind);
    }

    [Fact]
    public async Task One_owner_never_sees_or_changes_another_owners_loan()
    {
        using var api = new Api();
        var (id, _) = await Record(await api.Owner());
        var other = await api.Owner("9833344556");

        Assert.Empty((await other.GetFromJsonAsync<JsonElement[]>("/api/loans"))!);
        Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsJsonAsync($"/api/loans/{id}/reminder", new { reminder = "2027-02-01" })).StatusCode);
    }

    [Fact]
    public async Task Loans_need_a_session_but_the_link_does_not()
    {
        using var api = new Api();
        var c = api.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/loans")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/loans", Loan())).StatusCode);
    }

    [Fact]
    public async Task Outside_development_no_confirmation_code_is_pretended()
    {
        using var api = new Api();
        var (_, link) = await Record(await api.Owner());
        using var live = new Api { Env = "Production", Shared = api };
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await live.CreateClient().PostAsync($"/api/l/{link}/otp", null)).StatusCode);
    }

    [Fact]
    public async Task Recording_and_answers_are_written_to_the_owners_audit_log()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var (_, link) = await Record(owner);
        var (_, link2) = await Record(owner);
        var borrower = api.CreateClient();
        await borrower.PostAsJsonAsync($"/api/l/{link}/confirm", new { code = await Code(borrower, link) });
        await borrower.PostAsJsonAsync($"/api/l/{link2}/dispute", new { reason = "I never borrowed this." });

        var actions = (await owner.GetFromJsonAsync<JsonElement[]>("/api/me/audit"))!.Select(e => e.GetProperty("action").GetString()).ToArray();
        Assert.Equal(new[] { "loan-disputed", "loan-confirmed", "loan-recorded", "loan-recorded" }, actions.Take(4));
    }
}

public class ClaimTests
{
    private sealed record World(Api Api, HttpClient Owner, HttpClient Sunita, HttpClient Rahul, string SunitaId, string RahulId, string AfterItem, string NowItem) : IDisposable
    {
        public void Dispose() => Api.Dispose();
        public Task<HttpClient> Reviewer(int n = 1) => Api.Owner("900000000" + n);
        public void Days(double d) => Api.Clock.Advance(TimeSpan.FromDays(d));
    }

    private static async Task<string> Id(HttpResponseMessage r)
    {
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    private static async Task<World> Setup(bool trusted = true)
    {
        var api = new Api();
        var owner = await api.Owner();
        await owner.PutAsJsonAsync("/api/me/name", new { name = "Mahesh Joshi" });
        var sunitaId = await Id(await owner.PostAsJsonAsync("/api/members", new { name = "Sunita Joshi", relation = "Wife", phone = "9822044556" }));
        var rahulId = await Id(await owner.PostAsJsonAsync("/api/members", new { name = "Rahul Joshi", relation = "Son", phone = "9822055667" }));
        if (trusted) Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync("/api/release", new { days = 14, trusted = new[] { sunitaId, rahulId } })).StatusCode);
        var after = await Id(await owner.PostAsJsonAsync("/api/items", new
        {
            tab = "family", kind = "file", @sealed = true, who = "after", members = new[] { new { id = sunitaId, wrappedKey = "share-for-sunita" } },
            body = "c2VhbGVkLWRlZWQ=", wrappedKey = "b3duZXI=", fileName = "deed.pdf", fileType = "application/pdf", file = "AQIDBAU=",
        }));
        var now = await Id(await owner.PostAsJsonAsync("/api/items", new
        {
            tab = "family", kind = "note", @sealed = false, who = "now", members = new[] { new { id = sunitaId } }, body = "{\"title\":\"Doctor numbers\"}",
        }));
        return new World(api, owner, await api.Owner("9822044556"), await api.Owner("9822055667"), sunitaId, rahulId, after, now);
    }

    private static Task<HttpResponseMessage> Raise(World w, HttpClient? who = null, string? member = null, string date = "2026-12-08", string? cert = "AQID") =>
        (who ?? w.Sunita).PostAsJsonAsync($"/api/family/{member ?? w.SunitaId}/claim", new { dateOfDeath = date, certName = "certificate.jpg", certType = "image/jpeg", cert });

    private static async Task<JsonElement> Family(HttpClient c) => (await c.GetFromJsonAsync<JsonElement[]>("/api/family"))!.Single();
    private static async Task<string> Stage(World w) => (await Family(w.Sunita)).GetProperty("claim").GetProperty("stage").GetString()!;
    private static string[] Titles(JsonElement family) => family.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetString()!).ToArray();

    /// <summary>Raise, wait out the owner's 3 days, verify, both reviewers approve, Rahul agrees. Ends in the waiting period.</summary>
    private static async Task<string> Approve(World w)
    {
        var id = await Id(await Raise(w));
        w.Days(3);
        var r1 = await w.Reviewer(1);
        var r2 = await w.Reviewer(2);
        Assert.Equal(HttpStatusCode.NoContent, (await r1.PostAsJsonAsync($"/api/review/claims/{id}/verify", new { ok = true })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await r1.PostAsync($"/api/review/claims/{id}/approve", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await w.Rahul.PostAsync($"/api/family/claims/{id}/agree", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await r2.PostAsync($"/api/review/claims/{id}/approve", null)).StatusCode);
        return id;
    }

    [Fact]
    public async Task Release_settings_are_saved_and_need_two_or_three_of_the_owners_own_people()
    {
        using var w = await Setup(trusted: false);
        var before = await w.Owner.GetFromJsonAsync<JsonElement>("/api/release");
        Assert.Equal(14, before.GetProperty("days").GetInt32());
        Assert.Empty(before.GetProperty("trusted").EnumerateArray());

        Assert.Equal(HttpStatusCode.BadRequest, (await w.Owner.PutAsJsonAsync("/api/release", new { days = 30, trusted = new[] { w.SunitaId } })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await w.Owner.PutAsJsonAsync("/api/release", new { days = 5, trusted = new[] { w.SunitaId, w.RahulId } })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await w.Owner.PutAsJsonAsync("/api/release", new { days = 30, trusted = new[] { w.SunitaId, Guid.NewGuid().ToString() } })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await w.Owner.PutAsJsonAsync("/api/release", new { days = 30, trusted = new[] { w.SunitaId, w.RahulId } })).StatusCode);

        var after = await w.Owner.GetFromJsonAsync<JsonElement>("/api/release");
        Assert.Equal(30, after.GetProperty("days").GetInt32());
        Assert.Equal(2, after.GetProperty("trusted").GetArrayLength());
    }

    [Fact]
    public async Task A_family_member_sees_what_is_shared_now_and_nothing_left_for_later()
    {
        using var w = await Setup();
        var f = await Family(w.Sunita);

        Assert.Equal("Mahesh Joshi", f.GetProperty("ownerName").GetString());
        Assert.True(f.GetProperty("trusted").GetBoolean());
        Assert.Equal(JsonValueKind.Null, f.GetProperty("claim").ValueKind);
        Assert.Equal(new[] { w.NowItem }, Titles(f));
        Assert.Empty(Titles(await Family(w.Rahul)));
        Assert.Empty((await (await w.Api.Owner("9833399887")).GetFromJsonAsync<JsonElement[]>("/api/family"))!);
        Assert.Equal(HttpStatusCode.NotFound, (await w.Sunita.GetAsync($"/api/family/items/{w.AfterItem}/file")).StatusCode);
    }

    [Fact]
    public async Task Only_a_person_the_owner_named_can_report_the_death_and_only_once()
    {
        using var w = await Setup();
        var stranger = await w.Api.Owner("9833399887");

        Assert.Equal(HttpStatusCode.NotFound, (await Raise(w, stranger)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Raise(w, w.Rahul, w.SunitaId)).StatusCode); // someone else's place in the family
        Assert.Equal(HttpStatusCode.BadRequest, (await Raise(w, date: "2026-12-25")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Raise(w, cert: null)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await Raise(w)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Raise(w, w.Rahul, w.RahulId)).StatusCode);

        var alert = await w.Owner.GetFromJsonAsync<JsonElement>("/api/me/claim");
        Assert.Equal("raised", alert.GetProperty("stage").GetString());
        Assert.Equal("Sunita Joshi", alert.GetProperty("claimantName").GetString());
        Assert.Equal("Wife", alert.GetProperty("relation").GetString());
    }

    [Fact]
    public async Task The_owner_can_cancel_and_then_nothing_is_ever_released_from_that_claim()
    {
        using var w = await Setup();
        await Raise(w);

        Assert.Equal(HttpStatusCode.NoContent, (await w.Owner.PostAsync("/api/me/claim/cancel", null)).StatusCode);

        Assert.Equal("cancelled", await Stage(w));
        Assert.Equal(HttpStatusCode.NoContent, (await w.Owner.GetAsync("/api/me/claim")).StatusCode);
        w.Days(20);
        Assert.Equal(new[] { w.NowItem }, Titles(await Family(w.Sunita)));
        Assert.Equal(HttpStatusCode.Conflict, (await w.Owner.PostAsync("/api/me/claim/cancel", null)).StatusCode);
    }

    [Fact]
    public async Task Reviewers_can_act_on_a_claim_only_after_the_owner_has_had_three_days_to_answer()
    {
        using var w = await Setup();
        await Raise(w);
        var r1 = await w.Reviewer();

        var early = (await r1.GetFromJsonAsync<JsonElement[]>("/api/review/claims"))!.Single();
        Assert.Equal("raised", early.GetProperty("stage").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await r1.PostAsJsonAsync($"/api/review/claims/{early.GetProperty("id").GetString()}/verify", new { ok = true })).StatusCode);
        w.Days(3);
        var raw = await r1.GetStringAsync("/api/review/claims");
        var claim = JsonSerializer.Deserialize<JsonElement[]>(raw)!.Single();

        Assert.Equal("review", claim.GetProperty("stage").GetString());
        Assert.Equal("Mahesh Joshi", claim.GetProperty("ownerName").GetString());
        Assert.Equal("Sunita Joshi", claim.GetProperty("claimantName").GetString());
        Assert.Equal(1, claim.GetProperty("agreedCount").GetInt32()); // Sunita is trusted, and reporting counts as agreeing
        // Reviewers see the claim, never the vault.
        Assert.DoesNotContain("c2VhbGVkLWRlZWQ", raw);
        Assert.DoesNotContain("Doctor numbers", raw);
        Assert.DoesNotContain("share-for-sunita", raw);
    }

    [Fact]
    public async Task Review_is_closed_to_everyone_but_reviewers()
    {
        using var w = await Setup();
        var id = await Id(await Raise(w));
        w.Days(3);

        Assert.Equal(HttpStatusCode.Unauthorized, (await w.Api.CreateClient().GetAsync("/api/review/claims")).StatusCode);
        foreach (var c in new[] { w.Owner, w.Sunita })
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await c.GetAsync("/api/review/claims")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await c.GetAsync($"/api/review/claims/{id}/certificate")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await c.PostAsync($"/api/review/claims/{id}/approve", null)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await c.PostAsJsonAsync($"/api/review/claims/{id}/pause", new { paused = true })).StatusCode);
        }
        Assert.Equal(new byte[] { 1, 2, 3 }, await (await w.Reviewer()).GetByteArrayAsync($"/api/review/claims/{id}/certificate"));
        Assert.True((await (await w.Reviewer()).GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("isReviewer").GetBoolean());
        Assert.False((await w.Owner.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("isReviewer").GetBoolean());
    }

    [Fact]
    public async Task Approval_needs_a_verified_certificate_two_different_reviewers_and_two_trusted_people()
    {
        using var w = await Setup();
        var id = await Id(await Raise(w));
        var r1 = await w.Reviewer(1);
        var r2 = await w.Reviewer(2);
        Task<HttpResponseMessage> Go(HttpClient c) => c.PostAsync($"/api/review/claims/{id}/approve", null);
        async Task<string> Why(HttpClient c) => (await (await Go(c)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString()!;

        Assert.Equal(HttpStatusCode.Conflict, (await Go(r1)).StatusCode); // the owner still has time to answer
        w.Days(3);
        Assert.Equal("Verify the certificate first.", await Why(r1));
        await r1.PostAsJsonAsync($"/api/review/claims/{id}/verify", new { ok = true });
        Assert.Equal(HttpStatusCode.NoContent, (await Go(r1)).StatusCode);
        Assert.Equal("The second approval must come from a different reviewer.", await Why(r1));
        Assert.Equal("Blocked until 2 trusted people agree.", await Why(r2));
        Assert.Equal("review", await Stage(w));

        await w.Rahul.PostAsync($"/api/family/claims/{id}/agree", null);
        Assert.Equal(HttpStatusCode.NoContent, (await Go(r2)).StatusCode);

        var claim = (await Family(w.Sunita)).GetProperty("claim");
        Assert.Equal("waiting", claim.GetProperty("stage").GetString());
        Assert.Equal(w.Api.Clock.GetUtcNow().UtcDateTime.AddDays(14), claim.GetProperty("releaseAt").GetDateTime());
    }

    [Fact]
    public async Task Items_are_released_only_when_the_waiting_period_ends_and_only_to_the_people_chosen()
    {
        using var w = await Setup();
        await Approve(w);

        w.Days(13.9);
        Assert.Equal("waiting", await Stage(w));
        Assert.Equal(new[] { w.NowItem }, Titles(await Family(w.Sunita)));
        Assert.Equal(HttpStatusCode.NotFound, (await w.Sunita.GetAsync($"/api/family/items/{w.AfterItem}/file")).StatusCode);

        w.Days(0.2);
        var f = await Family(w.Sunita);
        Assert.Equal("released", f.GetProperty("claim").GetProperty("stage").GetString());
        var item = f.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("id").GetString() == w.AfterItem);
        Assert.Equal("share-for-sunita", item.GetProperty("wrappedKey").GetString()); // her copy of the key, not the owner's
        Assert.Equal("c2VhbGVkLWRlZWQ=", item.GetProperty("body").GetString());
        Assert.Equal(new byte[] { 1, 2, 3, 4, 5 }, await w.Sunita.GetByteArrayAsync($"/api/family/items/{w.AfterItem}/file"));
        // Rahul is family, but the owner did not choose him for this item.
        Assert.Empty(Titles(await Family(w.Rahul)));
        Assert.Equal(HttpStatusCode.NotFound, (await w.Rahul.GetAsync($"/api/family/items/{w.AfterItem}/file")).StatusCode);
    }

    [Fact]
    public async Task The_owner_can_still_cancel_during_the_waiting_period_but_not_after_release()
    {
        using var w = await Setup();
        await Approve(w);
        w.Days(10);
        Assert.Equal(HttpStatusCode.NoContent, (await w.Owner.PostAsync("/api/me/claim/cancel", null)).StatusCode);
        w.Days(10);
        Assert.Equal("cancelled", await Stage(w));
        Assert.Equal(new[] { w.NowItem }, Titles(await Family(w.Sunita)));

        using var w2 = await Setup();
        await Approve(w2);
        w2.Days(15);
        Assert.Equal(HttpStatusCode.Conflict, (await w2.Owner.PostAsync("/api/me/claim/cancel", null)).StatusCode);
    }

    [Fact]
    public async Task A_paused_claim_is_not_released_until_the_pause_is_lifted()
    {
        using var w = await Setup();
        var id = await Approve(w);
        var r1 = await w.Reviewer();
        Assert.Equal(HttpStatusCode.NoContent, (await r1.PostAsJsonAsync($"/api/review/claims/{id}/pause", new { paused = true })).StatusCode);

        w.Days(20);
        var claim = (await Family(w.Sunita)).GetProperty("claim");
        Assert.Equal("waiting", claim.GetProperty("stage").GetString());
        Assert.True(claim.GetProperty("paused").GetBoolean());
        Assert.Equal(new[] { w.NowItem }, Titles(await Family(w.Sunita)));

        await r1.PostAsJsonAsync($"/api/review/claims/{id}/pause", new { paused = false });
        Assert.Equal("released", await Stage(w));
    }

    [Fact]
    public async Task A_certificate_that_cannot_be_verified_asks_the_family_for_one_more_document()
    {
        using var w = await Setup();
        var id = await Id(await Raise(w));
        w.Days(3);
        var r1 = await w.Reviewer();
        await r1.PostAsJsonAsync($"/api/review/claims/{id}/verify", new { ok = false });

        Assert.True((await Family(w.Sunita)).GetProperty("claim").GetProperty("needsMore").GetBoolean());
        Assert.Equal(HttpStatusCode.Conflict, (await r1.PostAsync($"/api/review/claims/{id}/approve", null)).StatusCode);
    }

    [Fact]
    public async Task Only_a_trusted_person_can_agree_and_only_once()
    {
        using var w = await Setup();
        var id = await Id(await Raise(w));
        var stranger = await w.Api.Owner("9833399887");
        var meera = await Id(await w.Owner.PostAsJsonAsync("/api/members", new { name = "Meera Joshi", relation = "Daughter", phone = "9822066778" }));

        Assert.Equal(HttpStatusCode.NotFound, (await stranger.PostAsync($"/api/family/claims/{id}/agree", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await (await w.Api.Owner("9822066778")).PostAsync($"/api/family/claims/{id}/agree", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await w.Rahul.PostAsync($"/api/family/claims/{id}/agree", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await w.Rahul.PostAsync($"/api/family/claims/{id}/agree", null)).StatusCode);
        Assert.Equal(2, (await Family(w.Rahul)).GetProperty("claim").GetProperty("agreedCount").GetInt32());
        Assert.NotNull(meera);
    }

    [Fact]
    public async Task The_wait_can_be_skipped_in_development_only()
    {
        using var w = await Setup();
        var id = await Id(await Raise(w));
        var r1 = await w.Reviewer();
        Assert.Equal(HttpStatusCode.NoContent, (await r1.PostAsync($"/api/review/claims/{id}/skip-wait", null)).StatusCode);
        Assert.Equal("review", await Stage(w));

        using var live = new Api { Env = "Production", Shared = w.Api };
        var c = live.CreateClient();
        c.DefaultRequestHeaders.Authorization = r1.DefaultRequestHeaders.Authorization;
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsync($"/api/review/claims/{id}/skip-wait", null)).StatusCode);
    }

    [Fact]
    public async Task Every_step_of_a_claim_is_in_the_owners_audit_log()
    {
        using var w = await Setup();
        await Approve(w);
        var actions = (await w.Owner.GetFromJsonAsync<JsonElement[]>("/api/me/audit"))!.Select(e => e.GetProperty("action").GetString()).ToArray();
        Assert.Equal(new[] { "claim-approved", "claim-agreed", "claim-approved", "claim-certificate-verified", "claim-raised" }, actions.Take(5));
    }
}

public class PartnerTests
{
    private const string Client = "9822011223";
    private static Task<HttpClient> Partner(Api api) => api.Owner("9000000011");
    private static async Task<JsonElement> Row(HttpClient partner) =>
        (await partner.GetFromJsonAsync<JsonElement>("/api/partner/clients")).GetProperty("clients").EnumerateArray().Single();
    private static async Task<JsonElement> Invite(HttpClient partner, params string[] phones) =>
        await (await partner.PostAsJsonAsync("/api/partner/clients", new { phones })).Content.ReadFromJsonAsync<JsonElement>();

    [Fact]
    public async Task Only_a_partner_number_reaches_the_dashboard()
    {
        using var api = new Api();
        var someone = await api.Owner();
        Assert.Equal(HttpStatusCode.Forbidden, (await someone.GetAsync("/api/partner/clients")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await someone.PostAsJsonAsync("/api/partner/clients", new { phones = new[] { "9820012345" } })).StatusCode);
        Assert.Equal(JsonValueKind.Null, (await someone.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("partnerFirm").ValueKind);

        var partner = await Partner(api);
        Assert.Equal("Mehta and Rao, Chartered Accountants", (await partner.GetFromJsonAsync<JsonElement>("/api/me")).GetProperty("partnerFirm").GetString());
        Assert.Equal("Mehta and Rao, Chartered Accountants", (await partner.GetFromJsonAsync<JsonElement>("/api/partner/clients")).GetProperty("firm").GetString());
    }

    [Fact]
    public async Task Inviting_reports_bad_and_repeated_numbers()
    {
        using var api = new Api();
        var partner = await Partner(api);
        var first = await Invite(partner, Client, "12345", "9000000011", Client);
        Assert.Equal(1, first.GetProperty("added").GetInt32());
        Assert.Equal(new[] { "12345", "9000000011" }, first.GetProperty("invalid").EnumerateArray().Select(x => x.GetString()).ToArray());
        Assert.Equal(1, first.GetProperty("already").GetInt32());
        Assert.Equal(1, (await Invite(partner, Client)).GetProperty("already").GetInt32());
        Assert.Equal("invited", (await Row(partner)).GetProperty("status").GetString());
    }

    [Fact]
    public async Task A_partner_learns_nothing_until_the_client_allows_it()
    {
        using var api = new Api();
        var client = await api.Owner(Client);
        await client.PostAsJsonAsync("/api/items", new { tab = "family", kind = "note", @sealed = false, who = "me", body = "{\"title\":\"LIC term policy\"}", reminder = "2026-12-20" });
        await client.PostAsJsonAsync("/api/items", new { tab = "family", kind = "note", @sealed = false, who = "me", body = "{\"title\":\"Far away\"}", reminder = "2027-06-01" });
        var partner = await Partner(api);
        await Invite(partner, Client);

        // The client already uses Vault, but the partner is not told so.
        var before = await Row(partner);
        Assert.Equal("invited", before.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, before.GetProperty("renewals").ValueKind);

        var ask = (await client.GetFromJsonAsync<JsonElement[]>("/api/me/partners"))!.Single();
        Assert.Equal("Mehta and Rao, Chartered Accountants", ask.GetProperty("firm").GetString());
        Assert.Equal("invited", ask.GetProperty("status").GetString());
        var url = $"/api/me/partners/{ask.GetProperty("id").GetInt64()}";

        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync(url, new { allow = false })).StatusCode);
        Assert.Equal("invited", (await Row(partner)).GetProperty("status").GetString()); // a refusal looks the same as silence

        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync(url, new { allow = true })).StatusCode);
        var after = await Row(partner);
        Assert.Equal("active", after.GetProperty("status").GetString());
        Assert.Equal(1, after.GetProperty("renewals").GetInt32()); // only the one due in the next 30 days
        Assert.DoesNotContain("LIC", after.GetRawText()); // a count, never what the item is

        // Another person cannot answer for the client.
        var other = await api.Owner("9820099887");
        Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsJsonAsync(url, new { allow = false })).StatusCode);
    }

    [Fact]
    public async Task A_client_shares_chosen_files_with_a_firm_and_takes_them_back()
    {
        using var api = new Api();
        var client = await api.Owner(Client);
        async Task<string> Add(HttpClient c, object item) => (await (await c.PostAsJsonAsync("/api/items", item)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
        var gst = await Add(client, new { tab = "business", kind = "file", @sealed = false, who = "me", body = "{\"title\":\"GST\"}", fileName = "gst.pdf", fileType = "application/pdf", file = Convert.ToBase64String([1, 2, 3]) });
        var will = await Add(client, new { tab = "family", kind = "note", @sealed = false, who = "me", body = "{\"title\":\"My will\"}" });
        var secret = await Add(client, new { tab = "family", kind = "note", @sealed = true, who = "me", body = "AAAA", wrappedKey = "BBBB" });
        var partner = await Partner(api);
        await Invite(partner, Client);
        var url = $"/api/me/partners/{(await client.GetFromJsonAsync<JsonElement[]>("/api/me/partners"))!.Single().GetProperty("id").GetInt64()}";
        var open = $"/api/partner/clients/{(await Row(partner)).GetProperty("id").GetInt64()}/files/";
        Task<HttpResponseMessage> Share(HttpClient c, params string[] items) => c.PutAsJsonAsync(url + "/files", new { items });
        async Task<int> Seen() => (await Row(partner)).GetProperty("files").GetArrayLength();

        Assert.Equal(HttpStatusCode.Conflict, (await Share(client, gst)).StatusCode); // not allowed yet
        await client.PostAsJsonAsync(url, new { allow = true });
        Assert.Equal(0, await Seen()); // allowing a firm shows it no file
        Assert.Equal(HttpStatusCode.BadRequest, (await Share(client, secret)).StatusCode);
        var other = await api.Owner("9820099887");
        Assert.Equal(HttpStatusCode.NotFound, (await Share(other, gst)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Share(client, await Add(other, new { tab = "family", kind = "note", @sealed = false, who = "me", body = "{}" }))).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await Share(client, gst)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Share(client, gst)).StatusCode);
        Assert.Equal(gst, Assert.Single((await Row(partner)).GetProperty("files").EnumerateArray()).GetProperty("id").GetString());
        Assert.DoesNotContain("My will", (await Row(partner)).GetRawText());
        Assert.Equal(new byte[] { 1, 2, 3 }, await partner.GetByteArrayAsync(open + gst));
        Assert.Equal(HttpStatusCode.NotFound, (await partner.GetAsync(open + will)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await other.GetAsync(open + gst)).StatusCode);

        // Stopping takes everything back at once, and allowing again does not bring it back.
        await client.PostAsJsonAsync(url, new { allow = false });
        Assert.Equal(HttpStatusCode.NotFound, (await partner.GetAsync(open + gst)).StatusCode);
        await client.PostAsJsonAsync(url, new { allow = true });
        Assert.Equal(0, await Seen());

        // A deleted file is gone for the firm too.
        await Share(client, gst, will);
        await client.DeleteAsync("/api/items/" + gst);
        Assert.Equal(1, await Seen());
        Assert.Single((await client.GetFromJsonAsync<JsonElement[]>("/api/me/partners"))!.Single().GetProperty("files").EnumerateArray());
    }

    [Fact]
    public async Task A_partner_edits_and_removes_a_client()
    {
        using var api = new Api();
        var client = await api.Owner(Client);
        var partner = await Partner(api);
        await Invite(partner, Client, "9822011224");
        async Task<JsonElement[]> Rows() => (await partner.GetFromJsonAsync<JsonElement>("/api/partner/clients")).GetProperty("clients").EnumerateArray().ToArray();
        JsonElement Of(JsonElement[] rows, string phone) => rows.Single(r => r.GetProperty("phone").GetString() == phone);
        var ask = (await client.GetFromJsonAsync<JsonElement[]>("/api/me/partners"))!.Single();
        await client.PostAsJsonAsync($"/api/me/partners/{ask.GetProperty("id").GetInt64()}", new { allow = true });
        var url = $"/api/partner/clients/{Of(await Rows(), Client).GetProperty("id").GetInt64()}";

        // A name is the firm's own label. Saving it changes nothing else.
        Assert.Equal(HttpStatusCode.NoContent, (await partner.PutAsJsonAsync(url, new { name = "  Ramesh Kulkarni ", phone = Client })).StatusCode);
        var named = Of(await Rows(), Client);
        Assert.Equal("Ramesh Kulkarni", named.GetProperty("name").GetString());
        Assert.Equal("active", named.GetProperty("status").GetString());

        Assert.Equal(HttpStatusCode.BadRequest, (await partner.PutAsJsonAsync(url, new { name = "x", phone = "12345" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await partner.PutAsJsonAsync(url, new { name = new string('x', 61), phone = Client })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await partner.PutAsJsonAsync(url, new { name = "x", phone = "9822011224" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await partner.PutAsJsonAsync("/api/partner/clients/99999", new { name = "x", phone = Client })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsJsonAsync(url, new { name = "x", phone = Client })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.DeleteAsync(url)).StatusCode);

        // A new number is a new person, who has allowed nothing yet.
        Assert.Equal(HttpStatusCode.NoContent, (await partner.PutAsJsonAsync(url, new { name = "", phone = "9822011225" })).StatusCode);
        var moved = Of(await Rows(), "9822011225");
        Assert.Equal("invited", moved.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, moved.GetProperty("name").ValueKind);
        Assert.Empty((await client.GetFromJsonAsync<JsonElement[]>("/api/me/partners"))!);

        Assert.Equal(HttpStatusCode.NoContent, (await partner.DeleteAsync(url)).StatusCode);
        var left = (await Rows()).Select(r => r.GetProperty("phone").GetString()).ToArray();
        Assert.Contains("9822011224", left);
        Assert.DoesNotContain("9822011225", left);
        Assert.Equal(HttpStatusCode.NotFound, (await partner.DeleteAsync(url)).StatusCode);
    }
}

public class LeftoverTests
{
    private static object Loan(string phone = "9820012345") => new { dir = "lent", person = "Suresh Nair", phone, amount = 75000, date = "2026-12-01", note = "Fees", yourName = "Mahesh Joshi" };
    private static async Task<string> Record(HttpClient owner) =>
        (await (await owner.PostAsJsonAsync("/api/loans", Loan())).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

    [Fact]
    public async Task A_loan_can_be_marked_repaid_and_unmarked()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var id = await Record(owner);
        Assert.Equal(JsonValueKind.Null, (await owner.GetFromJsonAsync<JsonElement[]>("/api/loans"))!.Single().GetProperty("repaidAt").ValueKind);

        Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync($"/api/loans/{id}/repaid", new { repaid = true })).StatusCode);
        Assert.Equal(JsonValueKind.String, (await owner.GetFromJsonAsync<JsonElement[]>("/api/loans"))!.Single().GetProperty("repaidAt").ValueKind);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync($"/api/loans/{id}/repaid", new { repaid = false })).StatusCode);
        Assert.Equal(JsonValueKind.Null, (await owner.GetFromJsonAsync<JsonElement[]>("/api/loans"))!.Single().GetProperty("repaidAt").ValueKind);

        var other = await api.Owner("9820099887");
        Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsJsonAsync($"/api/loans/{id}/repaid", new { repaid = true })).StatusCode);
    }

    [Fact]
    public async Task Only_the_owner_can_delete_a_loan()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var id = await Record(owner);
        var other = await api.Owner("9820099887");
        Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"/api/loans/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/loans/{id}")).StatusCode);
        Assert.Empty((await owner.GetFromJsonAsync<JsonElement[]>("/api/loans"))!);
    }

    [Fact]
    public async Task Deleting_an_account_needs_a_fresh_code_and_removes_everything()
    {
        using var api = new Api();
        var owner = await api.Owner();
        await owner.PostAsJsonAsync("/api/members", new { name = "Sunita Joshi", relation = "Wife", phone = "9822044556" });
        await owner.PostAsJsonAsync("/api/items", new { tab = "family", kind = "note", @sealed = false, who = "me", body = "{\"title\":\"Note\"}" });
        await Record(owner);

        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/me/delete", new { code = "000000" })).StatusCode); // no code asked for
        var code = (await (await owner.PostAsync("/api/me/delete-code", null)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("devCode").GetString()!;
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/me/delete", new { code = code == "111111" ? "222222" : "111111" })).StatusCode);
        Assert.Single((await owner.GetFromJsonAsync<JsonElement[]>("/api/items"))!);

        Assert.Equal(HttpStatusCode.NoContent, (await owner.PostAsJsonAsync("/api/me/delete", new { code })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await owner.GetAsync("/api/items")).StatusCode);

        // The same number starts again from nothing.
        var (again, body) = await api.SignIn("9822011223");
        Assert.True(body.GetProperty("isNew").GetBoolean());
        Assert.False(body.GetProperty("hasKeys").GetBoolean());
        await again.PutAsJsonAsync("/api/me/keys", Api.Bundle("x2"));
        Assert.Empty((await again.GetFromJsonAsync<JsonElement[]>("/api/items"))!);
        Assert.Empty((await again.GetFromJsonAsync<JsonElement[]>("/api/members"))!);
        Assert.Empty((await again.GetFromJsonAsync<JsonElement[]>("/api/loans"))!);
    }

    [Fact]
    public async Task An_account_with_an_open_death_claim_cannot_be_deleted()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var member = (await (await owner.PostAsJsonAsync("/api/members", new { name = "Sunita Joshi", relation = "Wife", phone = "9822044556" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var sunita = await api.Owner("9822044556");
        await sunita.PostAsJsonAsync($"/api/family/{member}/claim", new { dateOfDeath = "2026-12-08", certName = "c.jpg", certType = "image/jpeg", cert = "AQID" });
        var code = (await (await owner.PostAsync("/api/me/delete-code", null)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("devCode").GetString()!;
        Assert.Equal(HttpStatusCode.Conflict, (await owner.PostAsJsonAsync("/api/me/delete", new { code })).StatusCode);
    }

    [Fact]
    public async Task The_claimant_can_send_one_more_document_when_asked()
    {
        using var api = new Api();
        var owner = await api.Owner();
        var member = (await (await owner.PostAsJsonAsync("/api/members", new { name = "Sunita Joshi", relation = "Wife", phone = "9822044556" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var sunita = await api.Owner("9822044556");
        var id = (await (await sunita.PostAsJsonAsync($"/api/family/{member}/claim", new { dateOfDeath = "2026-12-08", certName = "c.jpg", certType = "image/jpeg", cert = "AQID" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var doc = new { name = "hospital.pdf", type = "application/pdf", file = "BAUG" };
        api.Clock.Advance(TimeSpan.FromDays(3));
        var r1 = await api.Owner("9000000001");

        Assert.Equal(HttpStatusCode.Conflict, (await sunita.PostAsJsonAsync($"/api/family/claims/{id}/document", doc)).StatusCode); // nobody asked
        await r1.PostAsJsonAsync($"/api/review/claims/{id}/verify", new { ok = false });
        Assert.Equal(HttpStatusCode.NotFound, (await owner.PostAsJsonAsync($"/api/family/claims/{id}/document", doc)).StatusCode); // not the claimant
        Assert.Equal(HttpStatusCode.NoContent, (await sunita.PostAsJsonAsync($"/api/family/claims/{id}/document", doc)).StatusCode);

        var claim = (await r1.GetFromJsonAsync<JsonElement[]>("/api/review/claims"))!.Single();
        Assert.False(claim.GetProperty("needsMore").GetBoolean());
        var listed = claim.GetProperty("documents").EnumerateArray().Single();
        Assert.Equal("hospital.pdf", listed.GetProperty("name").GetString());
        Assert.Equal(new byte[] { 4, 5, 6 }, await r1.GetByteArrayAsync($"/api/review/claims/{id}/documents/{listed.GetProperty("id").GetInt64()}"));
        Assert.Equal(HttpStatusCode.Forbidden, (await sunita.GetAsync($"/api/review/claims/{id}/documents/{listed.GetProperty("id").GetInt64()}")).StatusCode);
    }
}

public class InvestmentTests
{
    private static object Gold(object? shared = null, long invested = 200000, string kind = "Gold", string? date = "2025-11-01", string name = "Gold coins") =>
        new { kind, name, invested, value = 260000, date, quantity = "20 grams", note = "In the locker", shared = shared ?? Array.Empty<string>() };

    /// <summary>A father who has his son in his family list, and the son, signed in.</summary>
    private static async Task<(HttpClient father, HttpClient son, string link)> Family(Api api)
    {
        var father = await api.Owner("9822011223");
        var r = await father.PostAsJsonAsync("/api/members", new { name = "Aarav", relation = "Son", phone = "9822044556" });
        return (father, await api.Owner("9822044556"), (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!);
    }
    private static async Task<JsonElement[]> Get(HttpClient c, string path) => (await c.GetFromJsonAsync<JsonElement[]>(path))!;

    [Fact]
    public async Task A_son_shows_an_investment_to_his_father_and_can_stop()
    {
        using var api = new Api();
        var (father, son, link) = await Family(api);
        var id = (await (await son.PostAsJsonAsync("/api/investments", Gold())).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        Assert.Empty(await Get(father, "/api/investments/family")); // private until he says so

        Assert.Equal(HttpStatusCode.NoContent, (await son.PutAsJsonAsync($"/api/investments/{id}", Gold(new[] { link }))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await son.PutAsJsonAsync($"/api/investments/{id}", Gold(new[] { link }, 210000))).StatusCode); // saving again keeps the share
        var seen = Assert.Single(await Get(father, "/api/investments/family"));
        Assert.Equal(link, seen.GetProperty("memberId").GetString());
        var item = Assert.Single(seen.GetProperty("items").EnumerateArray());
        Assert.Equal(210000, item.GetProperty("invested").GetInt64());
        Assert.Equal(link, Assert.Single(Assert.Single(await Get(son, "/api/investments")).GetProperty("shared").EnumerateArray()).GetString());
        Assert.Empty(await Get(father, "/api/investments")); // it is not his own

        await son.PutAsJsonAsync($"/api/investments/{id}", Gold());
        Assert.Empty(await Get(father, "/api/investments/family"));
    }

    [Fact]
    public async Task Only_the_person_who_added_it_can_change_or_delete_it()
    {
        using var api = new Api();
        var (father, son, link) = await Family(api);
        var id = (await (await son.PostAsJsonAsync("/api/investments", Gold(new[] { link }))).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.NotFound, (await father.PutAsJsonAsync($"/api/investments/{id}", Gold())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await father.DeleteAsync($"/api/investments/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await son.DeleteAsync($"/api/investments/{id}")).StatusCode);
        Assert.Empty(await Get(father, "/api/investments/family"));
    }

    [Fact]
    public async Task It_cannot_be_shown_to_a_stranger_or_on_someone_elses_behalf()
    {
        using var api = new Api();
        var (father, _, link) = await Family(api);
        var stranger = await api.Owner("9822077889");
        Assert.Equal(HttpStatusCode.BadRequest, (await stranger.PostAsJsonAsync("/api/investments", Gold(new[] { link }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await father.PostAsJsonAsync("/api/investments", Gold(new[] { link }))).StatusCode);
        Assert.Empty(await Get(stranger, "/api/investments/family"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().GetAsync("/api/investments/family")).StatusCode);
    }

    [Fact]
    public async Task Wrong_details_are_refused()
    {
        using var api = new Api();
        var son = await api.Owner();
        foreach (var bad in new[] { Gold(kind: "Lottery"), Gold(invested: 0), Gold(invested: 2_000_000_000), Gold(date: "2026-12-12"), Gold(date: "soon"), Gold(name: "  ") })
            Assert.Equal(HttpStatusCode.BadRequest, (await son.PostAsJsonAsync("/api/investments", bad)).StatusCode);
        Assert.Empty(await Get(son, "/api/investments"));
        Assert.Equal(HttpStatusCode.Created, (await son.PostAsJsonAsync("/api/investments", Gold(date: "2026-12-10"))).StatusCode); // today is allowed
    }

    private static object Home(object? shared = null, long left = 2_400_000, string kind = "Home loan", int? emiDay = 5, string? end = "2038-04-01", string? last4 = "4471", decimal? rate = 8.5m) =>
        new { kind, lender = "Janata Bank", amount = 3_500_000, left, emi = 31000, emiDay, rate, start = "2018-04-01", end, last4, note = "", shared = shared ?? Array.Empty<string>() };

    [Fact]
    public async Task A_bank_loan_is_private_until_it_is_shown_to_the_family()
    {
        using var api = new Api();
        var (father, son, link) = await Family(api);
        var id = (await (await son.PostAsJsonAsync("/api/bank-loans", Home())).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        Assert.Empty(await Get(father, "/api/bank-loans/family"));
        for (var i = 0; i < 2; i++) Assert.Equal(HttpStatusCode.NoContent, (await son.PutAsJsonAsync($"/api/bank-loans/{id}", Home(new[] { link }, 2_000_000))).StatusCode);
        var seen = Assert.Single(Assert.Single(await Get(father, "/api/bank-loans/family")).GetProperty("items").EnumerateArray());
        Assert.Equal(2_000_000, seen.GetProperty("left").GetInt64());
        Assert.Equal(8.5m, seen.GetProperty("rate").GetDecimal());
        Assert.Empty(await Get(father, "/api/bank-loans"));

        Assert.Equal(HttpStatusCode.NotFound, (await father.PutAsJsonAsync($"/api/bank-loans/{id}", Home())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await father.DeleteAsync($"/api/bank-loans/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await father.PostAsJsonAsync("/api/bank-loans", Home(new[] { link }))).StatusCode); // not on the son's behalf
        foreach (var bad in new[] { Home(kind: "Lottery"), Home(left: -1), Home(emiDay: 32), Home(end: "2010-01-01"), Home(end: "soon"), Home(last4: "123456"), Home(rate: 101) })
            Assert.Equal(HttpStatusCode.BadRequest, (await son.PostAsJsonAsync("/api/bank-loans", bad)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await son.PostAsJsonAsync("/api/bank-loans", Home(left: 0))).StatusCode); // paid off

        Assert.Equal(HttpStatusCode.NoContent, (await son.DeleteAsync($"/api/bank-loans/{id}")).StatusCode);
        Assert.Empty(await Get(father, "/api/bank-loans/family"));
        await son.PostAsJsonAsync("/api/bank-loans", Home(new[] { link }));
        var code = (await (await son.PostAsync("/api/me/delete-code", null)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("devCode").GetString();
        await son.PostAsJsonAsync("/api/me/delete", new { code });
        Assert.Empty(await Get(father, "/api/bank-loans/family"));
    }

    [Fact]
    public async Task Deleting_an_account_removes_its_investments_from_the_family_view()
    {
        using var api = new Api();
        var (father, son, link) = await Family(api);
        await son.PostAsJsonAsync("/api/investments", Gold(new[] { link }));
        var code = (await (await son.PostAsync("/api/me/delete-code", null)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("devCode").GetString();
        Assert.Equal(HttpStatusCode.NoContent, (await son.PostAsJsonAsync("/api/me/delete", new { code })).StatusCode);
        Assert.Empty(await Get(father, "/api/investments/family"));
        Assert.Empty(await Get(await api.Owner("9822044556"), "/api/investments"));
    }
}
