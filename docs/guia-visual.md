# Guía de estilos del repositorio Brink

## Alcance visual

Diseñar y verificar cada pantalla en **móvil y escritorio, en modo claro y oscuro**. El modo Sistema usa el tema elegido en el dispositivo.

## Cómo escribir los estilos

**Tailwind CSS es la opción principal** para los estilos del frontend. Usar sus utilidades con los tokens del tema y reutilizar componentes compartidos. Añadir un token cuando el uso se repita.

**Usar CSS específico** cuando la regla sea más clara o mantenible en una hoja de estilos, como animaciones con varios pasos, tablas adaptables o distribuciones que dependen del ancho del contenedor. Limitarlo al componente que lo necesita.

**Al migrar una pantalla existente**, conservar sus medidas, colores y estados. Comparar el resultado con el diseño anterior.

## Tipografía

**Inter** para toda la interfaz. Los controles heredan la fuente.

**Cascadia Mono** para los SKU. Usar Inter con cifras tabulares cuando haga falta alinear cantidades.

Cargar `wwwroot/catalog/inter.woff2` y `wwwroot/catalog/cascadia-mono.ttf` localmente. En Tailwind, usar `font-sans` y `font-mono`, respectivamente.

### Jerarquía de textos

La escala orienta los componentes nuevos. Ajustarla según el espacio y el rol del texto.

| Función | Tamaño / interlineado de referencia | Peso |
| --- | --- | --- |
| Título de vista o diálogo | 16 / 20 px | 700 |
| SKU · Cascadia Mono | 16–18 / 24 px | 600 |
| Dato destacado · ubicación o existencias en lista | 13–16 / 17–22 px | 600 |
| Descripción principal · lista compacta | 12.5 / 17.5 px | 700 |
| Texto general · formularios y detalle | 14–15 / 20–21 px | 400–500 |
| Controles y etiquetas de campos | 12.5–14 / 17–20 px | 600–650 |
| Texto secundario · descripciones y etiquetas compactas | 11–12 / 15–16 px | 400–500 |

En la lista, destacar SKU y ubicación y mantener compacta la descripción. En la ficha, los valores de ubicación pueden llegar a 30 px.

## Color

Claro y oscuro comparten los mismos roles de color.

### Paleta general

| Función | Uso | Claro | Oscuro |
| --- | --- | --- | --- |
| Principal | Acción principal, como Guardar | `#CD2117` / `#FFFFFF` | Igual |
| Secundario | Acción alternativa, como Cancelar | `#FFFFFF` / `#19242E` | `#20252A` / `#F0F1F4` |
| Fondo | Base de la pantalla | `#F4F5F6` | `#181C20` |
| Superficie | Tarjetas y diálogos | `#FFFFFF` | `#20252A` |
| Texto principal | Contenido y controles | `#19242E` | `#F0F1F4` |
| Texto secundario | Descripciones y ayudas | `#536170` | `#BFC8CF` |
| Borde | Separación y contorno | `#DFE3E7` | `#41474E` |
| Información | Aviso neutral | `#EDF3F7` / `#183F56` | `#293E4C` / `#D8EDFA` |
| Advertencia | Estado que requiere atención | `#FFFBEB` / `#78350F` | `#332611` / `#FDE68A` |
| Error | Operación fallida o campo inválido | `#FEF2F2` / `#B91C1C` | `#3D1818` / `#FCA5A5` |
| Éxito | Operación completada | `#ECFDF5` / `#047857` | `#0D3325` / `#6EE7B7` |

Los pares se leen **fondo / texto**. Para los avisos, estos tonos son referencias tomadas de colores del catálogo. Completar los bordes y estados de interacción según el componente.

### Colores propios del catálogo

| Función | Claro | Oscuro |
| --- | --- | --- |
| SKU · texto | `#075665` | `#70C1BF` |
| Ubicación · texto / fondo | `#183F56` / `#EDF3F7` | `#D8EDFA` / `#293E4C` |
| Existencias · cantidad habitual | `#385970` | `#AACADC` |
| Existencias · cantidad en agotado | `#AF231B` | `#FF9387` |
| VTA/EMP · texto / fondo | `#684500` / `#FFF0BD` | `#FDE68A` / `#4A3510` |

- **Marca y acciones.** Mantener el gradiente del encabezado `#CD2117` → `#A81911`. Separar los tokens de marca, acción principal y error.
- **Estados.** Revisar el contraste entre texto y fondo y mantener visible el foco de teclado. Acompañar el color con texto, signo o icono.

## Espaciado, bordes y radios

- **Espaciado:** 4 y 8 px entre elementos relacionados, 12 y 16 px dentro de un bloque y 24 px entre secciones.
- **Bordes:** 1 px con el color de borde del tema. Usar un contorno de 2 px para el foco de teclado.
- **Radios:** 8 px para controles, 10 px para listas y tarjetas, 16 px para diálogos y radio completo para etiquetas tipo cápsula.

Usar primero estos valores. Conservar los ajustes locales que sostienen el diseño actual, como los 6 px entre valores de ubicación y los 14 px del diálogo de supervisión. Añadir un valor al tema cuando resuelva una necesidad que se repite.

## Botones

- **Principal.** Para completar la tarea. Fondo rojo principal, texto blanco y borde rojo de 1 px. Al pasar el puntero, oscurecer el fondo.
- **Secundario.** Para una alternativa visible. Fondo de superficie, texto principal y borde neutro de 1 px. Al pasar el puntero, usar el fondo del tema para distinguirlo de la superficie.
- **Discreto.** Para acciones auxiliares. Fondo transparente, sin borde y con texto secundario. Si solo muestra un icono, darle un nombre accesible.
- **Destructivo.** Nombrar lo que se eliminará y usar el color de peligro para señalarlo. Puede partir de una variante discreta cuando el cambio se confirma en otro paso.

**Medidas de referencia.** Botones principales y secundarios de 38 px de alto mínimo, radio de 8 px y texto de 13 px, peso 650. Mostrar el foco de teclado. Al deshabilitar, usar el aspecto atenuado actual (50 % de opacidad). Mientras se ejecuta una acción, indicar el progreso y evitar envíos repetidos.

## Campos de formulario

- **Etiqueta.** Visible y asociada al control, en texto principal de 12,5 px y peso 600 como referencia. Dejar unos 5 px hasta el campo e indicar si es obligatorio.
- **Ayuda.** Usar texto secundario junto al control cuando haga falta explicar el formato o los valores admitidos.
- **Error.** Mostrar debajo del campo un mensaje en color de error que indique cómo corregirlo. Tomar como referencia 12,5 px y peso 600.

**Campo y estados.** Fondo neutro del tema, texto principal de 14 px, borde neutro de 1 px, radio de 8 px y altura mínima de 40 px como referencia. Mostrar un contorno de foco de 2 px. Atenuar los campos deshabilitados y mantener legibles los valores de solo lectura.

## Diálogos y avisos

- **Diálogo.** Usarlo cuando una tarea requiera atención antes de volver a la vista, como editar o confirmar una acción difícil de revertir. Centrarlo sobre un fondo atenuado, con título, contenido y acciones claras. La ficha actual usa radio de **16 px** y desenfoque de **6 px**. Los diálogos de supervisión usan **14 px** y **4 px**.
- **Aviso en pantalla.** Usarlo cuando el mensaje deba seguir visible mientras se trabaja. Colocarlo cerca de lo que afecta, con fondo suave, borde de **1 px** y radio de referencia de **10 px**. Usar el color que corresponda al mensaje, como el ámbar del aviso de sesión vencida.
- **Confirmación breve.** Usarla para informar el resultado de una acción sin interrumpir la tarea. Tomar como referencia el aviso inferior del editor, con superficie del tema y borde neutro. Si incluye **Deshacer**, la acción debe permanecer disponible mientras se pueda utilizar.

## Tablas

- **Superficie y encabezado.** Usar la superficie del tema para el cuerpo y un fondo neutro ligeramente distinto para el encabezado. Los títulos de columna usan texto secundario de **12–13 px** con peso medio o seminegrita. El catálogo ya usa **10 px** de radio en su contenedor.
- **Filas y celdas.** Separar las filas con un borde neutro de **1 px**. Como referencia, el catálogo usa **16 px** de relleno y movimientos **12 px verticales y 14 px horizontales**. El historial es más compacto. Alinear texto a la izquierda y cantidades a la derecha. Permitir varias líneas en las descripciones.
- **Interacción y móvil.** Dar a las filas interactivas un cambio de fondo al pasar el puntero y un foco visible con teclado. Tomar la fila compacta del catálogo como referencia móvil. Usar desplazamiento horizontal si comparar columnas lado a lado es indispensable.
