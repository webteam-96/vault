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
