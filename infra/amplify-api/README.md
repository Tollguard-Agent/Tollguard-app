# PostgreSQL de Tollguard en Amplify

La aplicación `tollguard-api` se compila desde este directorio en `us-east-2`.
Cada rama de preview tiene su propia base. La página de mantenimiento evita anunciar disponibilidad antes de habilitar el facilitador.

La primera migración reserva el esquema privado y comprueba los permisos.
No copiar las migraciones locales sin adaptarlas. AWS impide crear los roles
`tollguard_app` y `tollguard_worker`. La conexión administrativa de la CLI
no debe utilizarse para atender solicitudes ni distribuirse a Cloudflare.

Antes de habilitar pagos, probar en preview el aislamiento por comercio y
por proceso, los reintentos concurrentes, el consumo único y la recuperación.
Mantener los firmantes separados y la transmisión desactivada hasta entonces.

Amplify busca las migraciones de Git en `/migrations` en la raíz del repositorio, independientemente de la raíz web. Comprobar AppliedMigrationNames y consultar el esquema después de cada despliegue.

## Acceso de lectura en preview

Amplify administra los roles de PostgreSQL. Cada identidad de servicio usa un
JWT de usuario autenticado con un único `sub` registrado por el operador
en `tollguard_private.workloads`. Esa asignación vence, puede revocarse y
está ligada a un solo operador, comercio y hash de credencial. No confiar en
el correo, metadatos del usuario ni parámetros enviados por el solicitante.
Una cuenta creada mediante registro público no recibe ninguna asignación.

| Capacidad | Vista de la Data API | Salida |
| --- | --- | --- |
| api | tg_api_status | Estado observado, identificador, confirmaciones e incidente. Una observación obsoleta pasa a conciliación. |
| observer | tg_observer_due | Hasta 32 identificadores pendientes de observación |
| recovery | tg_recovery_due | Hasta 32 intentos pendientes, con sponsor y modalidad, sin arrendamiento vigente |

Las vistas aplican los permisos del invocador y una barrera de seguridad.
Las políticas por fila validan el sujeto, la vigencia de la asignación y
el permiso de lectura del comercio en cada sentencia. Las tablas conservan
el esquema privado sin USAGE para los roles de la Data API. Solo se conceden
a authenticated las columnas necesarias para resolver las vistas. El rol
service_role omite RLS y queda fuera del flujo de los Workers.

La migración de tablas adapta las estructuras y restricciones de 001 a 008
de packages/storage. Mantener ambas rutas al evolucionar el modelo. Las vistas
no autorizan entrega, firma, creación de ofertas ni cambios de estado. Falta conectar las identidades de ejecución y los servicios a los comandos de escritura. La revocación de un comercio puede dejar observaciones pendientes
que requieren conciliación controlada antes de retirar sus permisos.

## Prueba de regresión

Con PostgreSQL local en marcha mediante `pnpm db:up`, ejecutar
`bash infra/amplify-api/test-roles.sh`. La prueba crea roles y sujetos
sintéticos en una transacción local que se revierte. Se ejecuta en el CI M1.
En AWS comprobar además el acceso con JWT reales de preview ya que el
administrador de Amplify no permite SET ROLE. Verificar explícitamente la
ausencia de registros de prueba antes de utilizar la rama para otro ensayo.

## Comandos transaccionales

Cada POST a `/rest/rpc/tg_<operación>` recibe `{"p":{...}}` y ejecuta una
transacción READ COMMITTED. Solo el operador puede asignar `writes_enabled`
a una identidad concreta. Su valor inicial es falso. Nunca entregar el JWT
de servicio al comprador o al navegador. Las funciones SECURITY DEFINER
fijan el search_path y comprueban explícitamente identidad, capacidad, plazo,
revocación y ámbito porque el propietario de la función omite RLS. Ninguna
acepta SQL ni elige su comercio a partir de metadatos del cliente.

| Operación | Identidad | Garantía de persistencia |
| --- | --- | --- |
| tg_issue | api | La oferta debe ajustarse a la política activa. Repetir exactamente la solicitud devuelve el mismo pay-id. |
| tg_admit | api | Un intento por pago. Bloqueo ordenado de los límites de wallet, comercio y delegación. |
| tg_claim | sponsor o recovery | Un arrendamiento por intento durante 60 segundos. La recuperación excluye intentos nuevos. |
| tg_progress | sponsor o recovery | Valida sujeto, generación y transiciones. La recuperación no puede iniciar firma o transmisión. |
| tg_observe | observer | Valida revisión y antigüedad de la observación, conserva historial e incidentes tras la entrega. |
| tg_reserve | api | Exige pago vinculado, confirmaciones suficientes y evidencia de los últimos 30 segundos. Guarda solo el hash del token. |
| tg_finish | api | Solo el sujeto de la reserva puede cerrarla con el token original durante 30 segundos. |

El servicio de confianza debe validar la firma HTTP, el compromiso Clarity,
la firma de Strict, las transacciones y los saldos antes de enviar comandos.
El observador verifica la evidencia sBTC y G1 fuera de la transacción.
La base comprueba la consistencia de los datos atestiguados. Un servicio
comprometido con permiso de escritura se considera parte del perímetro de
confianza. Las pruebas usan datos sintéticos, sin firma ni transmisión.

La entrega es **a lo sumo una vez**. Servir únicamente si tg_reserve devuelve
un token nuevo. Ante una respuesta perdida, un fallo del comercio o una reserva
vencida, conservar la reserva y conciliar manualmente. Una reserva vencida
sigue almacenada como reserved y debe interpretarse como incierta. No regenerar
el token ni volver a entregar. Un fallo de red puede impedir que el comprador
reciba el cuerpo aunque la reserva ya se haya confirmado.

### Pruebas de escritura

* `node infra/amplify-api/test-writes.mjs` usa la imagen de Compose en un
  contenedor efímero sin red, conexiones independientes y un servidor HTTP de
  prueba en loopback. El CI guarda la salida en `amplify-writes.log`.
* `node infra/amplify-api/test-preview.mjs --create-and-remove-preview-fixtures`
  es una prueba manual con AWS CLI y psql. Requiere autorización para crear
  y retirar seis usuarios sintéticos y sus datos en la rama de preview
  infra-amplify-testnet. Utiliza sesiones de la Data API para las carreras,
  y acceso de administración solo para preparar, comprobar y limpiar el ensayo.
  Si se interrumpe, revisar el archivo de control indicado bajo `.cache/`,
  comprobar los identificadores del ensayo y retirar solo esos datos.

## M14.1 · Sandbox en la base compartida

La migración 20261221024500 agrega dos tablas privadas con RLS y una función de la Data API. No crea comercios, usuarios, presupuestos ni permisos de gasto. Las rutas nacen pausadas. El piloto sigue funcionando con sus permisos anteriores.

El gateway autenticado llama a `tg_sandbox_gate` con `{"p":{"lane":"new","sourceHash":"<64 hex>"}}`. El hash debe ser un HMAC de la IP validada calculado por el gateway. Los tres contadores por minuto son independientes para `info`, `new` y `resume`. Un resultado `limited: true` requiere HTTP 429. Con `accepting: false` bloquear compras nuevas y conservar la recuperación. La función usa la identidad asignada en workloads. Rechaza los identificadores o credenciales del comercio en el cuerpo.

## M14.2 a M14.8 · Sandbox público

El comercio, el coordinador y el observador tienen identidades separadas. La migración 20261221030000 registró el comercio en modo de cotización. Las migraciones 20261221031000 y 20261221032000 incorporaron la recuperación por intento, la wallet dedicada y los controles de admisión. La migración 20261221033000 abrió una ventana de 168 horas para los entornos con las identidades verificadas.

Para pausar el comercio, cambiar accepting a false y conservar la fila de sandbox_routes y sus referencias a sponsor_routes. Mantener operativos el observador y los diarios hasta conciliar las órdenes pendientes. No reiniciar el sponsor anterior de Docker. Consultar la [guía operativa](../../apps/sandbox/README.md) y el [registro del corte](../../evidence/m14/README.md).

Las pruebas en test-writes.mjs incluyen dos comercios con el mismo operador y hash de credencial, una IP y un pagador compartidos, y admisiones en paralelo. El nonce en cadena sigue siendo único para toda la red. Los contadores y las cuotas de compra pertenecen a cada comercio.
