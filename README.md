# Catálogo de despacho de Herramientas Brink

PWA interna de solo lectura para almacén y despacho. Conserva el diseño de lista densa del prototipo y abre directamente en el catálogo, con búsqueda por código o descripción y zoom en las fotos.

## Datos

El servidor ASP.NET Core consulta Saint en cada búsqueda. Toma el código y la descripción de `dbo.SAPROD` y la cantidad de `dbo.SAEXIS.Existen` para el depósito `01`. El catálogo muestra productos activos, conserva cantidades negativas y fraccionarias, y muestra cero cuando el producto activo carece de fila en ese depósito.

El job `warehouse-catalog-images` en `brink-workflows` lee el mapa SKU → archivo de NopCommerce cada hora. Guarda en el volumen compartido los archivos que faltan y publica el mapa a las fotos que ya están disponibles. ASP.NET Core sirve esas fotos desde el mismo origen de la PWA.

## Ejecución

- Para desarrollo en Windows, ejecuta `dotnet run --launch-profile "Local Saint"`. El perfil configura `ConnectionStrings__Saint` para EnterpriseAdminDb mediante autenticación integrada de Windows y sirve la aplicación en localhost:5180.
- Para Docker, usa el stack `brink-warehouse-catalog` en `brink-infra`. El stack configura la IP LAN, las subredes autorizadas, el certificado HTTPS y el volumen de imágenes. Los dispositivos deben confiar en el certificado para instalar la PWA.
- `WarehouseImages__Directory` identifica la raíz del volumen con `images-map.json` y la carpeta `images/`. Durante la primera sincronización, los productos se pueden consultar y muestran «Sin foto» hasta que el archivo esté disponible.

## Variables de entorno

### Aplicación

| Variable | Obligatoria | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `ConnectionStrings__Saint` | Sí | — | Cadena de conexión a SQL Server de Saint (requiere lectura en `dbo.SAPROD` y `dbo.SAEXIS`). |
| `WarehouseImages__Directory` | No | `warehouse-images` | Ruta (absoluta o relativa al directorio de contenido) con `images-map.json` y la carpeta `images/`. |
| `Lan__AllowedNetworks` | No | `""` | Subredes CIDR autorizadas separadas por comas, además de loopback. Si está vacía, solo se permite loopback. |
| `SENTRY_DSN` | No | — | DSN de Sentry para reportar errores (también acepta `Sentry__Dsn`). |
| `ASPNETCORE_URLS` | No | `http://+:8080;http://127.0.0.1:8081` (en `Dockerfile`) | URLs y puertos de escucha de Kestrel. |
| `ASPNETCORE_ENVIRONMENT` | No | `Production` | Entorno de ASP.NET Core (en `launchSettings.json` se usa `Development`). |
| `ASPNETCORE_Kestrel__Certificates__Default__Path` | No | — | Ruta al certificado PFX cuando Kestrel sirve HTTPS directamente. |
| `ASPNETCORE_Kestrel__Certificates__Default__Password` | No | — | Contraseña del certificado PFX configurado en Kestrel. |
| `Serilog__MinimumLevel__Default` | No | — | Nivel mínimo de logs de Serilog (por ejemplo `Information`, `Warning`). |

### Pruebas y verificación

| Variable | Obligatoria | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `BRINK_WAREHOUSE_IMAGES_DIR` | Sí (en `compose.images-test.yml`) | — | Ruta absoluta en el host de la carpeta temporal montada en `/warehouse-images`. |
| `BRINK_WORKFLOWS_TEST_IMAGE` | No | `brink-workflows:codex-warehouse-smoke` | Imagen usada por el servicio `check` en `compose.images-test.yml`. |
| `WAREHOUSE_TEST_SAINT_CONNECTION` | No | — | Cadena de conexión a una base SQL Server aislada preparada con `saint-fixture.sql`; si no se define, la prueba de integración se omite. |

### Despliegue en `brink-infra`

El stack `brink-warehouse-catalog` en `brink-infra` incluye la plantilla `env.example` con las variables anteriores y las variables de Docker Compose (`BRINK_CATALOG_LAN_IP`, `BRINK_CATALOG_HTTPS_PORT`, `BRINK_CATALOG_CERTIFICATE`, `BRINK_WAREHOUSE_STORAGE_ROOT` y `BRINK_WAREHOUSE_IMAGES_SUBDIR`).

## Prueba del almacenamiento compartido

Construye la imagen de `brink-workflows` con la etiqueta `brink-workflows:codex-warehouse-smoke`, crea una carpeta vacía de prueba y establece su ruta absoluta en `BRINK_WAREHOUSE_IMAGES_DIR`. Ejecuta `docker compose -f compose.images-test.yml up --build --abort-on-container-exit --exit-code-from check`. El servicio de prueba escribe una imagen y verifica que el catálogo la sirva. Al finalizar ejecuta `docker compose -f compose.images-test.yml down`. La carpeta de prueba conserva los archivos generados.

## Pruebas automatizadas

Ejecuta `dotnet test tests/Brink.WarehouseCatalog.Tests/Brink.WarehouseCatalog.Tests.csproj`. Las pruebas de imágenes no requieren servicios externos. La prueba de integración de Saint se omite salvo que se configure `WAREHOUSE_TEST_SAINT_CONNECTION` apuntando a una base de datos aislada preparada con `tests/Brink.WarehouseCatalog.Tests/saint-fixture.sql`. El fixture crea tablas y datos de prueba y debe ejecutarse únicamente en una base vacía destinada a pruebas.

## Observabilidad

Configura `SENTRY_DSN` en el entorno del contenedor para enviar errores a Sentry. Serilog escribe eventos estructurados en la consola.

## Publicación de imagen

Al recibir cambios en `main`, GitHub Actions ejecuta las pruebas y publica la imagen `netandsystem/brink-warehouse-catalog` con las etiquetas de la versión del proyecto, el SHA del commit y `latest`. Después publica la etiqueta Git `v<versión>`. Configura los secretos de GitHub `DOCKERHUB_USERNAME` y `DOCKERHUB_TOKEN` con acceso al repositorio de Docker Hub. Los cambios en `development` y las solicitudes de extracción ejecutan las validaciones.

La variable Catalog__RefreshIntervalSeconds configura la renovación automática de existencias. El valor predeterminado es 30 segundos y admite valores entre 5 y 3600.

### Configuración local por desarrollador

En desarrollo, ASP.NET Core carga automáticamente `appsettings.Development.json`. Este archivo está excluido de Git: cada desarrollador puede crearlo en la raíz del proyecto con su propia configuración, por ejemplo:

```json
{
  "Lan": { "AllowedNetworks": "192.168.1.0/24" },
  "WarehouseImages": { "Directory": "C:\\ruta\\a\\imagenes-de-prueba" }
}
```

Ejecuta `dotnet run --launch-profile "Local Saint"` y utiliza la IP del equipo para acceder desde la LAN. Cambia la subred y la ruta según tu entorno. Las variables de entorno del perfil o de la sesión tienen prioridad sobre este archivo; no guardes contraseñas en él sin protegerlas.
