using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Brink.WarehouseCatalog.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddLocationChangesSkuHistoryIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_LocationChanges_Sku_ChangedAtUtc_Id",
                table: "LocationChanges",
                columns: new[] { "Sku", "ChangedAtUtc", "Id" },
                descending: new[] { false, true, true });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_LocationChanges_Sku_ChangedAtUtc_Id",
                table: "LocationChanges");
        }
    }
}
