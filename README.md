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
Frontend/                          React, TypeScript, Vite, Tailwind y shadcn/ui
  src/catalog/, src/supervisor/     Catálogo y edición de ubicaciones
  src/components/ui/               Componentes reutilizables
  src/styles/                      Estilos y tema de Brink
wwwroot/                           Recursos estáticos y salida compilada
  catalog/, supervisor/            Fuentes y plantilla Excel
  icons/, manifest.webmanifest     Iconos y manifiesto de la PWA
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

El servidor ASP.NET Core consulta Saint en cada búsqueda. Toma el código, `Descrip` y `Descrip2` de `dbo.SAPROD`, la existencia de `dbo.SAEXIS.Existen` para el depósito `01` y las cantidades por empaque y bulto de `dbo.SAPROD_01.Cant` y `CantB`. El indicador `SAPROD_01.disponible` señala si la venta debe hacerse en múltiplos del empaque. La búsqueda incluye ambas descripciones. El empaque tiene valor predeterminado y mínimo de 1. Para un bulto sin dato se muestra `—`. El catálogo muestra productos activos, conserva cantidades negativas y fraccionarias, y muestra cero cuando el producto activo carece de fila en ese depósito.

El job `warehouse-catalog-images` en `brink-workflows` lee el mapa SKU → archivo de NopCommerce cada hora. Guarda en el volumen compartido los archivos que faltan y publica el mapa a las fotos que ya están disponibles. ASP.NET Core sirve esas fotos desde el mismo origen de la PWA.


## Ubicaciones y supervisores

La aplicación guarda una ubicación por SKU del depósito `01`, junto con el historial de cambios, en una base independiente de SQL Server. Saint aporta el catálogo en modo de solo lectura. El equipo de almacén puede consultar desde la LAN. Para editar, los supervisores entran con su cédula y la contraseña compartida. El panel requiere HTTPS por defecto.

Durante el registro inicial, una cédula nueva se habilita al ingresar con la contraseña. La ventana termina cuando se registran 20 cédulas distintas, vence un mes calendario desde la activación o el operador la cierra manualmente. Una baja conserva la cédula y el historial, y el cupo utilizado. Después del cierre, las altas y bajas se manejan en el servidor. La sesión normal dura hasta 8 horas desde el ingreso y vence tras 30 minutos sin actividad de supervisión. El catálogo avisa un minuto antes y conserva los borradores abiertos en la pestaña. La opción «Mantener mi sesión en este equipo» conserva la sesión hasta 30 días sin aplicar el límite por inactividad. Puedes cerrar la sesión manualmente en cualquier momento. Cambiar la contraseña invalida las sesiones abiertas.

Consulta el [modelo de la base de datos](docs/BASE_DE_DATOS.md) para ver las tablas, sus campos y el diagrama ER.

La auditoría registra la cédula declarada, la fecha y los valores anteriores y nuevos. Cualquier persona que conozca la contraseña compartida puede declarar una cédula habilitada. El plan para verificar identidades individuales está en [SEGURIDAD_MEDIANO_PLAZO.md](docs/SEGURIDAD_MEDIANO_PLAZO.md).

### Preparar SQL Server

1. Crear la base `BrinkWarehouseCatalog` en el SQL Server local y configurar `ConnectionStrings__Warehouse` con una cuenta de ejecución con permisos de lectura y escritura de datos. Usar `Connect Timeout=3` para limitar el tiempo de espera si SQL Server está inaccesible.
2. Configurar `ConnectionStrings__WarehouseMigrations` con una cuenta que tenga permisos para aplicar cambios de esquema **en esa misma base**. Si se omite, se usa la conexión de `Warehouse`, que necesitará esos permisos.
3. Al iniciar el servicio o un comando de supervisores, EF Core aplica las migraciones pendientes antes de continuar. Si falla una migración, el proceso termina con error. Si no se configura `Warehouse`, el catálogo funciona con las ubicaciones temporalmente no disponibles.
4. Programar respaldos diarios con una copia fuera del servidor y probar una restauración antes de iniciar el levantamiento. Durante la carga inicial, tomar un respaldo adicional al terminar cada jornada.

La conexión de migraciones y la conexión de ejecución deben apuntar a la misma base. En producción, suministra ambas mediante el mecanismo de secretos del servidor.
### Usar temporalmente HTTP por IP en la LAN

Para editar desde dispositivos sin DNS, configura `Supervisor__AllowHttp=true` y abre `http://IP_DEL_SERVIDOR/supervisor.html` desde las subredes autorizadas en `Lan__AllowedNetworks`. En un despliegue sin certificado, Kestrel debe escuchar por HTTP. Si usas el Compose de referencia, quita el montaje obligatorio del PFX del despliegue HTTP y configura `ASPNETCORE_URLS=http://+:8080;http://127.0.0.1:8081`, conservando la publicación del puerto HTTP.

Por HTTP, la contraseña y la sesión circulan sin cifrado. Usa esta opción temporal únicamente en una LAN de confianza. Cuando esté habilitado HTTPS, elimina `Supervisor__AllowHttp` y abre el panel mediante el dominio del certificado.

### Comandos de supervisores

Ejecuta estos comandos desde la raíz del repositorio en PowerShell. El perfil `Local Saint` carga la configuración local de desarrollo, incluida la conexión a la base de ubicaciones.

| Comando | Función |
| --- | --- |
| `dotnet run --launch-profile "Local Saint" -- supervisors help` | Muestra la ayuda de los comandos. |
| `dotnet run --launch-profile "Local Saint" -- supervisors set-password` | Establece o cambia la contraseña compartida. La pide dos veces sin mostrarla y requiere al menos 12 caracteres. Cambiarla invalida las sesiones abiertas. |
| `dotnet run --launch-profile "Local Saint" -- supervisors list` | Lista las cédulas registradas y su estado. |
| `dotnet run --launch-profile "Local Saint" -- supervisors add 12345678` | Registra y habilita manualmente una cédula nueva. Sustituye el número por la cédula correspondiente. |
| `dotnet run --launch-profile "Local Saint" -- supervisors disable 12345678` | Deshabilita una cédula registrada e invalida sus sesiones. |
| `dotnet run --launch-profile "Local Saint" -- supervisors enable 12345678` | Vuelve a habilitar una cédula deshabilitada. |
| `dotnet run --launch-profile "Local Saint" -- supervisors close-enrollment` | Cierra definitivamente el registro automático inicial. Las altas posteriores se hacen con `add`. |

Al establecer la contraseña por primera vez comienza la ventana de registro automático. Una cédula nueva puede registrarse al iniciar sesión con esa contraseña hasta completar 20 cédulas distintas o un mes calendario, lo que ocurra primero. El cierre manual termina esa ventana antes. Cambiar la contraseña no la reinicia. El límite cuenta las cédulas deshabilitadas y las agregadas manualmente.

Para administrar un contenedor Docker Compose en ejecución, usa `docker compose exec` desde la carpeta del stack. Por ejemplo:

```bash
docker compose exec app dotnet Brink.WarehouseCatalog.dll supervisors help
docker compose exec app dotnet Brink.WarehouseCatalog.dll supervisors set-password
docker compose exec app dotnet Brink.WarehouseCatalog.dll supervisors list
docker compose exec app dotnet Brink.WarehouseCatalog.dll supervisors add 12345678
docker compose exec app dotnet Brink.WarehouseCatalog.dll supervisors disable 12345678
docker compose exec app dotnet Brink.WarehouseCatalog.dll supervisors enable 12345678
docker compose exec app dotnet Brink.WarehouseCatalog.dll supervisors close-enrollment
```

`set-password` necesita una terminal interactiva. Los comandos utilizan la conexión de ubicaciones configurada para el entorno y aplican primero las migraciones pendientes. Ejecuta las operaciones administrativas desde una consola accesible al operador responsable.

En **Editar ubicaciones**, busque por SKU o descripción. Toque un producto, edite almacén, estante, casilla y nivel y pulse **Guardar**. Complete los cuatro campos para guardar una ubicación. Para quitarla, pulse **Quitar ubicación** y guarde.

- **Edición masiva** permite seleccionar productos en varias páginas y asignarles valores comunes. Los campos vacíos conservan su valor para cada producto.
- **Importar Excel** acepta un archivo `.xlsx` de hasta 3 MB o filas pegadas desde Excel. Descargue la plantilla y use la primera hoja con el encabezado **SKU** y al menos uno de **Almacén, Estante, Casilla, Nivel**, en cualquier orden. Use almacén 1, 2, 3 o 5, estante A, B o C y casilla y nivel 1 a 50. Complete al menos un campo de ubicación por SKU. Los campos vacíos conservan su valor actual. Cada lote admite hasta 10000 SKU distintos. Los SKU no encontrados se muestran en una advertencia y se omiten; los demás pueden importarse. Corrija los demás errores indicados antes de pulsar **Importar**.
- **Deshacer** revierte el último guardado de la página mientras siga abierta. El guardado y su reversión quedan en el historial. Si otro supervisor modificó alguna de esas ubicaciones después del guardado, se rechaza la reversión completa.


## Ejecución

Para ejecutar en Windows, instala Node 24 y pnpm 11.25.0. Desde la raíz del repositorio:

```powershell
pnpm --dir Frontend install --frozen-lockfile
pnpm --dir Frontend build
dotnet run --launch-profile "Local Saint"
```

Abre `http://localhost:5180`. El perfil usa autenticación integrada de Windows para EnterpriseAdminDb. `build` genera el frontend y el service worker en `Frontend/dist`, desde donde ASP.NET los sirve en desarrollo. Repite el comando después de editar el frontend. Para editar con recarga automática, ejecuta `pnpm --dir Frontend dev` en otra terminal con ASP.NET en ejecución y abre la URL de Vite. Configura `BRINK_API_URL` si la API escucha en otro puerto. La PWA se prueba usando la compilación servida por ASP.NET.

Docker compila el frontend y publica los archivos dentro de la misma imagen de ASP.NET Core.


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

### Contraseña para pruebas

```  
22W664PGwzOy
```
### Despliegue en `brink-infra`

El stack `brink-warehouse-catalog` en `brink-infra` incluye la plantilla `env.example` con las variables anteriores y las variables de Docker Compose (`BRINK_CATALOG_LAN_IP`, `BRINK_CATALOG_HTTPS_PORT`, `BRINK_CATALOG_CERTIFICATE`, `BRINK_WAREHOUSE_STORAGE_ROOT` y `BRINK_WAREHOUSE_IMAGES_SUBDIR`).

## Prueba del almacenamiento compartido

Construye la imagen de `brink-workflows` con la etiqueta `brink-workflows:codex-warehouse-smoke`, crea una carpeta vacía de prueba y establece su ruta absoluta en `BRINK_WAREHOUSE_IMAGES_DIR`. Ejecuta `docker compose -f compose.images-test.yml up --build --abort-on-container-exit --exit-code-from check`. El servicio de prueba escribe una imagen y verifica que el catálogo la sirva. Al finalizar ejecuta `docker compose -f compose.images-test.yml down`. La carpeta de prueba conserva los archivos generados.

## Pruebas automatizadas

Ejecuta las pruebas unitarias del frontend con `pnpm --dir Frontend test`. Cubren, entre otras reglas, los encabezados de Excel, las columnas opcionales y el límite de filas.

Con Docker en modo de contenedores Linux, ejecuta:

```powershell
dotnet test tests/Brink.WarehouseCatalog.Tests/Brink.WarehouseCatalog.Tests.csproj
```

Testcontainers inicia un SQL Server 2022 temporal compartido por las pruebas de integración, carga los datos ficticios de Saint desde `Fixtures/saint-fixture.sql` y aplica las migraciones EF Core en una base de ubicaciones separada. Al terminar elimina el contenedor. Las pruebas usan las conexiones del contenedor y funcionan sin cadenas de conexión en `appsettings.Development.json`.

Las pruebas de importación Excel usan Playwright y la aplicación compilada. Antes de ejecutarlas por primera vez, prepara el frontend y Chromium:

```powershell
pnpm --dir Frontend install --frozen-lockfile
pnpm --dir Frontend build
dotnet build tests/Brink.WarehouseCatalog.Tests/Brink.WarehouseCatalog.Tests.csproj --configuration Release
pwsh tests/Brink.WarehouseCatalog.Tests/bin/Release/net10.0/playwright.ps1 install chromium
```

Las pruebas inician la aplicación en un puerto local y utilizan únicamente las bases temporales de Testcontainers.

Para ejecutar la prueba de rendimiento de importación de 10000 productos, prepara el frontend y Chromium como se indica arriba y ejecuta:

```powershell
dotnet test tests/Brink.WarehouseCatalog.Tests/Brink.WarehouseCatalog.Tests.csproj --filter "FullyQualifiedName~ImportsTenThousandProductsWithinOneMinuteAndCanUndo"
```

Para ejecutar solo las pruebas sin Docker, agrega `--filter "Category!=Integration"`. Para ejecutar solo las pruebas con SQL Server, agrega `--filter "Category=Integration"`.

## Observabilidad

Configura `SENTRY_DSN` en el entorno del contenedor para enviar errores a Sentry. Serilog escribe eventos estructurados en la consola.

## Publicación de imagen

Al recibir cambios en `main`, GitHub Actions ejecuta las pruebas y publica la imagen `netandsystem/brink-warehouse-catalog` con las etiquetas de la versión del proyecto, el SHA del commit y `latest`. Después publica la etiqueta Git `v<versión>`. Configura los secretos de GitHub `DOCKERHUB_USERNAME` y `DOCKERHUB_TOKEN` con acceso al repositorio de Docker Hub. Los cambios en `development` y las solicitudes de extracción ejecutan las validaciones.

La variable `Catalog__RefreshIntervalSeconds` configura el intervalo de actualización automática del catálogo. El valor predeterminado es 120 segundos (2 minutos) y admite valores entre 5 y 3600 segundos. Durante la actualización en segundo plano, la pestaña mantiene visibles los últimos resultados, incluso si la consulta falla. Las pestañas ocultas omiten la actualización periódica y consultan al volver a primer plano.

### Configuración local por desarrollador

En desarrollo, ASP.NET Core carga automáticamente `appsettings.Development.json`. Este archivo está excluido de Git: cada desarrollador puede crearlo en la raíz del proyecto con su propia configuración, por ejemplo:

```json
{
  "Lan": { "AllowedNetworks": "192.168.1.0/24" },
  "WarehouseImages": { "Directory": "C:\\ruta\\a\\imagenes-de-prueba" }
}
```

Compila el frontend con `pnpm --dir Frontend build`, ejecuta `dotnet run --launch-profile "Local Saint"` y utiliza la IP del equipo para acceder desde la LAN. Cambia la subred y la ruta según tu entorno. Las variables de entorno del perfil o de la sesión tienen prioridad sobre este archivo; no guardes contraseñas en él sin protegerlas.
Las opciones para almacén, estante, casilla y nivel se configuran en `Frontend/src/lib/location.ts`. Las ubicaciones existentes sin almacén muestran «—»; sus estantes numéricos se conservan hasta que se editen. Al guardar, los cuatro valores deben estar en las listas.
