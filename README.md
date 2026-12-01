# CyberBox

CyberBox reúne las reservas de boxes con PS5, el cronograma de recepción y los pedidos a confitería. Los precios, el menú inicial y los tres boxes son valores de demostración. Las reservas del prototipo se registran en la propia aplicación.

## Abrir la demo

Descomprime el ZIP y abre `index.html` en tu navegador. El archivo incluye el diseño, los recursos y el código de la demo. Usa cuentas y datos ficticios. Para seguir una reserva o pedido, cierra sesión e inicia sesión con otro perfil en el mismo navegador.

Para mostrar el logo al añadir la demo a la pantalla de inicio del iPhone, publica también `dist/assets/apple-touch-icon.png` junto a la versión web de `index.html`, conservando la ruta. Si ya tenías el acceso directo, quítalo y vuelve a añadir CyberBox desde Safari.

| Perfil | Correo de prueba | Contraseña de prueba |
|---|---|---|
| Administración | admin@cyberbox.example | `CyberAdmin26!` |
| Recepción | recepcion@cyberbox.example | `CyberRecepcion26!` |
| Confitería | confiteria@cyberbox.example | `CyberConfiteria26!` |
| Cliente | cliente@cyberbox.example | `CyberCliente26!` |

## Iniciar CyberBox con PostgreSQL

Necesitas Node.js 24 o posterior y una base PostgreSQL. El usuario de la base debe poder crear las tablas al iniciar.

1. En la carpeta del proyecto, ejecuta `npm ci`.
2. Copia `.env.example` como `.env` y configura `DATABASE_URL` con la URL de conexión de tu base. Guarda la URL en el servidor o en su configuración de secretos.
3. Ejecuta `npm run demo` y abre `http://127.0.0.1:3000`. La consola mostrará «PostgreSQL» si se conectó correctamente. Puedes usar los cuatro accesos de prueba.
4. Usa `npm start` para datos propios. Demo y aplicación mantienen registros separados aunque usen la misma base PostgreSQL.

El servidor guarda cuentas, reservas y pedidos en tablas relacionadas. Los cambios de operación se guardan en una transacción para evitar que dos reservas simultáneas ocupen el mismo turno. `cyberbox_sessions` guarda huellas de sesiones y sus vencimientos, de modo que un reinicio del servidor no cierra las sesiones activas. El esquema está en `db/postgres.sql`.

### Migrar datos de SQLite

Detén el servidor que usa SQLite y configura `DATABASE_URL` antes de iniciar CyberBox con la base nueva. Desde la carpeta del proyecto ejecuta:

```sh
npm run db:migrate
```

El comando lee `data/cyberbox.sqlite`. Para importar la demo, ejecuta `npm run db:migrate -- --demo`. También puedes indicar otro archivo, por ejemplo `npm run db:migrate -- ./respaldo.sqlite`. La migración conserva cuentas, reservas y pedidos, mantiene el archivo SQLite y requiere un destino vacío o idéntico para evitar sobrescribir datos.

### Demo sin PostgreSQL y cuentas de personal

Con `DATABASE_URL` vacío, `npm run demo` usa `data/demo.sqlite` y `npm start` usa `data/cyberbox.sqlite`. El registro web crea cuentas de cliente. Para crear una cuenta de personal, puedes usar Bash:

```bash
read -rsp 'Contraseña del personal: ' cyberbox_password
printf '%s\n' "$cyberbox_password" | npm run staff:create -- admin admin@ejemplo.com "Administración"
unset cyberbox_password
```

Los roles de personal son `admin`, `reception` y `kitchen`. El servidor inicia en la dirección de loopback. Para usar varios dispositivos en una red de prueba, establece `CYBERBOX_HOST=0.0.0.0` y usa la dirección del servidor en esa red. Para acceso por internet, aloja el servidor Node.js con HTTPS y configura `CYBERBOX_SECURE_COOKIE=1` y `CYBERBOX_ORIGIN` con el origen HTTPS. La instalación en Android y iPhone usa esa dirección y la guía «Instalar app».

GitHub Pages sigue sirviendo el HTML de demostración, que usa datos locales en cada navegador. Los datos compartidos se consultan abriendo la dirección del servidor Node.js.

## Dashboard

Al iniciar sesión se abre una vista de página completa con su propia dirección `#panel`. «Volver al sitio» muestra la página principal y conserva la sesión. Desde «Mi cuenta» se vuelve al dashboard.

«Iniciar sesión» y «Crear cuenta» abren una pestaña nueva. El panel se carga en esa misma pestaña después de autenticarte.

### Acceso con Gmail

En Google Cloud crea un cliente OAuth de tipo **Aplicación web**. Registra la URL completa del servidor seguida de `/api/google/callback` como URI de redirección autorizada, por ejemplo `https://tu-dominio.example/api/google/callback`.

En el servidor configura `CYBERBOX_ORIGIN` con el origen HTTPS sin barra final, `CYBERBOX_SECURE_COOKIE=1`, `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`. Guarda el secreto en el entorno del servidor y ejecuta `npm start`. Si la app de Google está en modo Pruebas, agrega las cuentas Gmail autorizadas en su pantalla de consentimiento.

«Continuar con Google» entra o crea una cuenta de cliente con Gmail verificado. El cliente completa su celular en el panel. El acceso con Google está disponible en la versión con servidor configurado.

## Asistente del cliente

La demo HTML orienta sobre horarios, tarifas, menú y pagos. También consulta la próxima partida y el último pedido dentro de la sesión local.

El servidor del ZIP puede conectar las preguntas generales a la API de Responses de OpenAI. Configura `OPENAI_API_KEY` como variable secreta del servidor para habilitarlo. La clave queda en el servidor. El asistente consulta reservas y pedidos en el navegador y envía al proveedor únicamente el texto de las preguntas generales. El HTML y GitHub Pages usan las respuestas locales.

## Verificación de correo

El registro pide primer nombre, primer apellido y celular peruano, y acepta direcciones Gmail, Hotmail, Outlook y Yahoo. La cuenta se activa con un código de seis dígitos válido durante 10 minutos. En `npm start`, configura `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM` para enviar los códigos y los avisos de pedidos listos al correo verificado del cliente. El puerto 587 usa STARTTLS obligatorio y el 465 usa TLS directo. En las demos HTML y `npm run demo`, el código aparece en pantalla y el aviso se simula.

Las cuentas antiguas conservan su nombre registrado y pueden completar su celular desde el panel. CyberBox asigna un ID como `C-0001` para que Recepción y Confitería identifiquen al cliente en cada reserva y pedido.

### Clientes sin cuenta

Al reservar, Recepción o Administración puede buscar al cliente por DNI, correo o ID. «Registrar cliente sin cuenta» guarda nombre, apellido, celular, correo y DNI de 8 dígitos y asigna un ID. Las reservas y los pedidos del titular quedan a su nombre desde ese momento.

Para recuperar el historial, abre «Crear cuenta», usa el mismo DNI y correo que diste al personal y verifica el correo. La cuenta conserva el ID del registro original. Si usas Gmail, activa la cuenta con ese formulario antes de usar «Iniciar sesión con Google».

## Inventario y mapa de boxes

Confitería y Administración pueden agregar productos con nombre, marca opcional, precio y stock inicial, o reponer unidades. Las marcas distintas del mismo producto tienen existencias independientes. Al confirmar un pedido o una reserva con snacks se descuenta el stock en la misma transacción. Si el pedido vinculado a una reserva se anula antes de que Confitería lo ponga en preparación, las unidades vuelven al inventario. Las bases existentes parten de existencias por configurar en producción y cantidades de ejemplo en la demo.

El plano esquemático muestra los seis boxes previstos para La Molina, Lima, con dirección por confirmar. Box 1 y Box 2 son Duo (hasta 2 personas), Box 3 a Box 5 son Squad (hasta 4), y Box 6 es Party (hasta 6). El cliente consulta según tamaño del grupo, plan, fecha, hora y duración. El mapa identifica los boxes sin capacidad suficiente y solo permite seleccionar los disponibles para el grupo. Recepción y Administración ven el mapa de ocupación actual. La cuenta regresiva indica el tiempo hasta el fin del turno y aparece cuando han pasado al menos diez minutos desde el registro de la reserva.

Confitería tiene tres secciones: Mapa de boxes, Inventario y Pedidos. Su mapa muestra los seis boxes activos y resalta los que tienen pedidos pendientes. Al seleccionar un box se muestran los productos, el turno y el estado. El mapa muestra pedidos de turnos vigentes y futuros. Recepción y Administración consultan los mismos estados en sus mapas de ocupación. Los pedidos de mostrador siguen disponibles en la bandeja. El cliente ve los pedidos de su propia cuenta.

«Eliminar producto» requiere confirmar. El producto se retira del inventario y del menú, y los pedidos y comprobantes anteriores se conservan.

## Comprobantes PDF y verificación de QR

Cada reserva tiene un PDF de detalle con la zona del box, el horario y la confitería comprada con el turno. Cuando se registra o simula el pago, aparece un segundo PDF con los conceptos pagados y el QR de ingreso. Los pedidos posteriores tienen su propio comprobante en «Confitería».

En «Verificar QR», Recepción puede escanear con la cámara, seleccionar una imagen del QR o pegar el código del PDF. La cámara requiere HTTPS o localhost. La comprobación consulta el estado actual de la reserva y muestra el box y el horario. Para volver a generar las bibliotecas de PDF y QR después de modificarlas, ejecuta `npm run build:receipt`.

## Reservas, pedidos y cobros

- El cliente tiene las vistas General, Reservas y Confitería y un asistente. Después de elegir el box, ingresa los nombres, apellidos y DNI de cada jugador, puede añadir snacks y revisa el importe. El panel muestra los últimos cuatro dígitos de cada DNI. Los comprobantes de mostrador solo muestran los últimos cuatro dígitos del DNI del titular.
- Recepción ve el nombre y correo del cliente y filtra el cronograma por fecha. Puede reservar para un cliente registrado, mover o anular turnos, añadir pedidos a una reserva y registrar el cobro.
- Confitería recibe pedidos de reservas y pedidos directos del cliente. Con «Registrar pedido», el personal puede elegir mostrador o una reserva vigente, seleccionar los productos y confirmar el importe. La orden queda en «Por preparar». El personal puede registrar el cobro al guardar el pedido o posteriormente. Las órdenes vinculadas aparecen en el mapa del box y en la cuenta del titular. Al pasar un pedido con titular a «Listo», CyberBox programa el aviso por correo. El historial permite imprimir pedidos entregados o anulados.
- Administración ve un resumen de turnos, pedidos y cobros pendientes. Desde ese panel puede acceder a Recepción y Confitería y registrar los cobros de pedidos independientes.
- Con pago en recepción, el importe queda pendiente hasta que el personal lo registra. El pago en línea es una simulación. La aplicación procesa estados e importes, sin solicitar tarjetas ni conectarse a una pasarela.
- Anular un turno libera el box y cancela sus pedidos pendientes de entrega. Los cobros registrados quedan visibles para revisión.

`dist/index.html` y los archivos de `dist/` son el sitio editable del servidor. El menú, los tipos y capacidades de los boxes y las tarifas por turno se configuran en `dist/domain.js`. La base de datos no viene incluida en el ZIP.

### Disponibilidad, pagos y estadísticas

- Antes de aceptar reservas, abre **Disponibilidad** como Recepción o Administración. Consulta la fecha de Lima, marca los boxes que estarán operativos y guarda. También puedes publicar fechas futuras. Una fecha sin publicar o guardada sin boxes queda cerrada a nuevas reservas. Si un box ya tiene un turno vigente, debes cambiar o anular el turno antes de retirarlo.
- Los selectores de reserva y el cronograma operativo ocultan fechas y turnos finalizados. El historial del cliente conserva sus reservas y pedidos. Los cuatro perfiles usan el mismo plano.
- Para un pedido de mostrador, Confitería busca al titular por primer nombre, primer apellido y DNI o lo registra si no tiene perfil. Una vez cobrado, descarga su PDF en el panel. Si la persona activa su cuenta con el correo verificado y el mismo DNI conserva el ID y el historial.
- Los precios se tratan como importes finales con la tasa general peruana del 18 %, incluido el IPM. Los PDF de CyberBox son constancias internas y no tienen validez tributaria como boletas o facturas electrónicas. Consulta [el cálculo del IGV en SUNAT](https://orientacion.sunat.gob.pe/3109-05-calculo-del-impuesto) y [la emisión de boletas electrónicas](https://cpe.sunat.gob.pe/tipos_de_comprobantes/boleta).
- En **Estadísticas**, Administración elige el día, la semana de lunes a domingo, el mes o el año a partir de una fecha de Lima. El gráfico cuenta reservas y pedidos por su registro, incluso si luego se anularon. Los planes se ordenan por pagos registrados (las demos también cuentan los simulados). La afluencia se estima con los jugadores declarados para turnos que ya empezaron.

### Libro de Reclamaciones virtual

El enlace público permite abrir el formulario sin iniciar sesión. El HTML de demostración genera una hoja de ejemplo sin guardarla ni enviar correos. En el servidor, configura los datos reales `CYBERBOX_LEGAL_NAME`, `CYBERBOX_RUC`, `CYBERBOX_LEGAL_ADDRESS` y `CYBERBOX_PRIVACY_EMAIL` y activa SMTP. Con almacenamiento persistente, las hojas quedan numeradas y se pueden imprimir y enviar al correo indicado. Administración consulta la bandeja y registra la fecha y el texto de la respuesta luego de enviarla por el canal elegido por el consumidor.

El proveedor debe atender los reclamos y quejas dentro de 15 días hábiles improrrogables, conservar las hojas y la constancia de respuesta, y mantener la vía física de respaldo. Antes de poner en servicio un comercio, verifica el aviso, la política de privacidad y las obligaciones que correspondan a tu empresa. [Guía del Indecopi](https://consumidor.gob.pe/libro-de-reclamaciones/) · [D. S. N.° 101-2022-PCM](https://www.gob.pe/institucion/indecopi/normas-legales/3346742-101-2022-pcm).

### Tablas normalizadas en PostgreSQL

La aplicación guarda las cuentas en `cyberbox_accounts`, con ID, primer nombre, primer apellido, documento, correo y celular en campos separados. DNI, correo y código de cliente son únicos por entorno. Las reservas y los pedidos apuntan al mismo ID de cuenta, y se relacionan con sus pagos, jugadores y productos por claves foráneas. Los IDs de box anteriores se conservan para el historial. Las reservas vigentes de un box retirado o con capacidad insuficiente se marcan en el cronograma para que Recepción pueda reubicarlas. El pedido incluido en una reserva comparte el pago de esa reserva. Los precios de las líneas son los aplicados al momento de la compra.

Al iniciar con `DATABASE_URL`, el servidor crea las tablas e importa el estado anterior de PostgreSQL en una transacción. El Libro usa su propia tabla porque admite hojas de personas sin cuenta. Los códigos de verificación temporales se mantienen en el registro de estado por entorno. El archivo SQLite de origen sigue siendo compatible con `npm run db:migrate`.
