using Gise.Web.Helpers;
using Gise.Web.Models;
using QuestPDF.Fluent;
using QuestPDF.Helpers;

namespace Gise.Web.Services;

public static class TicketPdf
{
    public static byte[] Render(Ticket ticket, string? qrSvg)
    {
        var order = ticket.Order!;
        var ev = order.Event!;
        var status = ticket.Status switch
        {
            TicketStatus.Cancelled => "İptal edildi",
            TicketStatus.Redeemed => "Kullanıldı",
            _ => "Düzenlendi"
        };

        return Document.Create(document =>
        {
            document.Page(page =>
            {
                page.Size(PageSizes.A5);
                page.Margin(32);
                page.DefaultTextStyle(style => style.FontFamily("Lato").FontSize(12));
                page.Content().Column(content =>
                {
                    content.Spacing(10);
                    content.Item().Text("Gişe Web · Etkinlik Bileti").SemiBold();
                    content.Item().Text(ev.Title).Bold().FontSize(22);
                    if (ev.Artist is { } artist) content.Item().Text($"Sanatçı: {artist}");
                    content.Item().Text($"{Ui.LongDate(ev.StartsAt)} · {ev.StartsAt:HH:mm}");
                    content.Item().Text($"{ev.Venue}, {ev.District}");
                    content.Item().Text($"Bilet türü: {ticket.Tier!.Name}");
                    content.Item().Text($"Durum: {status}");
                    if (qrSvg is not null) content.Item().AlignCenter().Width(136).Svg(qrSvg);
                    content.Item().Text($"Bilet kodu: {ticket.Code}").SemiBold();
                    content.Item().Text($"Sipariş: {order.Code}");
                });
            });
        }).GeneratePdf();
    }
}
