using Gise.Web.Models;
using Gise.Web.Services;
using Gise.Web.ViewModels;
using Microsoft.EntityFrameworkCore;

namespace Gise.Tests;

public class Project5Tests
{
    [Fact]
    public void Screen_codes_rotate_and_expire_without_invalidating_printed_tickets()
    {
        using var fixture = new TestDb();
        var tokens = fixture.Tokens;
        var code = Codes.TicketCode();
        Assert.Equal(code, tokens.Parse(tokens.ScreenToken(code)));
        Assert.Null(tokens.Parse(tokens.ScreenToken(code, DateTimeOffset.UtcNow.AddMinutes(-3))));
        Assert.Equal(code, tokens.Parse(tokens.TokenFor(code)));
    }

    [Theory]
    [InlineData("41,067", 41.067)]
    [InlineData("-90", -90d)]
    [InlineData("91", null)]
    [InlineData("NaN", null)]
    [InlineData("4,0.5", null)]
    public void Venue_coordinate_bounds(string value, double? expected) =>
        Assert.Equal(expected, EventFormVm.Coordinate(value, 90));

    [Fact]
    public async Task Closed_sale_releases_existing_hold_without_charging()
    {
        using var fixture = new TestDb();
        var (buyer, _, ev, tier) = fixture.Seed();
        await using var db = fixture.Context();
        db.Settings.Add(new PlatformSettings { TaxPercent = 20 });
        await db.SaveChangesAsync();
        var service = fixture.Service(db);
        var order = await service.HoldAsync(buyer.Id, ev.Id, [new HoldLine(tier.Id, 1)]);
        Assert.Equal(16.67m, order.Tax);
        await db.Events.ExecuteUpdateAsync(s => s.SetProperty(e => e.Status, EventStatus.Unpublished));
        var ex = await Assert.ThrowsAsync<DomainException>(() => service.PayAsync(buyer.Id, order.Code, "4242424242424242"));
        Assert.Equal(410, ex.StatusCode);
        Assert.Empty(await db.Tickets.ToListAsync());
        Assert.Equal(0, fixture.Sold(tier.Id));
    }

    [Fact]
    public async Task Simultaneous_payments_and_scans_issue_and_admit_only_once()
    {
        using var fixture = new TestDb();
        var (buyer, org, ev, tier) = fixture.Seed();
        await using var db = fixture.Context();
        var order = await fixture.Service(db).HoldAsync(buyer.Id, ev.Id, [new HoldLine(tier.Id, 1)]);
        await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Task.Run(async () =>
        {
            await using var request = fixture.Context();
            await fixture.Service(request).PayAsync(buyer.Id, order.Code, "4242424242424242");
        })));
        var ticket = await db.Tickets.SingleAsync();
        var results = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Task.Run(async () =>
        {
            await using var request = fixture.Context();
            try { await fixture.Service(request).CheckInAsync(org.Id, false, ev.Id, ticket.Code); return true; }
            catch (DomainException ex) when (ex.StatusCode == 409) { return false; }
        })));
        Assert.Single(results, x => x);
    }
}
