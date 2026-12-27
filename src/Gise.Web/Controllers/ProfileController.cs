using Gise.Web.Data;
using Gise.Web.Infrastructure;
using Gise.Web.Models;
using Gise.Web.Services;
using Gise.Web.ViewModels;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Gise.Web.Controllers;

public record TicketRow(Ticket Ticket, Order Order, Event Event, TicketTier Tier, int PaidPrice);
public record OrganizerEventRow(Event Event, int Capacity, EventTicketSales? Sales, bool CanDelete)
{
    public int Sold => Sales?.Issued ?? 0;
    public int CheckedIn => Sales?.CheckedIn ?? 0;
    public long Revenue => Sales?.Revenue ?? 0;
}

public class ProfileVm
{
    public required User Me { get; init; }
    public required string Tab { get; init; }
    public List<TicketRow> Upcoming { get; init; } = [];
    public List<TicketRow> Past { get; init; } = [];
    public List<OrganizerEventRow> MyEvents { get; init; } = [];
    public int ActiveCount { get; init; }
    public int AttendedCount { get; init; }
}

public class ProfileController(GiseDbContext db, IClock clock, EventManagementService events) : Controller
{
    [Authorize, HttpGet("/profil")]
    public async Task<IActionResult> Index(string? sekme, CancellationToken ct)
    {
        var me = await db.Users.FindAsync([User.Id()], ct);
        if (me is null) return Challenge();
        var now = clock.Now;

        List<TicketRow> rows = me.Role == UserRole.Attendee ? await db.Tickets.AsNoTracking()
            .Where(t => t.Order!.UserId == me.Id && t.Order.Status == OrderStatus.Confirmed)
            .Select(t => new TicketRow(t, t.Order!, t.Order!.Event!, t.Tier!,
                t.Order.Items.Where(i => i.TierId == t.TierId).Select(i => i.UnitPrice).FirstOrDefault()))
            .ToListAsync(ct) : [];

        var upcoming = rows.Where(r => r.Event.StartsAt > now && r.Ticket.Status != TicketStatus.Cancelled).OrderBy(r => r.Event.StartsAt).ThenBy(r => r.Ticket.Id).ToList();
        var past = rows.Where(r => r.Event.StartsAt <= now || r.Ticket.Status == TicketStatus.Cancelled).OrderByDescending(r => r.Event.StartsAt).ToList();

        var myEvents = new List<OrganizerEventRow>();
        if (me.Role == UserRole.Organizer)
        {
            var evs = await db.Events.AsNoTracking().Include(e => e.Tiers).Where(e => e.OrganizerId == me.Id).OrderBy(e => e.StartsAt).ToListAsync(ct);
            var sales = (await events.TicketSalesAsync(me.Id, null, ct)).ToDictionary(s => s.EventId);
            var eventIdsWithOrders = await db.Orders
                .Where(o => o.Event!.OrganizerId == me.Id && (o.Status == OrderStatus.Confirmed || o.Status == OrderStatus.Pending))
                .Select(o => o.EventId).Distinct().ToListAsync(ct);
            var protectedEvents = eventIdsWithOrders.ToHashSet();
            myEvents = evs.Select(e => new OrganizerEventRow(
                e, e.Tiers.Sum(t => t.Capacity), sales.GetValueOrDefault(e.Id),
                e.Tiers.All(t => t.Sold == 0) && !protectedEvents.Contains(e.Id))).ToList();
        }

        var tab = me.Role switch
        {
            UserRole.Attendee => sekme == "gecmis" ? "past" : "upcoming",
            UserRole.Organizer => "mine",
            _ => "account"
        };

        ViewData["Title"] = "Profil";
        ViewData["Nav"] = "profil";
        return View(new ProfileVm
        {
            Me = me, Tab = tab, Upcoming = upcoming, Past = past, MyEvents = myEvents,
            ActiveCount = upcoming.Count,
            AttendedCount = past.Where(r => r.Ticket.Status == TicketStatus.Redeemed).Select(r => r.Event.Id).Distinct().Count()
        });
    }
}

[Authorize(Roles = Roles.Attendee)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class TicketsController(GiseDbContext db, TicketTokenService tokens, QrService qr) : Controller
{
    /// <summary>Order confirmation page shown after payment.</summary>
    [HttpGet("/bilet/{code}")]
    public async Task<IActionResult> Order(string code, CancellationToken ct)
    {
        var order = await db.Orders.AsNoTracking().Include(o => o.Event).Include(o => o.Items).Include(o => o.Tickets).ThenInclude(t => t.Tier)
            .FirstOrDefaultAsync(o => o.Code == code && o.UserId == User.Id(), ct);
        if (order is null) return NotFound();
        if (order.Status != OrderStatus.Confirmed) return Redirect($"/etkinlik/{order.EventId}");

        ViewData["Title"] = "Biletlerin hazır";
        ViewData["Nav"] = "profil";
        ViewData["Qr"] = order.Tickets.ToDictionary(t => t.Id, t => qr.Svg(tokens.ScreenToken(t.Code)));
        return View(order);
    }

    /// <summary>Pass partial loaded with fetch() into the "Bileti Göster" sheet.</summary>
    [HttpGet("/bilet/goster/{id:int}")]
    public async Task<IActionResult> Pass(int id, CancellationToken ct)
    {
        var t = await FindOwnTicketAsync(id, ct);
        if (t is null) return NotFound();
        return PartialView("_Pass", new PassVm(t, t.Order!, t.Order!.Event!, qr.Svg(tokens.ScreenToken(t.Code))));
    }

    [HttpGet("/bilet/{id:int}/pdf")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Pdf(int id, CancellationToken ct)
    {
        var ticket = await FindOwnTicketAsync(id, ct);
        if (ticket is null) return NotFound();
        var qrSvg = ticket.Status == TicketStatus.Issued ? qr.Svg(tokens.TokenFor(ticket.Code)) : null;
        return File(TicketPdf.Render(ticket, qrSvg), "application/pdf", $"gise-{ticket.Code}.pdf");
    }

    private Task<Ticket?> FindOwnTicketAsync(int id, CancellationToken ct) =>
        db.Tickets.AsNoTracking().Include(t => t.Tier).Include(t => t.Order).ThenInclude(o => o!.Event)
            .FirstOrDefaultAsync(t => t.Id == id && t.Order!.UserId == User.Id() && t.Order.Status == OrderStatus.Confirmed, ct);
}

public record PassVm(Ticket Ticket, Order Order, Event Event, string QrSvg);
