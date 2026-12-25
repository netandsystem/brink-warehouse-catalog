using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Brink.WarehouseCatalog.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddLocationWarehouse : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Warehouse",
                table: "ProductLocations",
                type: "nvarchar(32)",
                maxLength: 32,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AfterWarehouse",
                table: "LocationChanges",
                type: "nvarchar(32)",
                maxLength: 32,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "BeforeWarehouse",
                table: "LocationChanges",
                type: "nvarchar(32)",
                maxLength: 32,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Warehouse",
                table: "ProductLocations");

            migrationBuilder.DropColumn(
                name: "AfterWarehouse",
                table: "LocationChanges");

            migrationBuilder.DropColumn(
                name: "BeforeWarehouse",
                table: "LocationChanges");
        }
    }
}
