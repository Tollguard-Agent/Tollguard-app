# Piloto Standard administrado de testnet

El comercio M09 tiene una política para `https://merchant.example/m09-standard`, 125 sats de sBTC, profundidad 2 y máximo de 10 000 microSTX por operación. El dominio de ejemplo corresponde al transporte local del piloto. El límite diario inicial de cada ámbito es también 10 000 microSTX. Hay que conciliar los gastos del piloto anterior antes de admitir pagos.

## Producción de testnet

- `GET https://api.tollguard.dev/health` muestra la red y el bloqueo. No prueba conectividad.
- `GET /ready` exige el bearer del servidor del comercio y verifica la sesión, rol, operador, comercio y permisos de los tres servicios contra Amplify. La credencial del comercio nunca va al comprador.
- `GET /internal/v1/{operatorId}/{merchantId}/policy` devuelve la configuración local del piloto. Las rutas de pago devuelven 503 BROADCAST_DISABLED antes de leer la solicitud. Tampoco hay permiso de emisión, escrituras ni ruta habilitada en la base.
- La API delega las consultas de saldo, nonces y comisión al Worker privado sponsor. El observador consulta el nodo de Stacks testnet y verifica la transacción, el recibo sBTC y los bloques canónicos antes de guardar la evidencia. El operador solicita las observaciones durante la compra o recuperación. No hay cron ni firma en Cloudflare.
- El proceso local consulta Amplify mediante conexiones salientes. El firmante es un proceso hijo en loopback con mTLS, diario SQLite de M09 y autorización ligada al pay-id y al compromiso. Comparte equipo y usuario del sistema con el operador. No implica aislamiento físico. Mantener el equipo activo durante la prueba.
- La recuperación usa una cuarta identidad local sin vía de firma ni transmisión y el mismo diario. Un intento firmado de resultado incierto requiere revisar la cadena y el diario. No borrar el registro de compra ni repetir el envío.
- El firmante admite únicamente para este pago el máximo diario de 17 879 microSTX el 20 de diciembre de 2026 UTC. En cualquier otro día rige el límite de 10 000. La ruta de Amplify conserva 10 000 por operación y por día.

## Ensayo sin firma y ejecución del piloto

1. Verificar la configuración local con `node apps/signer/edge-window.mjs check`. Ejecutar `node --use-system-ca apps/signer/edge-pilot.mjs check` para contrastar el GET autenticado de preflight, el nodo y el diario mediante mTLS. Se genera una propuesta efímera sin registrarla como oferta.
2. Solo con autorización de pago, abrir la ventana con `TOLLGUARD_APPROVED_WINDOW=m09-standard-125 node apps/signer/edge-window.mjs open`. La concesión caduca a los 15 minutos. Usar una sola vez `TOLLGUARD_ENABLE_TESTNET_BROADCAST=yes node --use-system-ca apps/signer/edge-pilot.mjs send-125`. El SDK del piloto simula el transporte del comercio en este equipo y utiliza api.tollguard.dev para el facilitador.
3. Ante una interrupción recuperar exclusivamente con `node --use-system-ca apps/signer/edge-pilot.mjs recover` dentro de una ventana autorizada. Si faltan evidencias, revisar el intento por pay-id y su lease antes de continuar. La reserva de una entrega incierta nunca se vuelve a emitir.
4. Al finalizar, incluso ante error, ejecutar `node apps/signer/edge-window.mjs close` y repetir las comprobaciones de bloqueo. La caducidad bloquea también la lectura y no sustituye al cierre explícito.

## Operación

Desde la raíz con Node 24 y el monorepo compilado, `node apps/signer/provision-edge.mjs preview` y su variante `production` crean las identidades al instalar cada entorno y verifican los roles al repetir. Antes del primer despliegue de los Workers ejecutar `node apps/signer/prepare-edge.mjs` para fijar las direcciones y la clave pública del piloto y crear la clave de cifrado de la cola. Los archivos bajo `.secrets/edge-<entorno>/` son privados. Mantener los marcadores de instalación, no versionar estos archivos ni copiar el archivo merchant.json al Worker. Las concesiones expiran a los 30 días. Renovarlas explícitamente antes del vencimiento, tras validar la titularidad de cada identidad. Las sesiones cortas se renuevan automáticamente. Ante incidente revocar el workload en PostgreSQL y rotar su contraseña y secreto de Worker.

GitHub activa los despliegues de Amplify. El despliegue de Workers es separado. Tras revisar el CI, para cada rol en orden sponsor, observer, api, usar `wrangler deploy --config apps/worker/cloudflare/$role-live.jsonc --secrets-file "$PWD/.secrets/edge-production/$role.json" --no-autoconfig`. Verificar /ready y el rechazo de pagos tras cada actualización. Si hay un fallo mantener las escrituras deshabilitadas y restaurar la versión previa del Worker afectado.

## Verificación de preview

Con Wrangler 4 en PATH o en la variable WRANGLER ejecutar `node apps/signer/run-preview.mjs`. Inicia tres Workers locales en workerd sobre loopback y utiliza Auth y PostgreSQL remotos de la rama infra-amplify-testnet. El SDK del comprador y el servidor del comercio ejecutan el protocolo HTTP. Las firmas son desechables, la cadena y las dos confirmaciones se simulan. Nunca se consulta ni se transmite a Stacks.

El tenant de preview se dedica exclusivamente a esta prueba serial. Cada ejecución exitosa retira sus compras sintéticas para poder reutilizar el nonce de prueba cero. Tras una interrupción inspeccionar el estado antes de ejecutar `node apps/signer/clean-preview.mjs`, limitado al operador, comercio, credencial y recurso sintéticos de preview. No ejecutar dos pruebas simultáneas.
