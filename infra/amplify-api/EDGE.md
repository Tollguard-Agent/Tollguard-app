# Piloto Standard administrado de testnet

El comercio M09 tiene una política para `https://merchant.example/m09-standard`, 125 sats de sBTC, profundidad 2 y máximo de 10 000 microSTX por operación. El dominio de ejemplo corresponde al transporte local del piloto. El límite diario inicial de cada ámbito es también 10 000 microSTX. Hay que conciliar los gastos del piloto anterior antes de admitir pagos.

## Producción de testnet

- `GET https://api.tollguard.dev/health` muestra la red y el bloqueo. No prueba conectividad.
- `GET /ready` exige el bearer del servidor del comercio y verifica la sesión, rol, operador, comercio y permisos de los tres servicios contra Amplify. La credencial del comercio nunca va al comprador.
- `GET /internal/v1/{operatorId}/{merchantId}/policy` devuelve la configuración local del piloto. Las rutas de pago devuelven 503 BROADCAST_DISABLED antes de leer la solicitud. Tampoco hay permiso de emisión, escrituras ni ruta habilitada en la base.
- Cada servicio tiene su propio usuario de Amplify. Solo la API tiene dominio. Sponsor y observador reciben solicitudes por Service Bindings. Las entradas live exponen únicamente la verificación de disponibilidad de estos dos servicios. No contienen firmantes, simuladores ni transmisión. La variable TOLLGUARD_BROADCAST por sí sola no habilita pagos.
- Antes de la primera compra real hay que conectar el firmante aislado del piloto, prechequeos contra el nodo, recuperación y observación canónica al flujo live. Validar el presupuesto y habilitar la ruta y los permisos por separado con autorización expresa. No usar los módulos de preview para liquidaciones reales.

## Operación

Desde la raíz con Node 24 y el monorepo compilado, `node apps/signer/provision-edge.mjs preview` y su variante `production` crean las identidades al instalar cada entorno y verifican los roles al repetir. Los archivos bajo `.secrets/edge-<entorno>/` son privados. Mantener los marcadores de instalación, no versionar estos archivos ni copiar el archivo merchant.json al Worker. Las concesiones expiran a los 30 días. Renovarlas explícitamente antes del vencimiento, tras validar la titularidad de cada identidad. Las sesiones cortas se renuevan automáticamente. Ante incidente revocar el workload en PostgreSQL y rotar su contraseña y secreto de Worker.

GitHub activa los despliegues de Amplify. El despliegue de Workers es separado. Tras revisar el CI, para cada rol en orden sponsor, observer, api, usar `wrangler deploy --config apps/worker/cloudflare/$role-live.jsonc --secrets-file "$PWD/.secrets/edge-production/$role.json" --no-autoconfig`. Verificar /ready y el rechazo de pagos tras cada actualización. Si hay un fallo mantener las escrituras deshabilitadas y restaurar la versión previa del Worker afectado.

## Verificación de preview

Con Wrangler 4 en PATH o en la variable WRANGLER ejecutar `node apps/signer/run-preview.mjs`. Inicia tres Workers locales en workerd sobre loopback y utiliza Auth y PostgreSQL remotos de la rama infra-amplify-testnet. El SDK del comprador y el servidor del comercio ejecutan el protocolo HTTP. Las firmas son desechables, la cadena y las dos confirmaciones se simulan. Nunca se consulta ni se transmite a Stacks.

El tenant de preview se dedica exclusivamente a esta prueba serial. Cada ejecución exitosa retira sus compras sintéticas para poder reutilizar el nonce de prueba cero. Tras una interrupción inspeccionar el estado antes de ejecutar `node apps/signer/clean-preview.mjs`, limitado al operador, comercio, credencial y recurso sintéticos de preview. No ejecutar dos pruebas simultáneas.
