using System.Globalization;
using System.Threading.RateLimiting;
using Gise.Web.Data;
using Microsoft.AspNetCore.RateLimiting;
using Gise.Web.Infrastructure;
using Gise.Web.Services;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
AssistantService.LoadLocalKey(builder);
if (builder.Environment.IsProduction())
    builder.WebHost.ConfigureKestrel(k => k.ConfigureHttpsDefaults(h => h.SslProtocols = System.Security.Authentication.SslProtocols.Tls13));
QuestPDF.Settings.License = QuestPDF.Infrastructure.LicenseType.Community;

// Hosting platforms such as Render tell the app which port to listen on.
if (Environment.GetEnvironmentVariable("PORT") is { Length: > 0 } port)
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

// ---- Data -------------------------------------------------------------------
var connectionString = builder.Configuration.GetConnectionString("Gise") ?? "Data Source=gise.db";
var pg = builder.Configuration.GetConnectionString("Postgres");
var dataDir = Path.GetDirectoryName(Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(connectionString).DataSource))!;
Directory.CreateDirectory(dataDir);
if (!string.IsNullOrWhiteSpace(pg))
    builder.Services.AddDbContext<GiseDbContext>(o => o.UseNpgsql(pg));
else builder.Services.AddDbContext<GiseDbContext>(o => o.UseSqlite(connectionString).AddInterceptors(new SqliteBusyTimeout()));
if (builder.Environment.IsProduction() && (builder.Configuration["Gise:TicketSecret"]?.Length ?? 0) < 32)
    throw new InvalidOperationException("Set Gise__TicketSecret to a random value of at least 32 characters.");

// Keep cookie/anti-forgery keys next to the database so sign-ins survive a restart.
builder.Services.AddDataProtection()
    .SetApplicationName("Gise.Web")
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(dataDir, "keys")));

// Behind a hosting proxy the original scheme (https) arrives in X-Forwarded-Proto.
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    // Render supplies its own forwarding headers at the platform boundary.
    if (Environment.GetEnvironmentVariable("RENDER") == "true")
    {
        o.KnownIPNetworks.Clear();
        o.KnownProxies.Clear();
    }
});

// ---- Domain services ---------------------------------------------------------
builder.Services.AddSingleton<ApiMetrics>();
builder.Services.AddSingleton<IClock, IstanbulClock>();
builder.Services.AddSingleton<TicketTokenService>();
builder.Services.AddSingleton<QrService>();
builder.Services.AddScoped<AuditService>();
builder.Services.AddOptions<DemoPaymentOptions>().BindConfiguration("Gise:DemoPayment")
    .Validate(o => o.TaxRatePercent is >= 0 and <= 100, "Demo tax rate must be between 0 and 100.")
    .ValidateOnStart();
builder.Services.AddScoped<TicketingService>();
builder.Services.AddScoped<EventQueryService>();
builder.Services.AddScoped<EventManagementService>();
builder.Services.AddScoped<CopywriterService>();
builder.Services.AddHttpClient();
builder.Services.AddScoped<AssistantService>();
builder.Services.AddHttpClient("OpenRouter")
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false })
    .RedactLoggedHeaders(new[] { "Authorization" });
builder.Services.AddHostedService<HoldCleanupService>();

// ---- Auth (cookie sessions + role-based access, FR-01) ------------------------
builder.Services.AddScoped<GiseCookieEvents>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(o =>
    {
        o.Cookie.Name = "gise.auth";
        o.Cookie.HttpOnly = true;
        o.Cookie.SecurePolicy = builder.Environment.IsProduction() ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
        o.Cookie.SameSite = SameSiteMode.Lax;
        o.LoginPath = "/giris";
        o.LogoutPath = "/cikis";
        o.AccessDeniedPath = "/erisim-yok";
        o.ExpireTimeSpan = TimeSpan.FromDays(14);
        o.SlidingExpiration = true;
        o.EventsType = typeof(GiseCookieEvents);
    });
builder.Services.AddAuthorization();

// ---- MVC ---------------------------------------------------------------------
// Keep Turkish characters readable in rendered HTML instead of &#x131; entities.
builder.Services.AddWebEncoders(o => o.TextEncoderSettings = new System.Text.Encodings.Web.TextEncoderSettings(System.Text.Unicode.UnicodeRanges.All));
builder.Services.AddAntiforgery(o =>
{
    o.HeaderName = "X-CSRF-TOKEN";
    if (builder.Environment.IsProduction()) o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
});
if (builder.Environment.IsProduction())
    builder.Services.AddHttpsRedirection(o => o.HttpsPort = builder.Configuration.GetValue<int?>("HTTPS_PORT") ?? 443);
builder.Services.AddControllersWithViews(o =>
{
    o.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()); // forms and fetch() calls
    o.Filters.Add<DomainExceptionFilter>();
    // Turkish model-binding messages (shown when a value can't be parsed at all).
    var m = o.ModelBindingMessageProvider;
    m.SetValueMustBeANumberAccessor(_ => "Bu alana yalnızca rakam girebilirsin.");
    m.SetAttemptedValueIsInvalidAccessor((v, _) => $"'{v}' geçerli bir değer değil.");
    m.SetValueIsInvalidAccessor(v => $"'{v}' geçerli bir değer değil.");
    m.SetValueMustNotBeNullAccessor(_ => "Bu alan boş bırakılamaz.");
    m.SetMissingBindRequiredValueAccessor(_ => "Bu alan zorunlu.");
    m.SetMissingKeyOrValueAccessor(() => "Bu alan zorunlu.");
    m.SetNonPropertyAttemptedValueIsInvalidAccessor(v => $"'{v}' geçerli bir değer değil.");
    m.SetNonPropertyValueMustBeANumberAccessor(() => "Yalnızca rakam girebilirsin.");
    m.SetUnknownValueIsInvalidAccessor(_ => "Geçersiz değer.");
    m.SetMissingRequestBodyRequiredValueAccessor(() => "İstek gövdesi boş olamaz.");
});
// API validation errors: one Turkish title and no framework internals (e.g. JSON parser messages).
builder.Services.Configure<ApiBehaviorOptions>(o => o.InvalidModelStateResponseFactory = ctx =>
{
    var pd = new ValidationProblemDetails(ctx.ModelState) { Status = 400 };
    foreach (var key in pd.Errors.Keys.ToList())
        pd.Errors[key] = pd.Errors[key].Select(e => e.Contains("JSON", StringComparison.OrdinalIgnoreCase) || e.Contains("System.") ? "Geçersiz değer." : e).ToArray();
    pd.Title = pd.Errors.Values.SelectMany(v => v).FirstOrDefault() ?? "Gönderilen bilgileri kontrol et.";
    return new BadRequestObjectResult(pd) { ContentTypes = { "application/problem+json" } };
});
builder.Services.AddProblemDetails();
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, ct) =>
    {
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retry))
            context.HttpContext.Response.Headers.RetryAfter = Math.Ceiling(retry.TotalSeconds).ToString(CultureInfo.InvariantCulture);
        if (context.HttpContext.Request.IsApi())
            await Results.Problem(statusCode: 429, title: "Çok fazla deneme yaptın. Biraz bekleyip tekrar dene.").ExecuteAsync(context.HttpContext);
    };
    foreach (var (name, limit) in new[] { ("auth", 10), ("hold", 30), ("pay", 20), ("checkin", 120), ("copy", 12), ("assistant", 15) })
        options.AddPolicy(name, http => RateLimitPartition.GetFixedWindowLimiter(
            http.User.IsSignedIn() ? $"user:{http.User.Id()}" : $"ip:{http.Connection.RemoteIpAddress}",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = limit, Window = TimeSpan.FromMinutes(1) }));
});

var app = builder.Build();

// ---- Database: apply migrations and seed demo data ---------------------------
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<GiseDbContext>();
    if (db.Database.IsNpgsql()) await db.Database.EnsureCreatedAsync();
    else
    {
        await db.Database.MigrateAsync();
        await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;");
    }
    await DbSeeder.SeedAsync(db, scope.ServiceProvider.GetRequiredService<IClock>(),
        scope.ServiceProvider.GetRequiredService<Microsoft.Extensions.Options.IOptions<DemoPaymentOptions>>().Value.TaxRatePercent);
}

app.UseForwardedHeaders();
app.Use(async (http, next) =>
{
    http.Response.Headers.XContentTypeOptions = "nosniff";
    http.Response.Headers.XFrameOptions = "DENY";
    http.Response.Headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    http.Response.Headers.ContentSecurityPolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
    await next();
});

// ---- Error handling ----------------------------------------------------------
// Unhandled exceptions: JSON ProblemDetails for /api, friendly page for everything else.
app.UseExceptionHandler(errorApp => errorApp.Run(async http =>
{
    var feature = http.Features.Get<IExceptionHandlerPathFeature>();
    var log = http.RequestServices.GetRequiredService<ILogger<Program>>();
    if (feature?.Error is BadHttpRequestException { StatusCode: 413 })
    {
        http.Response.StatusCode = 413;
        await http.Response.WriteAsync("İstek çok büyük. En fazla 3 MB boyutunda bir kapak görseli yükle.");
        return;
    }
    log.LogError(feature?.Error, "Unhandled exception on {Path}", feature?.Path);

    http.Response.StatusCode = StatusCodes.Status500InternalServerError;
    if (feature?.Path.StartsWith("/api") == true)
    {
        await http.Response.WriteAsJsonAsync(new ProblemDetails
        {
            Status = 500,
            Title = "Beklenmeyen bir hata oluştu. Lütfen tekrar dene.",
            Extensions = { ["traceId"] = http.TraceIdentifier }
        }, options: null, contentType: "application/problem+json");
        return;
    }
    http.Response.Redirect($"/durum/500?trace={Uri.EscapeDataString(http.TraceIdentifier)}");
}));
if (app.Environment.IsProduction())
{
    app.UseHsts();
    app.UseHttpsRedirection();
}

// Empty 4xx/5xx responses: ProblemDetails for /api, a styled page for browsers.
app.UseWhen(c => c.Request.IsApi(), a => a.UseStatusCodePages());
app.UseWhen(c => !c.Request.IsApi(), a => a.UseStatusCodePagesWithReExecute("/durum/{0}"));

// Compress public text assets without mixing dynamic form tokens into compressed responses.
app.UseWhen(c => c.Request.Path.StartsWithSegments("/css") || c.Request.Path.StartsWithSegments("/js") ||
    c.Request.Path.StartsWithSegments("/lib"), a => a.UseResponseCompression());
app.UseStaticFiles();
app.UseRouting();
app.Use(async (http, next) =>
{
    if (!http.Request.IsApi()) { await next(); return; }
    var start = System.Diagnostics.Stopwatch.GetTimestamp();
    var route = (http.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "unknown";
    var metrics = http.RequestServices.GetRequiredService<ApiMetrics>();
    var clock = http.RequestServices.GetRequiredService<IClock>();
    http.Response.OnCompleted(() =>
    {
        metrics.Add(new ApiSample(clock.Now, route, http.Response.StatusCode,
            (long)System.Diagnostics.Stopwatch.GetElapsedTime(start).TotalMilliseconds));
        return Task.CompletedTask;
    });
    await next();
});
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.Use(async (http, next) =>
{
    var limit = http.GetEndpoint()?.Metadata.GetMetadata<Microsoft.AspNetCore.Http.Metadata.IRequestSizeLimitMetadata>()?.MaxRequestBodySize;
    if (limit is not null && http.Request.ContentLength > limit)
    {
        http.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
        return;
    }
    await next();
});
app.MapControllers();

app.Run();

public partial class Program;
