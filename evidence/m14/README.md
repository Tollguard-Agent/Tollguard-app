# M14 · Cierre del sandbox público en Stacks testnet

El piloto completó una compra Standard con patrocinio administrado y entrega única el 21 de diciembre de 2026. La ventana autorizada de 168 horas termina el 28 de diciembre a las 03:14:22 UTC. Para conocer el estado actual consultar [la política del comercio](https://sandbox.tollguard.dev/v1/sandbox). La [guía de la demo](../../apps/sandbox/README.md) incluye una comprobación sin gasto.

| Hito | Resultado y evidencia |
| --- | --- |
| M14.1 | [Migración de PostgreSQL](amplify-m14-1.json) en us-east-2. Las tres identidades del piloto anterior recibieron ACCESS_DENIED en ambos entornos. |
| M14.2 | [Comercio independiente](sandbox-merchant.json) con ofertas de prueba y admisión cerrada. Los valores quoteOnly y broadcast de ese archivo corresponden a esa etapa. |
| M14.3 | [Coordinador](../../apps/worker/coordinator/worker.mjs) con reservas SQLite por wallet, alarmas y recuperación de respuestas perdidas. |
| M14.4 | [Firmante privado](../../apps/signer/cloud-authority.mjs) con wallet dedicada y diario independiente. El sponsor pagó 459 microSTX con nonce 0. |
| M14.5 | [Observador](../../apps/worker/coordinator/observer.mjs) con validación de la transferencia canónica y dos confirmaciones antes de entregar. |
| M14.6 | [API del comercio](../../apps/worker/cloudflare/cloud-api.mjs) y [Worker público](../../apps/sandbox/worker.mjs). El comprador usa el SDK y una clave temporal sin API key. |
| M14.7 | [Pruebas de fallos y límites](../../packages/protocol/test/cloud.test.mjs), [aislamiento por comercio](../../infra/amplify-api/test-sandbox.mjs) y [CI del piloto](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50720469502). |
| M14.8 | [Compra, recibo resumido y retirada del túnel](cloud-purchase.json). La entrega devolvió 200 y el intento repetido devolvió 409 PAYMENT_REPLAY. |

## Conciliación

El [pago previo de M13](../m13/agent-pass.json) consumió una compra y 479 microSTX el mismo día UTC. Ambos diarios de M14 contabilizan ese uso durante el día de transición. Con el pago nuevo suman 938 de 50.000 microSTX y dos compras para el pagador del piloto. Las dos wallets de patrocinio mantienen nonces independientes.

La primera solicitud de M14 quedó denegada sin txid ni gasto. El motivo exacto no quedó registrado. La segunda produjo [una transferencia de 125 sats en el bloque 1379177](https://explorer.hiro.so/txid/0xda3eb7cb404cea7c522be138cf24d321d2a606a57ec637aba19e925b91b38d39?chain=testnet). El saldo del pagador pasó de 9.125 a 9.000 sats. Tras un 503 de estado, la actualización asíncrona devolvió 200 con reconciling y después confirmed con 13 confirmaciones. La entrega permaneció en served.

Los registros describen pruebas históricas. El cierre de la ventana impide nuevas compras. Los permisos de servicio tienen su propio vencimiento. Los archivos contienen identificadores públicos y la huella del pase. La clave del comprador, los diarios privados y el contenido del pase quedan fuera de Git.

## M14.9 y M14.10 · Comprador del equipo

[Resumen de Lucas](lucas-0.1.2.json) · [Transacción](https://explorer.hiro.so/txid/0xadad5403ec320a77cbbacce8d35f2b73fe9beac8bd4ffd2d492ade293783a0d4?chain=testnet) · [Release probada](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.2)

El 21 de diciembre de 2026 la wallet de Lucas pagó 125 sats en testnet. La traza interna por payId y la transacción coinciden en txId, nonce del sponsor 1 y comisión de 946 microSTX. El intento anterior quedó denegado antes de la transmisión. El motivo específico histórico sigue sin conocerse.

El apartado buyerReport resume la sección 8 del informe del comprador. En Windows con Node 24.12.0 Lucas registró 182 pruebas unitarias aprobadas, 10/10 en nivel 1 y 9/9 en cada uno de los niveles 3 y 4. Observó 200, confirmed y served al recuperar la misma operación. El SDK detuvo un segundo intento local sin HTTP. El servidor rechazó otra solicitud firmada con 409 PAYMENT_REPLAY. La cadena demuestra el movimiento de sBTC. La entrega y el replay se atribuyen al informe del comprador. El original JSON y el video no se incluyen aquí.

La recuperación se hizo con resume en 0.1.2 después de SETTLEMENT_UNCERTAIN. El cambio de espera de M14.10 se prueba en [regresiones locales](../../packages/sdk/test/buyer.test.mjs). Esta compra histórica no certifica la versión en desarrollo.

[Extracto de regresiones M14.10](m14-10-tests.log) ejecutadas con `pnpm test` en macOS. De 112 pruebas, 111 pasaron y se omitió la comprobación nativa de ACL de Windows. No se efectuó otra compra ni se repitió el conjunto de pruebas del comprador. Las pruebas de conciliación y errores usan transporte simulado, con firma de origen y diario local.

## Compra del equipo con la versión 0.1.3

[Evidencia original de Lucas](lucas-0.1.3.json) · [Transacción](https://explorer.hiro.so/txid/0x5cc30928f9c6b03a8ce1df4f913f1aa51c28b0ed238ba82c463dc02e993bad48?chain=testnet) · [Release probada](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.3)

El 24 de diciembre de 2026 la misma wallet pagó otros 125 sats en testnet, con el SDK 0.1.3 instalado desde npm en Windows y Node 24.12.0. El sponsor pagó 459 microSTX y el saldo STX del comprador no cambió. El comando `npm run demo` del kit del comprador hizo el recorrido completo en una sola ejecución:

1. Un GET anónimo recibió 402 con `private, no-store` y Vary.
2. Un tope de 124 sats se rechazó con LIMIT_EXCEEDED, sin leer nonces ni firmar.
3. Con una sola firma de la wallet, el estado pasó por pending, submitted, included con una confirmación y confirmed con dos.
4. La entrega respondió 200 con `private, no-store` y Vary, y el estado quedó en served.
5. El SDK detuvo un segundo intento con ALREADY_DELIVERED, sin HTTP. El servidor rechazó otra solicitud firmada con 409 PAYMENT_REPLAY.

El JSON es el archivo que escribió el kit, sin la vista previa del pase. La cadena demuestra el movimiento de sBTC y la comisión. Los estados, la entrega y el replay se atribuyen al informe del comprador. No se incluye traza interna del operador. Según el registro de despliegue del operador, el observador en servicio correspondía al commit [7c28c58](https://github.com/Tollguard-Agent/Tollguard-app/commit/7c28c58), posterior a la release. El kit del comprador no forma parte de este repositorio.
