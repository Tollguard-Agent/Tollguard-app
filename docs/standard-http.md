# Cobro HTTP Standard · M06

El servidor usa Node 24, una política Standard ya registrada en PostgreSQL y un backend de comercio autorizado. El pagador solo necesita la [wallet y el almacén del SDK](../packages/sdk/README.md). Las pruebas de este monorepo usan los paquetes locales. La publicación en npm sigue pendiente.

## Servidor

Montar las rutas en el origen público configurado. El backend se conecta al facilitador mediante HTTPS o HTTP de loopback. Guardar la credencial solo en el servidor y resolver el comercio desde configuración de confianza. El precio, el nombre y la versión deben coincidir con la política. La política fija receptor, sponsor y profundidad.

```ts
import express from 'express'
import { protect, paymentStatus } from '@tollguard-stacks/express'

const app = express()
const backend = {
  origin: 'https://reports.example',
  base: config.facilitator + '/internal/v1/' + config.operatorId + '/' + config.merchantId,
  credential: config.merchantCredential,
}
const route = {
  ...backend, path: '/daily', resource: 'daily', version: 1,
  amountSats: 125n, waitMs: 1500,
}
app.get(route.path, protect(route, async () => Response.json(await dailyReport())))
app.get('/v1/payments/:payId', paymentStatus(backend))
```

En Hono usar los mismos objetos de configuración.

```ts
import { Hono } from 'hono'
import { protect, paymentStatus } from '@tollguard-stacks/hono'

const app = new Hono()
app.get(route.path, protect(route, async c => c.json(await dailyReport())))
app.get('/v1/payments/:payId', paymentStatus(backend))
```

El middleware es terminal. El callback devuelve una Response 200 y se ejecuta únicamente tras reservar. Evitar escrituras directas al socket y limitar el tamaño de la respuesta porque se almacena en memoria. Aplicar autenticación propia antes del middleware cuando corresponda. M06 cubre GET sin cuerpo en rutas estáticas de letras, cifras, guiones y barras, sin parámetros ni dimensiones de contenido seleccionadas por el cliente. Mantener la versión vendida disponible para compras en curso.

## Comprador con rutas x402 existentes

```ts
import { routeX402 } from '@tollguard-stacks/sdk/x402'

// buyerConfig usa la misma configuración de createTollguardClient.
// El transporte de Tollguard es fetch sin interceptores automáticos de pago.
const client = routeX402(buyerConfig, {
  urls: ['https://other.example/data'],
  fetch: url => existingX402Fetch(url),
})
const purchase = await client.get('https://reports.example/daily', {
  operationId: job.id, maxSats: 125n,
})
if (!(purchase instanceof Response) && purchase.status === 'pending') {
  const result = await client.wait(purchase.operationId)
  // Procesar delivered, pending, rejected o review.
}
```

Las rutas externas declaradas reciben solo la URL y devuelven su Response original. Las rutas de Tollguard devuelven BuyerResult. Una compra rechazada o incierta nunca pasa al otro cliente. Se excluyen destinos ambiguos y solapados.

## Secuencia y garantías

| Solicitud al comercio | Resultado |
|---|---|
| GET público | 402 informativo sin oferta ejecutable. |
| GET con prueba quote | 402 con PAYMENT-REQUIRED v2, exact, upfront, una opción Standard y Q. El facilitador valida la firma y confirma el nonce antes de emitir la oferta. Un reintento requiere una firma HTTP nueva para la misma compra. |
| GET con PAYMENT-SIGNATURE y prueba pay | El facilitador valida la orden y confirma su admisión antes de esperar. Si el [observador](../apps/worker/README.md) confirma a tiempo, reserva y el comercio devuelve 200 con PAYMENT-RESPONSE. |
| Si sigue pendiente | 202 con Location relativa y Retry-After. La espera se configura entre 0 y 8000 ms, por defecto 1500 ms. |
| GET firmado al estado | Estado sin contenido protegido. Una prueba ausente o ajena recibe 404. |
| GET original con prueba resume | Misma reserva que la rama inmediata. Los competidores con prueba fresca reciben 409 sin recurso. Una firma HTTP ya usada se rechaza. |

Las respuestas aplican `Cache-Control: private, no-store` y conservan las dimensiones de `Vary` junto con los campos de pago y autorización del [protocolo](architecture/01-protocol.md), incluido `Cookie`. No configurar capas posteriores que sustituyan estas políticas. El token de cierre y las credenciales quedan en el backend. Una reserva incierta bloquea nuevas ejecuciones. La garantía cubre como máximo una ejecución del recurso, incluso si se pierde la respuesta HTTP.

## Interoperabilidad comprobable

Ejecutar `pnpm test` y `pnpm test:db` con Docker. La [suite de integración](../apps/signer/test/sponsorship.test.mjs) levanta Express y Hono, facilitador, firma mTLS y PostgreSQL. Adapta la URL HTTPS de prueba a servidores locales y simula la cadena. Usa `@x402/core` 2.34.0 para validar esquemas y codificación de los mensajes. El perfil `tollguard-stacks-standard-v1` y la red de testnet `stacks:2147483648` requieren el adaptador y una wallet Stacks compatible. La prueba de los sobres no demuestra que un interceptor genérico sepa firmar el memo Q o reanudar la compra. Consultar el [perfil de integración](architecture/05-integration.md) y las [salidas locales](../evidence/m1/README.md).
