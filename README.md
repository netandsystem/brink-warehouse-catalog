# Catálogo de despacho de Herramientas Brink

PWA interna para consulta de almacén y despacho, con edición de ubicaciones para supervisores. Conserva el diseño de lista densa del prototipo y abre directamente en el catálogo, con búsqueda por código o descripción y zoom en las fotos.

## Estructura del repositorio

```text
Program.cs                         Arranque, servicios y rutas de la aplicación
Brink.WarehouseCatalog.csproj       Proyecto ASP.NET Core
Features/
  Catalog/                         Consulta de productos y existencias en Saint
  Locations/                       Consulta, edición masiva e historial de ubicaciones
  Supervisors/                     Acceso, sesiones y comandos de supervisión
Infrastructure/
  Images/                          Lectura y resolución de imágenes
  Persistence/                     Contexto EF Core de la base local
    Migrations/                    Migraciones SQL Server y snapshot del modelo
wwwroot/
  index.html                       Entrada del catálogo
  supervisor.html                  Entrada del panel de supervisión
  supervisor/                      Estilos y scripts del panel
  icons/                           Iconos de la PWA
  manifest.webmanifest, sw.js       Manifiesto y service worker
tests/Brink.WarehouseCatalog.Tests/
  Catalog/, Images/, Locations/    Pruebas de cada función
  Persistence/, Supervisors/       Pruebas de migraciones y acceso
  Fixtures/                        Esquema y datos SQL de prueba
docs/                              Deudas técnicas y propuesta de seguridad
.github/workflows/                 Validación y publicación
Dockerfile, compose.images-test.yml  Imagen y prueba del volumen de imágenes
Properties/                        Perfiles de ejecución local
```

Ejecuta los comandos de desarrollo, pruebas y migraciones desde la raíz. El punto de entrada y el proyecto principal están en la raíz. Las migraciones nuevas de `WarehouseDb` van en `Infrastructure/Persistence/Migrations`.

## Datos

El servidor ASP.NET Core consulta Saint en cada búsqueda. Toma el código, `Descrip` y `Descrip2` de `dbo.SAPROD`, la existencia de `dbo.SAEXIS.Existen` para el depósito `01` y las cantidades por empaque y bulto de `dbo.SAPROD_01.Cant` y `CantB`. La búsqueda incluye ambas descripciones. El empaque tiene valor predeterminado y mínimo de 1. Para un bulto sin dato se muestra `—`. El catálogo muestra productos activos, conserva cantidades negativas y fraccionarias, y muestra cero cuando el producto activo carece de fila en ese depósito.

El job `warehouse-catalog-images` en `brink-workflows` lee el mapa SKU → archivo de NopCommerce cada hora. Guarda en el volumen compartido los archivos que faltan y publica el mapa a las fotos que ya están disponibles. ASP.NET Core sirve esas fotos desde el mismo origen de la PWA.


## Ubicaciones y supervisores

La aplicación guarda una ubicación por SKU del depósito `01`, junto con el historial de cambios, en una base independiente de SQL Server. Saint aporta el catálogo en modo de solo lectura. El equipo de almacén puede consultar desde la LAN. Para editar, los supervisores entran con su cédula y la contraseña compartida. El panel requiere HTTPS por defecto.

Durante el registro inicial, una cédula nueva se habilita al ingresar con la contraseña. La ventana termina cuando se registran 20 cédulas distintas, vence un mes calendario desde la activación o el operador la cierra manualmente. Una baja conserva la cédula y el historial, y el cupo utilizado. Después del cierre, las altas y bajas se manejan en el servidor. La sesión dura hasta 8 horas desde el ingreso y puede cerrarse manualmente. Cambiar la contraseña invalida las sesiones abiertas.

La auditoría registra la cédula declarada, la fecha y los valores anteriores y nuevos. Cualquier persona que conozca la contraseña compartida puede declarar una cédula habilitada. El plan para verificar identidades individuales está en [SEGURIDAD_MEDIANO_PLAZO.md](docs/SEGURIDAD_MEDIANO_PLAZO.md).

### Preparar SQL Server

1. Crear una base vacía `BrinkWarehouseCatalog` en el SQL Server local y preparar una cuenta de despliegue con permisos para aplicar migraciones. Usar una cuenta de ejecución separada con permisos de datos limitados a esa base.
2. Exponer la cadena de conexión de despliegue como `ConnectionStrings__Warehouse` en la sesión del operador. Instalar `dotnet-ef` 10.0.9 y ejecutar desde la raíz del repositorio:

   ```powershell
   dotnet ef database update --context WarehouseDb
   ```

   Para revisar el SQL del despliegue, usar `dotnet ef migrations script --idempotent --context WarehouseDb`. La aplicación no aplica migraciones al arrancar.
3. Configurar `ConnectionStrings__Warehouse` en el servicio con la cuenta de ejecución. Usar `Connect Timeout=3` en la cadena para que la consulta del catálogo siga respondiendo pronto si el servidor local está inaccesible. El catálogo puede arrancar sin esta variable y muestra que las ubicaciones están temporalmente no disponibles. La edición requiere la conexión.
4. Programar respaldos diarios con una copia fuera del servidor y probar una restauración antes de iniciar el levantamiento. Durante la carga inicial, tomar un respaldo adicional al terminar cada jornada.

### Usar temporalmente HTTP por IP en la LAN

Para editar desde dispositivos sin DNS, configura `Supervisor__AllowHttp=true` y abre `http://IP_DEL_SERVIDOR/supervisor.html` desde las subredes autorizadas en `Lan__AllowedNetworks`. En un despliegue sin certificado, Kestrel debe escuchar por HTTP. Si usas el Compose de referencia, quita el montaje obligatorio del PFX del despliegue HTTP y configura `ASPNETCORE_URLS=http://+:8080;http://127.0.0.1:8081`, conservando la publicación del puerto HTTP.

Por HTTP, la contraseña y la sesión circulan sin cifrado. Usa esta opción temporal únicamente en una LAN de confianza. Cuando esté habilitado HTTPS, elimina `Supervisor__AllowHttp` y abre el panel mediante el dominio del certificado.

### Habilitar supervisores

Con la migración aplicada, ejecute en el servidor:

```powershell
dotnet Brink.WarehouseCatalog.dll supervisors set-password
dotnet Brink.WarehouseCatalog.dll supervisors list
dotnet Brink.WarehouseCatalog.dll supervisors close-enrollment
dotnet Brink.WarehouseCatalog.dll supervisors add 12345678
dotnet Brink.WarehouseCatalog.dll supervisors disable 12345678
dotnet Brink.WarehouseCatalog.dll supervisors enable 12345678
```

Para Docker Compose, anteponga `docker compose exec app` a esos comandos. `set-password` pide la contraseña sin mostrarla y activa la ventana inicial la primera vez. El cierre manual es definitivo. Use los comandos de alta y baja desde una consola del servidor a la que solo tenga acceso el operador responsable.

En el panel **Editar ubicaciones**, busque por SKU o descripción, filtre los productos sin ubicación y seleccione varias filas para asignarles una misma ubicación. Para asignaciones distintas, pegue cuatro columnas desde Excel en el orden **SKU, pasillo, casilla, nivel**. La vista previa indica qué cambios se aplicarán antes de confirmar.


## Ejecución

- Para desarrollo en Windows, ejecuta `dotnet run --launch-profile "Local Saint"`. El perfil configura `ConnectionStrings__Saint` para EnterpriseAdminDb mediante autenticación integrada de Windows y sirve la aplicación en localhost:5180.
- Para Docker, usa el stack `brink-warehouse-catalog` en `brink-infra`. El stack configura la IP LAN, las subredes autorizadas, el certificado HTTPS y el volumen de imágenes. Los dispositivos deben confiar en el certificado para instalar la PWA.
- `WarehouseImages__Directory` identifica la raíz del volumen con `images-map.json` y la carpeta `images/`. Durante la primera sincronización, los productos se pueden consultar y muestran «Sin foto» hasta que el archivo esté disponible.

## Variables de entorno

### Aplicación

| Variable | Obligatoria | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `ConnectionStrings__Saint` | Sí | — | Cadena de conexión a SQL Server de Saint (requiere lectura en `dbo.SAPROD`, `dbo.SAEXIS` y `dbo.SAPROD_01`). |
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

Ejecuta `dotnet test tests/Brink.WarehouseCatalog.Tests/Brink.WarehouseCatalog.Tests.csproj`. Las pruebas de imágenes no requieren servicios externos. La prueba de integración de Saint se omite salvo que se configure `WAREHOUSE_TEST_SAINT_CONNECTION` apuntando a una base de datos aislada preparada con `tests/Brink.WarehouseCatalog.Tests/Fixtures/saint-fixture.sql`. El fixture crea tablas y datos de prueba y debe ejecutarse únicamente en una base vacía destinada a pruebas.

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
