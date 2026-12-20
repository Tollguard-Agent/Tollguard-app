# M08 · Cobro Strict con el Modelo A

La [integración HTTP](standard-http.md) mantiene las mismas rutas GET, pruebas de compra y reserva única de entrega. En Strict el emisor firma Q y el pagador autoriza la llamada a Settlement. El comprador no necesita una API key. Standard sigue siendo el modo predeterminado.

## Configuración de confianza

Usar una política de comercio, un sponsor y un despliegue de confianza previamente verificados. Un registro de escritor contiene exactamente cinco campos. El siguiente ejemplo usa valores de configuración del integrador.

```ts
const writer = {
  contract: config.settlementPrincipal,
  version: 1,
  guard: config.guardPrincipal,
  generation: 1,
  issuerKeyId: config.issuerKeyId,
}
```

- El principal identifica el contrato completo de Stacks. Comprobar fuentes, red, dominio y generación antes de autorizarlo. El identificador del emisor es SHA-256 de los bytes de su clave pública comprimida en hexadecimal. Mantener la clave privada de emisión separada de las wallets y fuera del repositorio.
- Aplicar `pnpm db:up`. La [migración 006](../packages/storage/migrations/006_strict.sql) mantiene Standard con `strict_deployment` nulo. Para Strict, administrar el objeto writer en la fila correspondiente de `resource_policies.strict_deployment`. No incluir expiryHeight. La política conserva precio, receptor, sponsor y origen público. La API interna toma el destino de PostgreSQL.
- La API usa `TOLLGUARD_TESTNET_NODE` y `TOLLGUARD_ISSUER_CONFIG`. Este último apunta a un JSON privado con una lista de entradas `{operatorId, keyFile, writers: [writer]}`. El emisor de referencia lee el archivo de clave privada hexadecimal de Stacks y solo firma ofertas tipadas para esos escritores y operador. Se ejecuta dentro de la API local. La interfaz Issuer admite otra implementación. Mantener los permisos del archivo limitados al servicio.
- El [firmante del sponsor](../packages/sponsorship/README.md) necesita su propia lista `policy.writers` con los mismos campos. Una lista ausente rechaza Strict. Mantener las políticas de comerciantes, presupuestos y rutas de M04. Configurar también el nodo de lectura del observador. La ejecución de pruebas locales no requiere habilitar la difusión.

## Integración

Usar protect y paymentStatus desde `@tollguard-stacks/express` o `@tollguard-stacks/hono` con el backend de [M06](standard-http.md).

```ts
app.get('/daily', protect({
  ...backend, mode: 'strict', path: '/daily', resource: 'daily',
  version: 1, amountSats: 125n, waitMs: 1500,
}, async () => Response.json(await dailyReport())))
app.get('/v1/payments/:payId', paymentStatus(backend))
```

En el [SDK del comprador](../packages/sdk/README.md) fijar la política de confianza antes de solicitar la oferta. La versión del recurso es independiente de la versión del escritor.

```ts
const client = createTollguardClient({
  ...buyerConfig,
  resources: {
    '/daily': {
      resource: 'daily', version: 1, mode: 'strict', depth: 2,
      payee: config.payee, sponsors: { byos: config.sponsor },
      settlement: writer, currentHeight: () => chain.canonicalHeight(),
    },
  },
})
const result = await client.get('/daily', { operationId: job.id, maxSats: 125n })
```

Para Managed usar la entrada managed con el principal aprobado. Conservar el operationId y el almacén local para reanudar un 202. El comprador rechaza una consulta de estado cuyo guard, contrato, versión, generación, emisor o vencimiento difieran de la compra.

## Seguridad y rotación

1. El emisor verifica la prueba temporal y consulta G1 en la punta y en el bloque anterior. Ambos deben autorizar al escritor. Exige dominio correcto, guard activo y K libre. Fija E en la altura observada más 24. La oferta y su firma se guardan juntas antes de devolver el 402.
2. La API y el firmante reconstruyen la llamada, las firmas y postcondiciones. El margen mínimo es de cuatro bloques. El trabajador vuelve a consultar G1 antes de transmitir. Si hay incertidumbre después de firmar, conserva el intento en review para conciliación.
3. El observador comprueba los bytes firmados, el resultado exitoso y el evento print del guard con K, Q, escritor, generación y altura exactos. Debe preceder a la transferencia sBTC autorizada en esa transacción. Usa la altura de inclusión para comparar con E. Mantiene los controles de ascendencia, frescura y reorganización de [M05](../apps/worker/README.md).
4. Para rotar, habilitar primero los nuevos escritores en G1 y en las listas de confianza. Cambiar la política de emisión y actualizar la configuración del comprador para compras nuevas. Conservar los permisos de patrocinio previos durante el drenaje. Las compras existentes recuperan la oferta original, incluso si cambia la modalidad. Un retiro posterior no invalida una inclusión canónica previa. Seguir el [procedimiento de rollback](../contracts/README.md) para restaurar una versión.

## Verificación local

Ejecutar `pnpm test`, `pnpm test:db` y `pnpm contracts` con Node 24, Docker, OpenSSL y Clarinet 3.7.0. La [prueba HTTP](../apps/signer/test/sponsorship.test.mjs) usa firmas reales locales, PostgreSQL y mTLS. En los casos BYOS se ejecutan en [Simnet](../apps/signer/test/strict-simnet.mjs) los argumentos extraídos de las transacciones firmadas y se reconstruye el evento desde el registro leído en G1. La prueba configura el dominio y simula el sponsor en una copia temporal, con token de prueba. Bloques, difusión y respuestas del indexador se simulan. El [siguiente hito](M1.md) requiere revisar el despliegue y comprobar el patrocinio y los eventos reales en testnet.
