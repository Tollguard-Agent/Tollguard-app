# Integrar un informe de 125 sats

La candidata 0.1.0 usa Node 24, ESM y Stacks testnet. Hasta la publicación usar los cuatro tarballs del [ensayo de distribución](M11-release.md). El comercio registra un recurso GET estático y el comprador autoriza como máximo 125 sats de sBTC.

## Comercio

1. Acordar con el operador el origen HTTPS, identificadores de operador y comercio, versión del recurso, precio, payee, sponsor y profundidad. Registrar la política en PostgreSQL. Solo el backend del comercio recibe la credencial de integración.
2. Elegir [Express](../packages/express/README.md) o [Hono](../packages/hono/README.md). Montar `GET /daily` y `GET /v1/payments/:payId` en el mismo origen. El ejemplo de configuración del [backend](standard-http.md) es común a ambos. Autenticar al usuario antes del middleware si el producto lo requiere.
3. El callback devuelve una Response 200. No ejecutar el trabajo antes de reservar. Conservar disponible la versión vendida mientras existan compras en curso. Mantener `private, no-store` y Vary, sin caché de proxy en rutas protegidas ni registros de cabeceras.
4. Para [Strict](strict-http.md), añadir el despliegue de confianza en el comercio, comprador, emisor y firmante. Verificar G1 y Settlement antes de habilitar el recurso. Standard usa la transferencia directa y el registro de entrega del facilitador.

## Comprador o agente

Usar el [ejemplo completo del SDK](../packages/sdk/README.md) para construir client con la wallet del pagador, archivo SQLite privado y clave persistente. Verificar la política por un canal independiente. El comprador no necesita una API key de Tollguard. La clave temporal de una compra firma las solicitudes HTTP y la wallet autoriza el gasto.

```js
const operationId = job.id
let result = await client.get('/daily', { operationId, maxSats: 125n })
if (result.status === 'pending') result = await client.wait(operationId)
if (result.status === 'delivered') {
  const report = await result.response.json()
  await saveReport(report, result.receipt)
}
```

El integrador provee job y saveReport. Conservar el mismo operationId tras reiniciar. Para consultar sin entregar, usar `client.inspect(operationId)`. Para reanudar una compra pendiente, usar `client.resume(operationId)` respetando Retry-After. Con review o rejected detener reintentos económicos y verificar la causa. Un segundo acceso no recupera contenido ya entregado. Para x402 externo configurar rutas explícitas con [routeX402](standard-http.md). No encadenar dos interceptores de pago.

## Operador y sponsor

Ejecutar las [migraciones](../packages/storage/README.md), aprovisionar credenciales y una ruta limitada por comercio y configurar el [firmante](../packages/sponsorship/README.md) con mTLS. Aplicar límites por transacción y por día. En Managed el operador cubre la comisión. En BYOS el titular opera su firmante y controla sus topes. En ambos casos el pagador firma el origen. Separar los procesos API, worker, observador y firmante. Consultar [operación del worker](../apps/worker/README.md), [recuperación y migración](M10-independencia.md) y [seguridad](../SECURITY.md).

## Aceptación

La secuencia pendiente es 402 con oferta, 202 con espera, 200 de estado y 200 de entrega. Una prueba fresca de reanudación tras entregar devuelve 409. Otra persona que solo conoce el payId recibe 404 en estado. Un GET anónimo al recurso devuelve 402. Repetir con `pnpm test:m10` y revisar las [trazas por framework](../evidence/m1/m10/README.md). El [dashboard](../apps/dashboard/README.md) separa las evidencias públicas de una compra privada.
