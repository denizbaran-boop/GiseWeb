using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Gise.Web.Data.Migrations
{
    /// <inheritdoc />
    public partial class CheckoutAndEventDetails : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "UnitTaxKurus",
                table: "OrderItems",
                type: "INTEGER",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "Artist",
                table: "Events",
                type: "TEXT",
                maxLength: 60,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "RefundWindowHours",
                table: "Events",
                type: "INTEGER",
                nullable: false,
                defaultValue: 48);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "UnitTaxKurus",
                table: "OrderItems");

            migrationBuilder.DropColumn(
                name: "Artist",
                table: "Events");

            migrationBuilder.DropColumn(
                name: "RefundWindowHours",
                table: "Events");
        }
    }
}
