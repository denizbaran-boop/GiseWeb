using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using Gise.Web.Data;
using Gise.Web.Models;
using Gise.Web.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace Gise.Tests;

public class FinalRegressionTests
{
    private static async Task<HttpClient> SignIn(ApiTests.Factory app, string login)
    {
        var client = app.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        using var form = LoginForm(login, await Token(client, "/giris", false), DbSeeder.DemoPassword);
        using var response = await client.PostAsync("/giris", form);
        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        return client;
    }

    private static async Task<string> Token(HttpClient client, string url = "/", bool meta = true)
    {
        var html = await client.GetStringAsync(url);
        var pattern = meta ? """name="csrf-token" content="([^"]+)"""
            : """name="__RequestVerificationToken"[^>]*value="([^"]+)""";
        var value = Regex.Match(html, pattern).Groups[1].Value;
        Assert.NotEmpty(value);
        return WebUtility.HtmlDecode(value);
    }

    private static FormUrlEncodedContent LoginForm(string login, string token, string password) => new(new Dictionary<string, string>
    {
        ["Login"] = login, ["Password"] = password, ["__RequestVerificationToken"] = token
    });

    [Theory]
    [InlineData("POST", "/api/orders/hold")]
    [InlineData("PUT", "/api/account/preferences")]
    [InlineData("DELETE", "/api/orders/DEMO")]
    public async Task Writes_require_antiforgery_token(string method, string path)
    {
        await using var app = new ApiTests.Factory();
        using var client = await SignIn(app, "elifkaya");
        using var request = new HttpRequestMessage(new HttpMethod(method), path) { Content = JsonContent.Create(new { }) };
        using var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Ticket_order_and_organizer_analytics_are_owner_scoped()
    {
        await using var app = new ApiTests.Factory();
        using var owner = await SignIn(app, "elifkaya");
        using var other = await SignIn(app, "aysecelik");
        using var organizer = await SignIn(app, "sahnekolektif");
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GiseDbContext>();
        var ticket = await db.Tickets.Include(t => t.Order).FirstAsync(t => t.Order!.User!.Username == "elifkaya");
        foreach (var path in new[] { $"/bilet/{ticket.Id}/pdf", $"/bilet/goster/{ticket.Id}", $"/bilet/{ticket.Order!.Code}" })
        {
            using var ownerResponse = await owner.GetAsync(path);
            using var otherResponse = await other.GetAsync(path);
            Assert.Equal(HttpStatusCode.OK, ownerResponse.StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, otherResponse.StatusCode);
        }
        var foreign = await db.Events.FirstAsync(e => e.Organizer!.Username != "sahnekolektif");
        foreach (var part in new[] { "analytics", "checkin-stats" })
            Assert.Equal(HttpStatusCode.Forbidden, (await organizer.GetAsync($"/api/organizer/events/{foreign.Id}/{part}")).StatusCode);

        var own = await db.Events.Include(e => e.Tiers).FirstAsync(e => e.Organizer!.Username == "sahnekolektif");
        var stats = await organizer.GetFromJsonAsync<EventAnalytics>($"/api/organizer/events/{own.Id}/analytics");
        Assert.NotNull(stats);
        Assert.Equal(own.Tiers.Sum(t => t.Available), stats.Remaining);
        Assert.Equal(stats.Issued, stats.Zones.Sum(z => z.Sold));
        Assert.InRange(stats.CheckInPercent, 0, 100);
        Assert.True(await db.OrderItems.AllAsync(i => i.UnitTaxKurus > 0));
        await db.Database.OpenConnectionAsync();
        await using var pragma = db.Database.GetDbConnection().CreateCommand();
        pragma.CommandText = "PRAGMA journal_mode";
        Assert.Equal("wal", await pragma.ExecuteScalarAsync());
        pragma.CommandText = "PRAGMA busy_timeout";
        Assert.Equal(5000L, await pragma.ExecuteScalarAsync());
    }

    [Fact]
    public async Task Active_cookie_is_rejected_on_next_request_after_admin_bans_user()
    {
        await using var app = new ApiTests.Factory();
        using var admin = await SignIn(app, "zeynep");
        using var attendee = await SignIn(app, "elifkaya");
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GiseDbContext>();
        var id = await db.Users.Where(u => u.Username == "elifkaya").Select(u => u.Id).SingleAsync();
        admin.DefaultRequestHeaders.Add("X-CSRF-TOKEN", await Token(admin));
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/api/admin/users/{id}/ban", new { duration = "7", reason = "Spam" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await attendee.PutAsJsonAsync("/api/account/preferences", new { remindersEnabled = true })).StatusCode);
        var profile = await attendee.GetAsync("/profil");
        Assert.Equal(HttpStatusCode.Redirect, profile.StatusCode);
        Assert.StartsWith("/giris", profile.Headers.Location!.AbsolutePath);
    }

    [Fact]
    public async Task Repeated_invalid_local_logins_are_limited_with_retry_after()
    {
        await using var app = new ApiTests.Factory();
        using var client = app.CreateClient();
        var token = await Token(client, "/giris", false);
        for (int i = 0; i < 10; i++)
        {
            using var form = LoginForm("test-fixture", token, "Incorrect1!");
            using var response = await client.PostAsync("/giris", form);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }
        using var lastForm = LoginForm("test-fixture", token, "Incorrect1!");
        using var limited = await client.PostAsync("/giris", lastForm);
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.NotNull(limited.Headers.RetryAfter);
    }

    [Fact]
    public async Task Organizer_copy_limit_returns_problem_details()
    {
        await using var app = new ApiTests.Factory();
        using var organizer = await SignIn(app, "sahnekolektif");
        organizer.DefaultRequestHeaders.Add("X-CSRF-TOKEN", await Token(organizer));
        var payload = new { title = "Demo Konser", category = "Konser" };
        for (int i = 0; i < 12; i++)
        {
            using var result = await organizer.PostAsJsonAsync("/api/organizer/copy", payload);
            Assert.Equal(HttpStatusCode.OK, result.StatusCode);
        }
        using var limited = await organizer.PostAsJsonAsync("/api/organizer/copy", payload);
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Equal("application/problem+json", limited.Content.Headers.ContentType?.MediaType);
        Assert.Equal(429, (await limited.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("status").GetInt32());
    }

    [Fact]
    public async Task City_date_location_and_price_filters_intersect()
    {
        await using var app = new ApiTests.Factory();
        using var client = app.CreateClient();
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GiseDbContext>();
        var now = scope.ServiceProvider.GetRequiredService<IClock>().Now;
        var evt = await db.Events.Include(e => e.Tiers).FirstAsync(e => e.StartsAt > now);
        evt.City = "İzmir";
        evt.District = "Karşıyaka";
        await db.SaveChangesAsync();
        var date = evt.StartsAt.ToString("yyyy-MM-dd");
        var price = evt.Tiers.Max(t => t.Price);
        var query = $"/api/events?city=izmir&location=karsiyaka&from={date}&to={date}&minPrice={price}&maxPrice={price}";
        var match = Assert.Single((await client.GetFromJsonAsync<EventDto[]>(query))!);
        Assert.Equal(evt.Id, match.Id);
        Assert.Empty((await client.GetFromJsonAsync<EventDto[]>($"/api/events?city=izmir&to={now:yyyy-MM-dd}"))!);
    }

    [Fact]
    public async Task Registration_interests_are_saved_and_match_semantic_tags()
    {
        await using var app = new ApiTests.Factory();
        using var client = app.CreateClient();
        var csrf = await Token(client, "/kayit", false);
        var body = new Dictionary<string, string>
        {
            ["FullName"] = "Test Katılımcı", ["Email"] = "onboarding@example.test", ["Username"] = "onboarding",
            ["Password"] = DbSeeder.DemoPassword, ["AcceptTerms"] = "true", ["Interests"] = "Akustik",
            ["__RequestVerificationToken"] = csrf
        };
        var result = await client.PostAsync("/kayit", new FormUrlEncodedContent(body));
        Assert.Equal("/", result.RequestMessage!.RequestUri!.AbsolutePath);
        var html = await result.Content.ReadAsStringAsync();
        Assert.Contains("id=\"recommendations\"", html);
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GiseDbContext>();
        var user = await db.Users.SingleAsync(u => u.Username == "onboarding");
        Assert.Equal("Akustik", user.InterestTags);
        var events = scope.ServiceProvider.GetRequiredService<EventQueryService>();
        var matches = await events.RecommendAsync(user.Id, await events.SearchAsync(new()), default);
        Assert.NotEmpty(matches);
        Assert.All(matches, e => Assert.Contains("akustik", Text.Fold(e.Tags)));
    }

    [Fact]
    public async Task Organizer_cannot_publish_past_or_tierless_event()
    {
        await using var app = new ApiTests.Factory();
        using var organizer = await SignIn(app, "sahnekolektif");
        organizer.DefaultRequestHeaders.Add("X-CSRF-TOKEN", await Token(organizer));
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GiseDbContext>();
        var own = await db.Events.FirstAsync(e => e.Organizer!.Username == "sahnekolektif");
        var clock = scope.ServiceProvider.GetRequiredService<IClock>();
        own.StartsAt = clock.Now.AddDays(-1);
        db.Events.Add(new Event
        {
            OrganizerId = own.OrganizerId, Title = "Bölgesiz taslak", Description = "Bölgesi henüz eklenmedi.",
            StartsAt = clock.Now.AddDays(3), Status = EventStatus.Draft
        });
        await db.SaveChangesAsync();
        var noTiers = await db.Events.SingleAsync(e => e.Title == "Bölgesiz taslak");
        foreach (var ev in new[] { own, noTiers })
            Assert.Equal(HttpStatusCode.Conflict, (await organizer.PostAsJsonAsync($"/api/organizer/events/{ev.Id}/status", new { status = "Published" })).StatusCode);
    }

    [Fact]
    public async Task Invoice_is_stored_only_on_confirmed_order_and_is_shown_to_buyer()
    {
        await using var app = new ApiTests.Factory();
        using var buyer = await SignIn(app, "elifkaya");
        buyer.DefaultRequestHeaders.Add("X-CSRF-TOKEN", await Token(buyer));
        var events = (await buyer.GetFromJsonAsync<EventDto[]>("/api/events"))!;
        var ev = events.First(e => e.Tiers.Any(t => t.Available >= 2));
        var tier = ev.Tiers.First(t => t.Available >= 2);
        var hold = await buyer.PostAsJsonAsync("/api/orders/hold", new { eventId = ev.Id, lines = new[] { new { tierId = tier.Id, quantity = 1 } } });
        hold.EnsureSuccessStatusCode();
        var code = (await hold.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
        var expiry = DateTime.Today.AddYears(2).ToString("MM/yy", System.Globalization.CultureInfo.InvariantCulture);
        var payment = await buyer.PostAsJsonAsync($"/api/orders/{code}/pay",
            new { cardName = "Elif Kaya", cardNumber = "4242424242424242", expiry, cvc = "123", invoiceName = "Demo Alıcı", invoiceAddress = "Örnek Mahalle 42" });
        Assert.True(payment.IsSuccessStatusCode, await payment.Content.ReadAsStringAsync());
        Assert.Contains("Demo fatura", await buyer.GetStringAsync($"/bilet/{code}"));
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GiseDbContext>();
        var order = await db.Orders.SingleAsync(o => o.Code == code);
        Assert.Equal(OrderStatus.Confirmed, order.Status);
        Assert.Equal("Demo Alıcı", order.InvoiceName);
        Assert.Equal("Örnek Mahalle 42", order.InvoiceAddress);
        Assert.Equal("4242", order.CardLast4);
        Assert.Equal(tier.Available - 1, (await db.TicketTiers.FindAsync(tier.Id))!.Available);
    }

    [Fact]
    public async Task Upgrade_backfills_legacy_demo_tax_without_changing_other_orders()
    {
        await using var app = new ApiTests.Factory();
        using var client = app.CreateClient();
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GiseDbContext>();
        var item = await db.OrderItems.OrderBy(i => i.Id).FirstAsync();
        var unrelated = await db.OrderItems.OrderByDescending(i => i.Id).FirstAsync();
        await db.Database.MigrateAsync("20261130193309_CheckoutAndEventDetails");
        await db.Database.ExecuteSqlRawAsync("UPDATE OrderItems SET UnitTaxKurus = 0");
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE Orders SET CardLast4 = '4242' WHERE Id = {unrelated.OrderId}");
        await db.Database.MigrateAsync();
        var migrated = await db.OrderItems.AsNoTracking().SingleAsync(i => i.Id == item.Id);
        var preserved = await db.OrderItems.AsNoTracking().SingleAsync(i => i.Id == unrelated.Id);
        Assert.Equal(DemoPaymentOptions.IncludedTaxKurus(migrated.UnitPrice, 10m), migrated.UnitTaxKurus);
        Assert.Equal(0, preserved.UnitTaxKurus);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Cover_upload_rejects_plain_text_and_returns_413_for_oversize(bool oversize)
    {
        await using var app = new ApiTests.Factory();
        using var organizer = await SignIn(app, "sahnekolektif");
        organizer.DefaultRequestHeaders.Add("X-CSRF-TOKEN", await Token(organizer));
        using var form = new MultipartFormDataContent();
        var data = new Dictionary<string, string>
        {
            ["Title"] = "Doğrulama konuk etkinliği", ["Category"] = "Konser", ["AgeLimit"] = "Herkes",
            ["Description"] = "Bu etkinlik bir yükleme doğrulaması örneğidir.", ["Date"] = DateTime.Today.AddDays(7).ToString("yyyy-MM-dd"),
            ["Time"] = "20:00", ["Venue"] = "Test Salonu", ["District"] = "Konak", ["City"] = "İzmir",
            ["CoverPreset"] = "1", ["Tiers[0].Name"] = "Salon", ["Tiers[0].Price"] = "200", ["Tiers[0].Capacity"] = "20",
        };
        foreach (var (name, value) in data) form.Add(new StringContent(value), name);
        var file = new ByteArrayContent(oversize ? new byte[4 * 1024 * 1024] : "plain text fixture"u8.ToArray());
        file.Headers.ContentType = new("image/jpeg");
        form.Add(file, "CoverUpload", "fixture.jpg");
        using var response = await organizer.PostAsync("/etkinlik/yeni", form);
        Assert.Equal(oversize ? HttpStatusCode.RequestEntityTooLarge : HttpStatusCode.OK, response.StatusCode);
        Assert.Contains(oversize ? "Dosya çok büyük" : "Görsel dosyası okunamadı", await response.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Ai_falls_back_within_budget_on_timeout_or_service_error(bool slow)
    {
        var options = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Gise:Ai:ApiKey"] = "fixture" }).Build();
        using var client = new HttpClient(new FakeAi(slow));
        var service = new CopywriterService(options, new FakeClients(client), NullLogger<CopywriterService>.Instance);
        var clock = Stopwatch.StartNew();
        var copy = await service.WriteAsync(new CopyRequest("Demo Konser", "Konser", null, null, null), default);
        Assert.Equal("template", copy.Source);
        Assert.NotEmpty(copy.Tags);
        Assert.True(clock.Elapsed < TimeSpan.FromSeconds(4), clock.Elapsed.ToString());
    }

    [Fact]
    public async Task Reports_require_admin_review_after_takedown()
    {
        await using var app = new ApiTests.Factory();
        using var buyer = await SignIn(app, "elifkaya");
        using var admin = await SignIn(app, "zeynep");
        using var organizer = await SignIn(app, "sahnekolektif");
        foreach (var client in new[] { buyer, admin, organizer })
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", await Token(client));
        var ev = (await buyer.GetFromJsonAsync<EventDto[]>("/api/events"))!.Single(e => e.Title == "Anatolian Rock Revival");
        var url = $"/api/organizer/events/{ev.Id}/status";
        Assert.Equal(HttpStatusCode.Redirect, (await buyer.PostAsync($"/etkinlik/{ev.Id}/bildir", null)).StatusCode);
        Assert.Contains("Bildirildi", await admin.GetStringAsync("/yonetim/etkinlikler"));
        (await admin.PostAsJsonAsync(url, new { status = "Unpublished" })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await organizer.PostAsJsonAsync(url, new { status = "Published" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await buyer.GetAsync(ev.Url)).StatusCode);
        (await admin.PostAsJsonAsync(url, new { status = "Published" })).EnsureSuccessStatusCode();
        Assert.Contains(ev.Title, await buyer.GetStringAsync(ev.Url));
    }

    [Theory]
    [InlineData("/api/events?from=2027-12-01&to=2027-11-01")]
    [InlineData("/api/events?minPrice=300&maxPrice=200")]
    [InlineData("/api/events?minPrice=-1")]
    public async Task Inverted_or_negative_ranges_get_a_client_error(string path)
    {
        await using var app = new ApiTests.Factory();
        using var client = app.CreateClient();
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync(path)).StatusCode);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Copywriter_accepts_structured_text_and_recovers_from_empty_content(bool valid)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Gise:Ai:ApiKey"] = "fixture" }).Build();
        using var client = new HttpClient(new CopyResponse(valid));
        var service = new CopywriterService(config, new FakeClients(client), NullLogger<CopywriterService>.Instance);
        var copy = await service.WriteAsync(new CopyRequest("Acoustic Evening", "Rock", "Zorlu PSM", "Beşiktaş", "Duman"), default);
        Assert.Equal(valid ? "llm" : "template", copy.Source);
        Assert.NotEmpty(copy.Rules);
        Assert.NotEmpty(copy.Tags);
    }

    private sealed class CopyResponse(bool valid) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var text = JsonSerializer.Serialize(new { description = "Akustik bir akşam.\n\nDuman sahnede.", rules = "Kapılar 19.00'da açılır.", tags = "#Rock" });
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { content = valid ? new[] { new { text } } : [] })
            });
        }
    }

    private sealed class FakeClients(HttpClient client) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => client;
    }

    private sealed class FakeAi(bool slow) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (slow) await Task.Delay(TimeSpan.FromSeconds(10), cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.InternalServerError);
        }
    }
}
