using Brink.WarehouseCatalog;
using Xunit;

namespace Brink.WarehouseCatalog.Tests;

public sealed class SaintCatalogFilterTests
{
    [Theory]
    [InlineData("1752-12-31", null)]
    [InlineData(null, "1752-12-31")]
    [InlineData(null, "9999-12-31")]
    public void MovementFiltersRejectDatesThatCannotBeUsedInSql(string? from, string? to)
    {
        Assert.False(SaintCatalog.TryParseMovementFilters(from, to, null, out _, out _, out _, out var error));
        Assert.NotNull(error);
    }

    [Fact]
    public void MovementFiltersAllowTheFirstSqlDate()
    {
        Assert.True(SaintCatalog.TryParseMovementFilters("1753-01-01", "1753-01-01", null,
            out var from, out var toExclusive, out _, out _));
        Assert.Equal(new DateTime(1753, 1, 1), from);
        Assert.Equal(new DateTime(1753, 1, 2), toExclusive);
    }

    [Fact]
    public void ValidatesMovementFiltersAndAllowedOperations()
    {
        Assert.True(SaintCatalog.TryParseMovementFilters("2026-11-01", "2026-11-30", "fac,dev,aju",
            out var from, out var toExclusive, out var ops, out var error));
        Assert.Null(error);
        Assert.Equal(new DateTime(2026, 11, 1), from);
        Assert.Equal(new DateTime(2026, 12, 1), toExclusive);
        Assert.Equal(new[] { "FAC", "DEV", "AJU" }, ops);

        Assert.False(SaintCatalog.TryParseMovementFilters("2026-11-30", "2026-11-01", null, out _, out _, out _, out error));
        Assert.NotNull(error);
        Assert.False(SaintCatalog.TryParseMovementFilters(null, null, "TRA", out _, out _, out _, out error));
        Assert.NotNull(error);
        Assert.False(SaintCatalog.TryParseMovementFilters("mala-fecha", null, null, out _, out _, out _, out error));
        Assert.NotNull(error);
    }
}
