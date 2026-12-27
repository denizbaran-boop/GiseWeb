using Gise.Web.Data;
using Gise.Web.Helpers;
using Gise.Web.Models;
using Microsoft.EntityFrameworkCore;

namespace Gise.Web.Services;

public static class Catalog
{
    public static readonly string[] Categories = ["Konser", "Tiyatro", "Komedi", "Klasik", "Festival", "Spor", "Atölye", "Konferans", "Aile", "Rock"];
    public static readonly string[] AgeLimits = ["Herkes", "+7", "+12", "+16", "+18"];
    public static readonly string[] Interests = [.. Categories, "CanlıMüzik", "Akustik", "Caz", "Pop", "Elektronik", "StandUp", "AçıkHava", "Teknoloji", "Çocuk"];
    public static string Topic(string tag) => Text.Fold(tag) switch
    {
        "acoustic" => "akustik", "livemusic" => "canlimuzik", "jazz" => "caz", var other => other
    };
    public const int CoverPresets = 12;
}

public record EventFilter(string? Q = null, string? Category = null, string? Sort = null, int? MaxPrice = null, DateOnly? From = null, DateOnly? To = null, string? City = null, string? Location = null, int? MinPrice = null);

public record TierDto(int Id, string Name, string? Description, int Price, int Available, int Capacity);

/// <summary>Shape returned by GET /api/events — also used by the assistant and the discover grid.</summary>
public record EventDto(
    int Id, string Title, string Category, string Venue, string District, string City, string Organizer, string AgeLimit,
    DateTime StartsAt, string Date, string Time, string Doors, string ShortDate, string LongDate, string DayNum, string Month,
    int PriceFrom, int Left, int Capacity, string Cover, string Url, string Description, string? Tags, IReadOnlyList<TierDto> Tiers);

public record Discovery(List<Event> Matches, List<Event> Alternatives, string[] Reasons);

public class EventQueryService(GiseDbContext db, IClock clock)
{
    private IQueryable<Event> Live() =>
        db.Events.AsNoTracking().Include(e => e.Tiers).Include(e => e.Organizer)
          .Where(e => e.Status == EventStatus.Published && e.StartsAt > clock.Now);

    public async Task<List<Event>> SearchAsync(EventFilter f, CancellationToken ct = default)
    {
        var q = Live();
        if (!string.IsNullOrWhiteSpace(f.Category) && f.Category != "Tümü") q = q.Where(e => e.Category == f.Category);
        if (f.From is { } from) q = q.Where(e => e.StartsAt >= from.ToDateTime(TimeOnly.MinValue));
        if (f.To is { } to) q = q.Where(e => e.StartsAt <= to.ToDateTime(TimeOnly.MaxValue));

        IEnumerable<Event> list = await q.ToListAsync(ct);

        // Text search runs in memory so Turkish characters fold correctly (SQLite LIKE is ASCII-only).
        var terms = Text.Fold(f.Q).Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (terms.Length > 0)
            list = list.Where(e =>
            {
                var hay = Text.Fold($"{e.Title} {e.Artist} {e.Venue} {e.District} {e.City} {e.Category} {e.Organizer?.OrganizationName} {e.Tags}");
                return terms.All(hay.Contains);
            });
        var city = Text.Fold(f.City);
        if (city.Length > 0) list = list.Where(e => Text.Fold(e.City) == city);
        var location = Text.Fold(f.Location);
        if (location.Length > 0) list = list.Where(e => Text.Fold($"{e.Venue} {e.District}").Contains(location));
        if (f.MinPrice is >= 0 || f.MaxPrice is >= 0)
            list = list.Where(e => e.Tiers.Any(t => t.Price >= (f.MinPrice ?? 0) && t.Price <= (f.MaxPrice ?? int.MaxValue)));

        return (f.Sort switch
        {
            "price" => list.OrderBy(PriceFrom).ThenBy(e => e.StartsAt),
            "popular" => list.OrderByDescending(e => e.Tiers.Sum(t => t.Sold) / (double)Math.Max(1, e.Tiers.Sum(t => t.Capacity))),
            _ => list.OrderBy(e => e.StartsAt),
        }).ToList();
    }

    public Task<List<string>> CitiesAsync(CancellationToken ct) =>
        db.Events.Where(e => e.Status == EventStatus.Published && e.StartsAt > clock.Now)
            .Select(e => e.City).Distinct().OrderBy(city => city).ToListAsync(ct);

    public async Task<List<Event>> RecommendAsync(int userId, List<Event> candidates, CancellationToken ct) =>
        (await DiscoverAsync(userId, candidates, ct)).Matches;

    public async Task<Discovery> DiscoverAsync(int userId, List<Event> candidates, CancellationToken ct)
    {
        var preferences = await db.Users.Where(u => u.Id == userId).Select(u => u.InterestTags).SingleOrDefaultAsync(ct);
        var history = await db.Orders.Where(o => o.UserId == userId && o.Status == OrderStatus.Confirmed &&
                o.Tickets.Any(t => t.Status != TicketStatus.Cancelled))
            .Select(o => new { o.EventId, o.Event!.Tags }).Distinct().ToListAsync(ct);
        var owned = history.Select(e => e.EventId).ToHashSet();
        var selected = Tags(preferences);
        var booked = history.SelectMany(e => Tags(e.Tags)).ToHashSet();
        var available = candidates.Where(e => !owned.Contains(e.Id) && Left(e) > 0).OrderBy(e => e.StartsAt).ToList();
        var ranked = available.Select(e =>
        {
            var terms = Tags(e.Tags);
            var common = terms.Where(t => selected.Contains(t) || booked.Contains(t)).ToArray();
            return new { Event = e, Common = common, Score = 2 * terms.Count(selected.Contains) + terms.Count(booked.Contains) };
        }).Where(e => e.Score > 0).OrderByDescending(e => e.Score).Take(12).ToList();
        var reasons = ranked.Take(3).SelectMany(x => x.Common).Distinct()
            .Select(t => Catalog.Interests.FirstOrDefault(i => Text.Fold(i) == t))
            .OfType<string>().Take(3).ToArray();
        return new(ranked.Select(x => x.Event).ToList(), available.Take(3).ToList(), reasons);
    }

    private static HashSet<string> Tags(string? value) =>
        (value ?? "").Replace("#", " ").Split([' ', ',', ';'], StringSplitOptions.RemoveEmptyEntries)
            .Select(Catalog.Topic).ToHashSet();

    public static int PriceFrom(Event e) => e.Tiers.Count == 0 ? 0 : e.Tiers.Min(t => t.Price);
    public static int Left(Event e) => e.Tiers.Sum(t => t.Available);
    public static int Capacity(Event e) => e.Tiers.Sum(t => t.Capacity);

    public static EventDto ToDto(Event e) => new(
        e.Id, e.Title, e.Category, e.Venue, e.District, e.City, e.Organizer?.OrganizationName ?? e.Organizer?.FullName ?? "", e.AgeLimit,
        e.StartsAt, e.StartsAt.ToString("yyyy-MM-dd"), e.StartsAt.ToString("HH:mm"), e.DoorsAt.ToString("HH:mm"),
        Ui.ShortDate(e.StartsAt), Ui.LongDate(e.StartsAt), e.StartsAt.Day.ToString(), Ui.MonthShortUpper(e.StartsAt),
        PriceFrom(e), Left(e), Capacity(e), e.CoverImage, $"/etkinlik/{e.Id}", e.Description, e.Tags,
        e.Tiers.OrderBy(t => t.SortOrder).Select(t => new TierDto(t.Id, t.Name, t.Description, t.Price, t.Available, t.Capacity)).ToList());
}
