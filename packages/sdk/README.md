# SDK comprador · M03

El submódulo `@tollguard/sdk/buyer` está diseñado para agentes Node 24 con SQLite local. El comprador usa su wallet Stacks y una clave temporal Ed25519 por compra. No se registra en Tollguard ni recibe credenciales de comercio. Esta versión de desarrollo funciona con el perfil de testnet de [M01](https://github.com/zzzbedream/Tollguard-app/blob/main/packages/protocol/README.md).

## Integración

Configurar una vez por aplicación, agente y entorno. Los valores de confianza del ejemplo provienen de la configuración del integrador. Verificar el dominio, receptor, sponsor, precio máximo y versión de recurso por un canal independiente del 402. Proporcionar una clave aleatoria de 32 bytes desde el gestor de secretos y una ruta absoluta en una carpeta local privada y persistente. Mantener la misma clave y archivo al reiniciar.

```ts
import { createTollguardClient, openPurchaseStore, stacksWallet } from '@tollguard/sdk/buyer'

const store = openPurchaseStore({
  path: config.sqlitePath,
  key: await secrets.readBuyerKey(),
  agentId: config.agentId,
  create: provisioningFirstInstall,
})

const wallet = stacksWallet({
  publicKey: account.publicKey,
  nextNonce: () => account.nextNonce(),
  async authorize(signer, terms) {
    await account.approvePayment(terms)
    await account.signOriginOnly(signer)
  },
})

const client = createTollguardClient({
  origin: 'https://reports.example',
  network: 'testnet',
  operatorId: config.operatorId,
  merchantId: config.merchantId,
  wallet,
  store,
  resources: {
    '/daily': {
      resource: 'daily', version: 1, mode: 'standard', depth: 2,
      payee: config.payee,
      sponsors: { managed: config.sponsor, byos: config.ownSponsor },
    },
  },
})

const result = await client.get('/daily', { operationId: job.id, maxSats: 250n })
```

En este ejemplo `account`, `job`, `config`, `secrets` y `provisioningFirstInstall` pertenecen al integrador. La wallet programable autoriza el gasto y llama a [TransactionSigner.signOrigin](https://docs.stacks.co/reference/stacks.js/stacks-transactions/signing/transactionsigner) dentro de su entorno. También se puede implementar `BuyerWallet` con una wallet externa que reciba bytes y devuelva bytes firmados sin transmitir. El SDK reconstruye la transacción para comprobarlos antes de enviarlos. El integrador coordina los nonces de la wallet entre compras diferentes.

Para permitir únicamente BYOS incluir solo `byos` en `sponsors`. Para Strict usar `mode: 'strict'`, añadir `settlement` con contract, version, guard, generation e issuerKeyId de confianza y proporcionar `currentHeight()` desde un lector canónico. El SDK exige cuatro bloques de margen antes y después de firmar. Una oferta ya admitida se sigue con sus términos originales aunque cambie la configuración.

## Recuperación

Usar una referencia local estable y única por intención. El SDK nunca la transmite. Si se pierde la respuesta, reabrir el almacén sin `create` y ejecutar `await client.resume(job.id)`. Para esperar varias consultas usar `await client.wait(job.id, signal)`. La espera respeta Retry-After y limita a dos minutos la programación de consultas. Cancelar detiene el seguimiento. Cada solicitud tiene su propio timeout de 15 segundos.

| Resultado | Acción |
|---|---|
| `delivered` | Leer `result.response` y conservar `result.receipt`. El SDK verifica los campos del recibo, sin afirmar finalidad de cadena. El contenido se carga completo en memoria y no se guarda en SQLite. |
| `pending` | Conservar operationId y reanudar tras retryAfterMs. Solo se consulta estado y, si está confirmado y disponible, se solicita el recurso con una prueba nueva. |
| `rejected` | Revisar precio, wallet y políticas. Usar otra referencia únicamente para una compra nueva deliberada. |
| `review` | Detener reintentos económicos. Consultar la misma operación ante incertidumbre de transporte. Si falta la clave, la firma quedó indeterminada o se perdió el contenido ya ejecutado, conciliar con el comercio. |

Una caída antes de autorizar deja un borrador. `resume` devuelve `AUTHORIZATION_REQUIRED` y `get` con los mismos parámetros permite recuperar la oferta. Una caída durante la firma deja `SIGNATURE_UNCERTAIN`. Si ya se guardó el resultado firmado, la recuperación únicamente consulta estado. La referencia no se sustituye automáticamente. Una operación cerrada conserva una marca sin el cuerpo de respuesta. Solo llamar a `store.close()` al terminar los consumidores del archivo.

## Persistencia y límites

- [SQLite de Node](https://nodejs.org/api/sqlite.html) guarda registros cifrados y autenticados con AES-256-GCM mediante [node:crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html). La clave de protección procede del operador. El modo del archivo es 0600. Aplicar permisos privados también al directorio y las copias de seguridad.
- Crear solo en el aprovisionamiento inicial. La apertura falla ante archivos ausentes, otra clave, otro agente o versión de esquema desconocida. Conservar los archivos ante errores. No regenerar claves ni crear archivos de sustitución para continuar una compra.
- Dos procesos que comparten archivo compiten por revisión antes de firmar y antes de reanudar. Archivos distintos o restauraciones antiguas no ofrecen esa exclusión. Conciliar antes de reactivar un respaldo. Eliminar el secreto de compra de las operaciones cerradas en la primera apertura después de siete días. Las compras ambiguas requieren resolución.
- En M03 se registra la URL HTTPS exacta. `requestHash` calcula SHA-256 de GET, salto de línea y URL. El compromiso de recurso se deriva del nombre, dos puntos y versión decimal. Usar una ruta fija por representación y evitar parámetros duplicados. No usar un transporte con reintentos automáticos, redirecciones o interceptores que compren por su cuenta.

## Pruebas

`pnpm test` ejecuta [la suite del comprador](https://github.com/zzzbedream/Tollguard-app/blob/main/packages/sdk/test/buyer.test.mjs) con wallets efímeras, transporte simulado y dos procesos reales de Node. `pnpm test:db` añade [el puente de prueba](https://github.com/zzzbedream/Tollguard-app/blob/main/packages/sdk/test/merchant.mjs) hacia PostgreSQL. El puente verifica una oferta Standard y la consulta firmada tras una respuesta ambigua. La [integración M04](https://github.com/zzzbedream/Tollguard-app/blob/main/apps/signer/test/sponsorship.test.mjs) añade la orden de pago Standard y la firma del sponsor. M05 incorpora [deliverStandard y observación](https://github.com/zzzbedream/Tollguard-app/blob/main/apps/worker/README.md) en el servidor del comercio. [M06](https://github.com/zzzbedream/Tollguard-app/blob/main/docs/standard-http.md) incorpora protect, paymentStatus y routeX402. [M08](https://github.com/zzzbedream/Tollguard-app/blob/main/docs/strict-http.md) añade la emisión y recuperación Strict. Ninguna prueba envía fondos.

## Consulta sin entrega

Con Node 24 y los mismos datos de la integración anterior, usar `await client.inspect(job.id)`. La consulta emite una prueba de estado con la clave temporal local. No pide firma de pago ni reanuda el recurso. Al terminar una compra nueva, la prueba queda disponible durante siete días en el almacén cifrado. Las compras cerradas con versiones anteriores pueden carecer de términos y devolver `NO_STATUS_PROOF`. El resultado solo contiene datos de estado, sin claves ni cabeceras firmadas.
