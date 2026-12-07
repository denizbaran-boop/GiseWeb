using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Gise.Web.Data.Migrations
{
    /// <inheritdoc />
    public partial class DiscoveryPreferencesAndDemoInvoice : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "InterestTags",
                table: "Users",
                type: "TEXT",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "InvoiceAddress",
                table: "Orders",
                type: "TEXT",
                maxLength: 240,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "InvoiceName",
                table: "Orders",
                type: "TEXT",
                maxLength: 100,
                nullable: true);

            // Historical fixtures have identical create/pay/issue timestamps and the demo card.
            // Preserve original amounts on orders placed through checkout.
            migrationBuilder.Sql("""
                UPDATE OrderItems
                SET UnitTaxKurus = CAST(ROUND(UnitPrice * 100.0 / 11.0) AS INTEGER)
                WHERE UnitTaxKurus = 0 AND EXISTS (
                    SELECT 1
                    FROM Orders AS o
                    JOIN Users AS u ON u.Id = o.UserId
                    WHERE o.Id = OrderItems.OrderId
                      AND o.CardLast4 = '4417'
                      AND o.CreatedAt = o.PaidAt
                      AND time(o.PaidAt) = '14:00:00'
                      AND u.Username IN ('elifkaya', 'aysecelik', 'kaanaksoy', 'selinozturk', 'defney')
                      AND EXISTS (SELECT 1 FROM Tickets AS t WHERE t.OrderId = o.Id AND t.IssuedAt = o.PaidAt)
                );
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "InterestTags",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "InvoiceAddress",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "InvoiceName",
                table: "Orders");
        }
    }
}
