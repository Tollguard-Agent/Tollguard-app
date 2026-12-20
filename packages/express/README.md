# @tollguard/express

Middleware ESM para Express 5 y Node 24. Perfil experimental de Stacks testnet. Instalar con `npm install express@5 @tollguard/express` cuando se publique la versión.

```js
import express from 'express'
import { protect, paymentStatus } from '@tollguard/express'

export function reports(backend, dailyReport) {
  const app = express()
  app.get('/daily', protect({
    ...backend, path: '/daily', resource: 'daily', version: 1, amountSats: 125n
  }, async () => Response.json(await dailyReport())))
  app.get('/v1/payments/:payId', paymentStatus(backend))
  return app
}
```

El backend incluye `origin` HTTPS, `base` del facilitador con ruta /internal/v1/{operatorId}/{merchantId} y `credential` privada de servidor. Registrar la política antes de cobrar. El callback devuelve una Response 200 después de reservar. No escribir directamente al socket. Mantener desactivada la caché en ambas rutas.

[Integración](https://github.com/zzzbedream/Tollguard-app/blob/main/docs/standard-http.md) · Apache-2.0
