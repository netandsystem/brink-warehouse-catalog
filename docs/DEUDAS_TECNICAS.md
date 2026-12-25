# Deudas técnicas

## 1. Agregar `<link rel="icon">` en `wwwroot/index.html`

- **Pendiente:** Agregar la siguiente etiqueta dentro de `<head>` en `wwwroot/index.html`:
  ```html
  <link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />
  ```
- **Contexto:** Actualmente `<head>` solo incluye `<link rel="manifest" ...>` y `<link rel="apple-touch-icon" ...>`. Cuando se crea un acceso directo simple por HTTP (sin instalar la PWA completa por HTTPS), algunos navegadores ignoran el `manifest.webmanifest` y generan un ícono genérico al no encontrar `<link rel="icon">`.

## 2. Configurar DNS local en la empresa para `catalogo.herramientasbrink.com`

- **Pendiente:** Evaluar y configurar resolución DNS interna (`catalogo.herramientasbrink.com` → IP LAN de `serveapp`) en el balanceador de la empresa o mediante un DNS local en `serveapp` configurado en el DHCP del balanceador.
- **Contexto:** El registro `A` actual vive en el DNS público de GoDaddy. Si los dispositivos del personal en almacén usan una red Wi-Fi sin salida a internet, no podrán resolver el subdominio contra GoDaddy y no podrán usar HTTPS con el certificado público (necesario para instalar la app como PWA completa).

## 3. Renovación del certificado SSL cada 90 días (si se mantiene como PWA con HTTPS)

- **Pendiente:** Automatizar la renovación del certificado de Let's Encrypt para `catalogo.herramientasbrink.com` (por ejemplo mediante API DNS-01 con GoDaddy/`acme.sh` o delegando los nameservers a Cloudflare DNS gratis + script que regenere `/etc/brink/tls/catalog.pfx` y reinicie el contenedor), o en su defecto renovar manualmente con `certbot --manual` antes de cada vencimiento.
- **Contexto:** Si se mantiene el acceso por HTTPS con dominio para soportar instalación PWA y DNS local, el certificado de Let's Encrypt vence cada 90 días y dejará de validar si no se renueva a tiempo. Alternativamente, si se opta por usar solo HTTP en LAN (`http://192.168.0.20`), esta deuda desaparece.

## 4. Reducir ruido en logs de `/health` y consultas SQL ejecutadas

- **Pendiente:** Ajustar los niveles de logging en Serilog/ASP.NET Core/EF Core (por ejemplo, filtrar el endpoint `/health` o subir `Microsoft.AspNetCore.Routing`/`Microsoft.AspNetCore.Hosting.Diagnostics`, y establecer `Microsoft.EntityFrameworkCore.Database.Command` en `Warning` en producción) para evitar imprimir cada healthcheck periódico y cada sentencia SQL ejecutada.
- **Contexto:** Actualmente el contenedor imprime múltiples líneas por cada petición a `GET /health` (cada 30 segundos desde `127.0.0.1:8081`) y los logs de comandos SQL ejecutados. Esto genera ruido innecesario y dificulta localizar rápidamente eventos relevantes y errores reales (como rechazos `403` o fallos de base de datos) en los logs del contenedor.
