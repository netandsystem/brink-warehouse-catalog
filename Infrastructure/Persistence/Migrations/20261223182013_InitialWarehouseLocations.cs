using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Brink.WarehouseCatalog.Migrations
{
    /// <inheritdoc />
    public partial class InitialWarehouseLocations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "LocationChanges",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    Sku = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: false),
                    ChangedBy = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    ChangedAtUtc = table.Column<DateTime>(type: "datetime2", nullable: false),
                    BeforeAisle = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    BeforeBin = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    BeforeLevel = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    AfterAisle = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    AfterBin = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    AfterLevel = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LocationChanges", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "ProductLocations",
                columns: table => new
                {
                    Sku = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: false),
                    Aisle = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Bin = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Level = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Version = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ProductLocations", x => x.Sku);
                });

            migrationBuilder.CreateTable(
                name: "SupervisorAudits",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    DeclaredCedula = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    TargetCedula = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    Action = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    OccurredAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", precision: 0, nullable: false),
                    BeforeValue = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    AfterValue = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SupervisorAudits", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Supervisors",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    Cedula = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    IsEnabled = table.Column<bool>(type: "bit", nullable: false),
                    SecurityVersion = table.Column<int>(type: "int", nullable: false),
                    CreatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", precision: 0, nullable: false),
                    UpdatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", precision: 0, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Supervisors", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "SupervisorSettings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    PasswordHash = table.Column<string>(type: "nvarchar(512)", maxLength: 512, nullable: true),
                    EnrollmentActivatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", precision: 0, nullable: true),
                    EnrollmentClosedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", precision: 0, nullable: true),
                    SecurityVersion = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SupervisorSettings", x => x.Id);
                });

            migrationBuilder.InsertData(
                table: "SupervisorSettings",
                columns: new[] { "Id", "EnrollmentActivatedAtUtc", "EnrollmentClosedAtUtc", "PasswordHash", "SecurityVersion" },
                values: new object[] { 1, null, null, null, 0 });

            migrationBuilder.CreateIndex(
                name: "IX_LocationChanges_ChangedAtUtc",
                table: "LocationChanges",
                column: "ChangedAtUtc");

            migrationBuilder.CreateIndex(
                name: "IX_SupervisorAudits_OccurredAtUtc",
                table: "SupervisorAudits",
                column: "OccurredAtUtc");

            migrationBuilder.CreateIndex(
                name: "IX_Supervisors_Cedula",
                table: "Supervisors",
                column: "Cedula",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "LocationChanges");

            migrationBuilder.DropTable(
                name: "ProductLocations");

            migrationBuilder.DropTable(
                name: "SupervisorAudits");

            migrationBuilder.DropTable(
                name: "Supervisors");

            migrationBuilder.DropTable(
                name: "SupervisorSettings");
        }
    }
}
