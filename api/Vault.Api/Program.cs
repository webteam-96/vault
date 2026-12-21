using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Vault.Api;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddProblemDetails();
builder.Services.TryAddSingleton(TimeProvider.System);
// ponytail: SQLite file, because this machine has no PostgreSQL. Swap UseSqlite for UseNpgsql and add migrations before any real data exists.
builder.Services.AddDbContext<VaultDb>(o => o.UseSqlite(builder.Configuration.GetConnectionString("Vault") ?? "Data Source=vault.db"));
builder.Services.AddAuthentication(SessionAuth.SchemeName).AddScheme<AuthenticationSchemeOptions, SessionAuth>(SessionAuth.SchemeName, null);
builder.Services.AddAuthorization();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<VaultDb>();
    db.EnsureSchema();
    if (app.Environment.IsDevelopment() && app.Configuration["SampleData"] != "off") Seed.Run(db, app.Configuration);
}

app.UseExceptionHandler();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapGet("/", () => "Vault API is running. This address has no pages. Open the apps at http://localhost:5179/ (mobile app) and http://localhost:5179/web.html (web application).");
app.Run();

public partial class Program;
