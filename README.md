# Catálogo de despacho de Herramientas Brink

PWA interna de solo lectura para almacén y despacho. Conserva el diseño de lista densa del prototipo y abre directamente en el catálogo, con búsqueda por código o descripción y zoom en las fotos.

## Datos

El servidor ASP.NET Core consulta Saint en cada búsqueda. Toma el código y la descripción de `dbo.SAPROD` y la cantidad de `dbo.SAEXIS.Existen` para el depósito `01`. El catálogo muestra productos activos, conserva cantidades negativas y fraccionarias, y muestra cero cuando el producto activo carece de fila en ese depósito.

El job `warehouse-catalog-images` en `brink-workflows` lee el mapa SKU → archivo de NopCommerce cada hora. Guarda en el volumen compartido los archivos que faltan y publica el mapa a las fotos que ya están disponibles. ASP.NET Core sirve esas fotos desde el mismo origen de la PWA.

## Ejecución

- Para desarrollo en Windows, ejecuta `dotnet run --launch-profile "Local Saint"`. El perfil configura `ConnectionStrings__Saint` para EnterpriseAdminDb mediante autenticación integrada de Windows y sirve la aplicación en localhost:5180.
- Para Docker, usa el stack `brink-warehouse-catalog` en `brink-infra`. El stack configura la IP LAN, las subredes autorizadas, el certificado HTTPS y el volumen de imágenes. Los dispositivos deben confiar en el certificado para instalar la PWA.
- `WarehouseImages__Directory` identifica la raíz del volumen con `images-map.json` y la carpeta `images/`. Durante la primera sincronización, los productos se pueden consultar y muestran «Sin foto» hasta que el archivo esté disponible.

## Prueba del almacenamiento compartido

Construye la imagen de `brink-workflows` con la etiqueta `brink-workflows:codex-warehouse-smoke`, crea una carpeta vacía de prueba y establece su ruta absoluta en `BRINK_WAREHOUSE_IMAGES_DIR`. Ejecuta `docker compose -f compose.images-test.yml up --build --abort-on-container-exit --exit-code-from check`. El servicio de prueba escribe una imagen y verifica que el catálogo la sirva. Al finalizar ejecuta `docker compose -f compose.images-test.yml down`. La carpeta de prueba conserva los archivos generados.

## Pruebas automatizadas

Ejecuta `dotnet test tests/Brink.WarehouseCatalog.Tests/Brink.WarehouseCatalog.Tests.csproj`. Las pruebas de imágenes no requieren servicios externos. La prueba de integración de Saint se omite salvo que se configure `WAREHOUSE_TEST_SAINT_CONNECTION` apuntando a una base de datos aislada preparada con `tests/Brink.WarehouseCatalog.Tests/saint-fixture.sql`. El fixture crea tablas y datos de prueba y debe ejecutarse únicamente en una base vacía destinada a pruebas.

## Observabilidad

Configura `SENTRY_DSN` en el entorno del contenedor para enviar errores a Sentry. Serilog escribe eventos estructurados en la consola.

## Publicación de imagen

Al recibir cambios en `main`, GitHub Actions ejecuta las pruebas y publica la imagen `netandsystem/brink-warehouse-catalog` con las etiquetas del SHA del commit y `latest`. Configura los secretos de GitHub `DOCKERHUB_USERNAME` y `DOCKERHUB_TOKEN` con acceso al repositorio de Docker Hub. Los cambios en `development` y las solicitudes de extracción ejecutan las validaciones.
