# Workers privados de testnet

Desde la raíz, compilar con `pnpm build` y probar con
`node --test tests/cloudflare-private.test.mjs`.
Con Wrangler 4 ejecutar `wrangler deploy --dry-run -c apps/worker/cloudflare/observer.jsonc`
y repetir para `sponsor.jsonc`. El despliegue en Cloudflare se hace por separado del de Amplify.

Los dos servicios carecen de entrada HTTP, URL de preview y cron. Antes de
activar eventos, implementar y validar los enlaces privados de servicio RPC.

* El observador procesa una compra por evento. OBSERVATIONS proporciona
  due, read y save con las revisiones y fechas del almacén de PostgreSQL.
* El procesador solo concilia un intento previo. JOBS proporciona nextRecovery,
  claim, update y retry. nextRecovery debe filtrar por operador, sponsor y modalidad
  y elegir solo trabajos pendientes de conciliación. AUTHORITY proporciona
  lookup y reconcile. El despliegue debe fijar OPERATOR_ID, MODE y SPONSOR
  e inyectar VAULT_KEY como secreto. No admite firma ni transmisión.

No usar el token administrativo de Amplify en los Workers. Probar el aislamiento
por comercio, caducidad de leases y reintentos antes de programar los eventos.
