using Gise.Web.Infrastructure;
using Gise.Web.Models;
using Gise.Web.Services;
using Gise.Web.ViewModels;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace Gise.Web.Controllers;

public class DiscoverVm
{
    public required List<Event> Events { get; init; }
    public List<Event> Recommended { get; init; } = [];
    public string? Q { get; init; }
    public string Category { get; init; } = "Tümü";
    public string Sort { get; init; } = "date";
    public required EventFilter Filter { get; init; }
    public required List<string> Cities { get; init; }
}

public class HomeController(EventQueryService events, Gise.Web.Data.GiseDbContext db) : Controller
{
    [HttpGet("/")]
    public async Task<IActionResult> Index(string? q, string? kategori, string? sirala, int? enFazla, string? sehir, string? konum, DateOnly? baslangic, DateOnly? bitis, int? enAz, CancellationToken ct)
    {
        var settings = await db.Settings.FindAsync([1], ct) ?? new PlatformSettings();
        ViewData["Settings"] = settings;
        var cat = settings.Names().Contains(kategori) ? kategori! : "Tümü";
        var sort = sirala is "price" or "popular" ? sirala : "date";
        var filter = new EventFilter(q, cat, sort, enFazla, baslangic, bitis, sehir, konum, enAz);
        var list = await events.SearchAsync(filter, ct);
        if (!ModelState.IsValid || baslangic > bitis || enAz > enFazla || enAz < 0 || enFazla < 0)
        {
            list.Clear();
            ViewData["FilterError"] = "Tarih ve fiyat aralıklarını kontrol et. Alt sınır üst sınırı aşamaz.";
        }
        var recommended = User.IsInRole(Roles.Attendee) && string.IsNullOrWhiteSpace(q) && cat == "Tümü" &&
            sehir is null && konum is null && baslangic is null && bitis is null && enAz is null && enFazla is null
            ? await events.RecommendAsync(User.Id(), list, ct) : [];

        ViewData["Title"] = "Keşfet";
        ViewData["Nav"] = "kesfet";
        return View(new DiscoverVm { Events = list, Recommended = recommended, Q = q, Category = cat, Sort = sort, Filter = filter, Cities = await events.CitiesAsync(ct) });
    }

    [Route("/durum/{code:int}"), IgnoreAntiforgeryToken] // any method: status pages are re-executed with the original verb
    public IActionResult Status(int code, string? trace)
    {
        // When re-executed by UseStatusCodePagesWithReExecute keep the original status code.
        if (code is < 400 or > 599) code = 404;
        var reexec = HttpContext.Features.Get<IStatusCodeReExecuteFeature>();
        Response.StatusCode = reexec is null && code == 500 ? 500 : code;
        return View("Status", new StatusVm(code, code switch
        {
            413 => "Kapak görseli en fazla 3 MB, formun tamamı en fazla 4 MB olabilir.",
            429 => "Çok fazla deneme yaptın. Biraz bekleyip tekrar dene.",
            _ => null
        }, trace));
    }

    [Route("/erisim-yok"), IgnoreAntiforgeryToken]
    public IActionResult AccessDenied()
    {
        Response.StatusCode = 403;
        return View("Status", new StatusVm(403));
    }

}
