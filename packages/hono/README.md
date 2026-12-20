# @tollguard/hono

Middleware ESM para Hono 4 y Node 24. Perfil experimental de Stacks testnet. Instalar con `npm install hono@4 @tollguard/hono` cuando se publique la versión.

```js
import { Hono } from 'hono'
import { protect, paymentStatus } from '@tollguard/hono'

export function reports(backend, dailyReport) {
  const app = new Hono()
  app.get('/daily', protect({
    ...backend, path: '/daily', resource: 'daily', version: 1, amountSats: 125n
  }, async () => Response.json(await dailyReport())))
  app.get('/v1/payments/:payId', paymentStatus(backend))
  return app
}
```

El backend incluye `origin` HTTPS, `base` del facilitador con ruta /internal/v1/{operatorId}/{merchantId} y `credential` privada de servidor. Registrar la política antes de cobrar. El callback devuelve una Response 200 después de reservar. No escribir directamente al socket. Mantener desactivada la caché en ambas rutas.

[Integración](https://github.com/zzzbedream/Tollguard-app/blob/main/docs/standard-http.md) · Apache-2.0
