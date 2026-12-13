FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Brink.WarehouseCatalog.csproj .
RUN dotnet restore
COPY Program.cs SaintCatalog.cs WarehouseImages.cs ./
COPY wwwroot/ ./wwwroot/
RUN dotnet publish --configuration Release --no-restore --output /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /out .
USER $APP_UID
ENTRYPOINT ["dotnet", "Brink.WarehouseCatalog.dll"]
