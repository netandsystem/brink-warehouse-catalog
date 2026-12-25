FROM node:24-bookworm-slim AS frontend
WORKDIR /src/Frontend
RUN npm install --global pnpm@11.25.0
COPY Frontend/package.json Frontend/pnpm-lock.yaml Frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY Frontend/ ./
COPY wwwroot/ /src/wwwroot/
RUN pnpm build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Brink.WarehouseCatalog.csproj .
RUN dotnet restore
COPY Program.cs ./
COPY Features/ ./Features/
COPY Infrastructure/ ./Infrastructure/
COPY wwwroot/ ./wwwroot/
COPY --from=frontend /src/Frontend/dist/ ./wwwroot/
RUN dotnet publish --configuration Release --no-restore --output /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
ENV ASPNETCORE_URLS="http://+:8080;http://127.0.0.1:8081"
COPY --from=build /out .
USER $APP_UID
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD curl --fail --silent http://127.0.0.1:8081/health > /dev/null || exit 1
ENTRYPOINT ["dotnet", "Brink.WarehouseCatalog.dll"]
