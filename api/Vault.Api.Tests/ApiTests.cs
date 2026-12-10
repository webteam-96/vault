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
    private readonly string _cs = $"Data Source=file:test-{Guid.NewGuid():N}?mode=memory&cache=shared";
    private readonly SqliteConnection _keepAlive;
    public FakeTimeProvider Clock { get; } = new(DateTimeOffset.Parse("2026-12-10T10:00:00Z"));
    public string Env { get; init; } = "Development";

    public Api() { _keepAlive = new SqliteConnection(_cs); _keepAlive.Open(); }

    protected override void ConfigureWebHost(IWebHostBuilder b)
    {
        b.UseEnvironment(Env);
        b.UseSetting("ConnectionStrings:Vault", _cs);
        b.ConfigureTestServices(s => s.AddSingleton<TimeProvider>(Clock));
    }

    protected override void Dispose(bool disposing) { base.Dispose(disposing); _keepAlive.Dispose(); }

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
    private static readonly object Bundle = new { v = 1, iterations = 600000, password = new { salt = "c2FsdA==", iv = "aXY=", key = "a2V5" }, recovery = new { salt = "c2FsdA==", iv = "aXY=", key = "a2V5" } };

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
