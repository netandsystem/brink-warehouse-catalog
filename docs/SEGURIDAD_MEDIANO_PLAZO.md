# Control de acceso a mediano plazo

Propuesta para implementar a mediano plazo en brink-warehouse-catalog. El personal de almacén consulta productos y ubicaciones en la LAN. Cada supervisor autorizado puede modificar las ubicaciones del depósito 01.

# Cuentas y acceso

Cada supervisor tiene una cuenta individual con su nombre y un usuario corto, por ejemplo `maria.perez`. La aplicación registra quién modifica cada ubicación. El ingreso habitual se realiza con una passkey mediante la huella, el rostro o el PIN del dispositivo. Como alternativa, el supervisor puede ingresar con su usuario y contraseña individual.

# Alta de un supervisor

1. Una persona autorizada crea la cuenta del supervisor y genera un código temporal vinculado a ella.

2. El supervisor recibe el código por un canal apropiado y lo introduce en la aplicación.

3. Elige su contraseña de respaldo y registra una passkey en su dispositivo.

4. A partir de entonces, puede entrar con la passkey o con su usuario y contraseña.

El código debe vencer, poder utilizarse una sola vez y tener un límite de intentos. Su generación debe estar disponible únicamente para operadores autorizados. Un empleado autorizado o un LLM mediante una herramienta autorizada podría solicitarla.

# Recuperación y baja

Si el supervisor olvida la contraseña o pierde acceso a su passkey, una persona autorizada verifica su identidad y genera un nuevo código de recuperación. Si pierde un dispositivo, se revoca la passkey correspondiente. Al dar de baja a un supervisor, se desactiva su cuenta y se invalidan sus sesiones abiertas.

# Requisitos para la implementación

- Mantener la consulta del catálogo accesible al personal de la LAN y exigir autorización en el servidor para modificar ubicaciones.

- Usar HTTPS y un dominio estable accesible desde la LAN. Comprobar el registro y el acceso con passkeys en los teléfonos, navegadores y PWA que use el almacén.

- Utilizar ASP.NET Core Identity y guardar las cuentas en la base SQL Server propia del catálogo. Aplicar migraciones y respaldos para esa base.

- Registrar cada cambio de ubicación con el supervisor, la fecha y los valores anteriores y nuevos.

- Definir la duración de las sesiones y el procedimiento operativo para que las personas autorizadas creen, recuperen y desactiven cuentas.

El uso de SMS queda como opción futura. El acceso habitual y el proceso de activación presencial propuestos no requieren un proveedor de SMS.

[Propuesta acordada en Pages](https://chatgpt.com/space/page_6f7dd41035fc819196dd33c914f7ea77)
