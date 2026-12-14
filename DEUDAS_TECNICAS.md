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
