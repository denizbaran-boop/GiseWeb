using Gise.Web.Data;
using Gise.Web.Infrastructure;
using Gise.Web.Models;
using Gise.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Gise.Web.Controllers;

public record AdminStats(int Users, int NewThisWeek, int Organizers, int Banned, int Events, int TicketsSold, long Revenue);

[Authorize(Roles = Roles.Admin)]
public class AdminController(GiseDbContext db, IClock clock, EventManagementService management, AuditService audit, ApiMetrics metrics) : Controller
{
    [HttpGet("/yonetim")]
    public async Task<IActionResult> Users(CancellationToken ct)
    {
        ViewData["Stats"] = await StatsAsync(ct);
        return Page("Kullanıcılar", "users");
    }

    [HttpGet("/yonetim/etkinlikler")]
    public async Task<IActionResult> Events(CancellationToken ct)
    {
        ViewData["Stats"] = await StatsAsync(ct);
        var list = await db.Events.AsNoTracking().Include(e => e.Organizer).Include(e => e.Tiers)
            .OrderByDescending(e => e.Flagged).ThenByDescending(e => e.StartsAt > clock.Now).ThenBy(e => e.StartsAt).ToListAsync(ct);
        return Page("Etkinlikler", "events", list);
    }

    [HttpGet("/yonetim/kayitlar")]
    public async Task<IActionResult> Audit(CancellationToken ct)
    {
        ViewData["Stats"] = await StatsAsync(ct);
        var logs = await db.AuditLogs.AsNoTracking().OrderByDescending(a => a.CreatedAt).Take(200).ToListAsync(ct);
        return Page("İşlem Kayıtları", "audit", logs);
    }

    [HttpGet("/yonetim/platform")]
    public async Task<IActionResult> Platform(CancellationToken ct) =>
        await PlatformView(await db.Settings.FindAsync([1], ct) ?? new PlatformSettings(), ct);

    private async Task<IActionResult> PlatformView(PlatformSettings settings, CancellationToken ct)
    {
        ViewData["Stats"] = await StatsAsync(ct);
        ViewData["Samples"] = metrics.Snapshot();
        ViewData["Choices"] = await db.Events.AsNoTracking()
            .Where(e => e.Status == EventStatus.Published && e.StartsAt > clock.Now).OrderBy(e => e.StartsAt).ToListAsync(ct);
        return Page("Platform", "platform", settings);
    }

    [HttpPost("/yonetim/platform")]
    public async Task<IActionResult> SavePlatform([Bind("Categories,FeaturedEventId,TaxPercent")] PlatformSettings input, CancellationToken ct)
    {
        var names = input.Categories is null ? Array.Empty<string>() : input.Names();
        if (names.Length is < 1 or > 30 || names.Any(n => n.Length > 20 || Text.Fold(n) == "tumu") ||
            names.DistinctBy(Text.Fold).Count() != names.Length)
            ModelState.AddModelError("Categories", "1–30 farklı kategori gir. Her biri en fazla 20 karakter olabilir. Tümü adı ayrılmıştır.");
        if (input.TaxPercent is < 0 or > 100)
            ModelState.AddModelError("TaxPercent", "Vergi 0 ile 100 arasında olmalı.");
        if (input.FeaturedEventId is int id && !await db.Events.AnyAsync(e => e.Id == id &&
            e.Status == EventStatus.Published && e.StartsAt > clock.Now, ct))
            ModelState.AddModelError("FeaturedEventId", "Yayında olan ileri tarihli bir etkinlik seç.");
        var used = await db.Events.Select(e => e.Category).Distinct().ToListAsync(ct);
        if (used.Except(names).Any())
            ModelState.AddModelError("Categories", $"Kullanılan kategoriler kaldırılamaz. Eksikler: {string.Join(", ", used.Except(names))}");
        if (!ModelState.IsValid) return await PlatformView(input, ct);

        var settings = await db.Settings.FindAsync([1], ct);
        if (settings is null) db.Settings.Add(settings = new PlatformSettings());
        settings.Categories = string.Join(", ", names);
        settings.FeaturedEventId = input.FeaturedEventId;
        settings.TaxPercent = input.TaxPercent;
        audit.Log(User.Id(), User.Identity!.Name ?? "Admin", "platform.update",
            $"Kategori: {names.Length} · Vitrin: {input.FeaturedEventId} · Vergi: {input.TaxPercent}");
        await db.SaveChangesAsync(ct);
        TempData["Toast"] = "Platform ayarları kaydedildi.";
        return RedirectToAction(nameof(Platform));
    }

    private IActionResult Page(string title, string tab, object? model = null)
    {
        ViewData["Title"] = title;
        ViewData["Nav"] = "yonetim";
        ViewData["AdminTab"] = tab;
        return View(tab switch { "platform" => "Platform", "events" => "Events", "audit" => "Audit", _ => "Users" }, model);
    }

    private async Task<AdminStats> StatsAsync(CancellationToken ct)
    {
        var now = clock.Now;
        var users = await db.Users.AsNoTracking().Select(u => new { u.Role, u.CreatedAt, u.BannedAt, u.BannedUntil }).ToListAsync(ct);
        var sales = await management.TicketSalesAsync(null, null, ct);
        var sold = sales.Sum(s => s.Issued);
        var revenue = sales.Sum(s => s.Revenue);
        return new AdminStats(
            users.Count, users.Count(u => u.CreatedAt > now.AddDays(-7)), users.Count(u => u.Role == UserRole.Organizer),
            users.Count(u => u.BannedAt != null && (u.BannedUntil == null || u.BannedUntil > now)),
            await db.Events.CountAsync(e => e.Status == EventStatus.Published && e.StartsAt > now, ct), sold, revenue);
    }
}

[Authorize(Roles = Roles.OrganizerOrAdmin)]
public class CheckInController(GiseDbContext db, IClock clock) : Controller
{
    [HttpGet("/giris-kontrol")]
    public async Task<IActionResult> Index(int? etkinlik, CancellationToken ct)
    {
        var now = clock.Now;
        var q = db.Events.AsNoTracking().Where(e => e.StartsAt > now.AddHours(-12) &&
            (e.Status == EventStatus.Published ||
             e.Status == EventStatus.Unpublished && db.Tickets.Any(t =>
                 t.Order!.EventId == e.Id && t.Order.Status == OrderStatus.Confirmed && t.Status != TicketStatus.Cancelled)));
        if (!User.IsInRole(Roles.Admin)) q = q.Where(e => e.OrganizerId == User.Id());
        var events = await q.OrderBy(e => e.StartsAt).ToListAsync(ct);

        ViewData["Title"] = "Giriş Kontrolü";
        ViewData["Nav"] = User.IsInRole(Roles.Admin) ? "yonetim" : "kontrol";
        ViewData["Selected"] = etkinlik is { } id && events.Any(e => e.Id == id) ? id : events.FirstOrDefault()?.Id;
        return View(events);
    }
}
