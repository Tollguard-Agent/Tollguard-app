# Agent Pass

El Worker de demo.tollguard.dev publica el precio en GET /agent-pass. El recurso de 125 sats es un pase de prueba con identificador único. El cliente usa @tollguard-stacks/sdk/buyer por HTTPS y solo el servidor tiene la credencial comercial. El binding API lleva las solicitudes al Worker de api.tollguard.dev. La URL pública y el recurso están ligados al compromiso de pago.

La página y el desafío HTTP 402 permanecen accesibles. La emisión de ofertas y los pagos requieren una ventana autorizada del piloto M09. La política del patrocinador está limitada a la wallet de prueba. El agente y el operador usan procesos separados en el mismo equipo.

## Configuración

Con el monorepo compilado y las identidades de producción preparadas, apps/demo/setup.mjs registra la política y crea el archivo privado demo.json para Wrangler. Desde la raíz se despliega con `wrangler deploy --config apps/demo/wrangler.jsonc --secrets-file "$PWD/.secrets/edge-production/demo.json" --no-autoconfig`.

El agente usa .secrets/demo-buyer/policy.json con operatorId, merchantId, payer, payee, sponsor y publicKey del comprador. Solo necesita la clave del pagador para autorizar el origen. Su diario cifrado, el pase y las credenciales quedan fuera de Git. El operador utiliza el pay-id para procesar la orden admitida por Amplify.

## Evidencia

Ver evidence/m1/demo-agent-pass.json y su log. La primera oferta quedó denegada antes de firmar el patrocinio por cambio de tarifa. Se verificó la denegación en el diario y la base antes de la segunda oferta. Se transmitió una transacción. Conservar los diarios y marcadores de operación. Ante una respuesta incierta usar recuperación por pay-id y verificar el estado antes de cualquier otra acción.
