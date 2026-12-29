# Base de datos del catálogo

La aplicación usa una base SQL Server independiente para las ubicaciones del depósito 01 y el acceso de supervisores. La conexión se configura con `ConnectionStrings__Warehouse`. EF Core administra el esquema y aplica las migraciones pendientes al iniciar.

## Diagrama ER

```mermaid
erDiagram
    ProductLocations {
        nvarchar Sku PK
        nvarchar Warehouse "Admite NULL"
        nvarchar Aisle "Admite NULL"
        nvarchar Bin "Admite NULL"
        nvarchar Level "Admite NULL"
        rowversion Version
    }
    LocationChanges {
        bigint Id PK
        nvarchar Sku
        nvarchar ChangedBy
        datetime2 ChangedAtUtc
        nvarchar BeforeWarehouse
        nvarchar BeforeAisle
        nvarchar BeforeBin
        nvarchar BeforeLevel
        nvarchar AfterWarehouse
        nvarchar AfterAisle
        nvarchar AfterBin
        nvarchar AfterLevel
    }
    Supervisors {
        int Id PK
        nvarchar Cedula UK
        bit IsEnabled
        int SecurityVersion
        datetimeoffset CreatedAtUtc
        datetimeoffset UpdatedAtUtc
    }
    SupervisorSettings {
        int Id PK
        nvarchar PasswordHash
        datetimeoffset EnrollmentActivatedAtUtc
        datetimeoffset EnrollmentClosedAtUtc
        int SecurityVersion
    }
    SupervisorAudits {
        bigint Id PK
        nvarchar DeclaredCedula
        nvarchar TargetCedula
        nvarchar Action
        datetimeoffset OccurredAtUtc
        nvarchar BeforeValue
        nvarchar AfterValue
    }
```

El esquema no define claves foráneas entre estas tablas. `LocationChanges.Sku` identifica el producto por su código y `ChangedBy` guarda la cédula declarada. La auditoría se conserva incluso si se elimina la ubicación actual. `SupervisorAudits` registra cédulas declaradas y afectadas como texto.

## Tablas

| Tabla | Función |
| --- | --- |
| `ProductLocations` | Ubicación actual, como máximo una fila por SKU. Los cuatro componentes admiten `NULL`. `Version` permite detectar cambios concurrentes. |
| `LocationChanges` | Historial de cambios por SKU con fecha UTC y valores anteriores y posteriores. Los campos de ubicación admiten `NULL`. |
| `Supervisors` | Cédulas registradas, estado de habilitación y versión de seguridad. `Cedula` tiene un índice único. |
| `SupervisorSettings` | Configuración compartida de acceso, hash de contraseña, ventana de registro y versión de seguridad. La aplicación usa la fila con `Id = 1`. |
| `SupervisorAudits` | Auditoría de acciones de supervisión, sus participantes, fecha y valores anteriores y posteriores. |

EF Core mantiene también `__EFMigrationsHistory` para registrar las migraciones aplicadas. Las migraciones están en `Infrastructure/Persistence/Migrations`. La aplicación combina las ubicaciones con los productos de Saint por SKU en el backend.

Para configurar las conexiones, aplicar migraciones y preparar respaldos, consulta [Preparar SQL Server](../README.md#preparar-sql-server).

