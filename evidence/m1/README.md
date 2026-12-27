# Evidencia M1

## Verificación local preliminar

- [SDK, API, Express y Hono](tests.log) · `pnpm test`.
- [Clarinet y Simnet](simnet.log) · `pnpm contracts`.
- [Inventario para Andrea](../../docs/OSS.md) · `pnpm inventory`.

## M01 · Resultados previos a la integración

- [Suite del monorepo](m01-tests.log) · 24 pruebas, incluidas cuatro combinaciones de firma sin difusión y medición con proxy de loopback.
- [Comparación Clarity y TypeScript](m01-clarity.log) · bytes de consenso y hash en los dos modos.
- [Consulta pública del token](m01-token.log) · red, altura y hash del código consultado mediante `pnpm check:testnet`. Sin transferencia.
- [Alcance y reproducción](../../packages/protocol/README.md). Evidencia de desarrollo local anterior al SHA de release.

## M02 · Prueba local de persistencia

[Salida de PostgreSQL](m02-postgres.log) obtenida con `pnpm test:db`. Dos instancias HTTP en el mismo proceso, pools independientes, 32 solicitudes simultáneas y una oferta persistida. Incluye reinicio de las instancias, cambio de precio, revocación y reasignación de evento. La prueba deja la exclusión de pagos y entregas para M04–M06.

## M03 · Comprador y recuperación

- [Suite del monorepo](m03-tests.log) · 43 pruebas, incluidas 19 del comprador. Firma local con Stacks.js, dos procesos sobre SQLite, reanudación con 202, cambio de política, pérdida de clave y rechazo de respuestas ambiguas.
- [Integración PostgreSQL](m03-postgres.log) · Oferta y consulta firmada con dos réplicas. Rechazo de nonce repetido y clave ajena. La simulación de comercio detiene el pago antes de admitirlo.
- [Reproducción y límites](../../packages/sdk/README.md). Las pruebas no acreditan liquidación de testnet ni publicación de paquetes.

## M04 · Patrocinio Standard

- [Pruebas de Docker y mTLS](m04-postgres.log) · Ocho escenarios del patrocinador y una integración de almacenamiento. Managed y BYOS con claves efímeras, saldos deterministas, concurrencia, reinicio de la autoridad y pérdida de respuestas. Sin difusión pública.
- [Suite general](m04-tests.log) · 44 pruebas, incluido el tratamiento del error de saldo STX del sponsor por el SDK.
- [Lecturas de testnet](m04-testnet.log) · Comprobación de tipos de saldo disponible del pagador y del sponsor, nonces, mempool y estimación de una llamada sin firmar. El valor de la comisión es una muestra variable. La prueba exige que la difusión esté deshabilitada.
- [Operación y límites](../../packages/sponsorship/README.md) · Evidencia de desarrollo anterior a la release. No acredita la inclusión de un pago sBTC ni la entrega del recurso.

## Registro de ejecución

Seguir [06 · Plan de implementación](../../docs/architecture/06-implementation.md). Separar los 78 ensayos de diseño, las 16 combinaciones de integración y los cuatro recorridos públicos previstos. Anotar por caso ID, entorno, fecha UTC, SHA, versiones, comando, resultado esperado y observado, veredicto y hash del adjunto. Los logs preliminares no acreditan estas pruebas.

## Cobertura de patrocinio

Registrar resultados según [la matriz del SDK](../../docs/architecture/05-integration.md) por modo de liquidación, modalidad de comisión, framework y respuesta inmediata o 202. Distinguir la evidencia local de la pública. Identificar pagador, sponsor efectivo, coste STX y txId de prueba para Managed y BYOS. Incluir rechazo de Self-Paid sin solicitar firma. Eliminar identificadores internos, credenciales y pruebas de entrega.

## Adjuntos requeridos antes de cerrar

- [x] Tag, SHA y release pública. [v0.1.3](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.3), commit `f5fe8da`.
- [ ] URL de origen acordada y redirección verificada, o excepción aprobada por escrito.
- [x] Salida de `pnpm check:brand` y revisión de paquetes publicados, documentación y dashboard. El control corre en [M1](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51701085110) y el [dashboard](https://app.tollguard.dev/) sirve la versión de `main`.
- [x] Enlaces npm con versión y pruebas de instalación limpia. [Paquetes 0.1.3](../../docs/M11-release.md) y [run de la publicación](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50886526822).
- [x] Direcciones e IDs de contratos y enlaces al explorador público de testnet. [G1 y V1](m09-testnet-deployments.json).
- [x] TxId de pago sBTC firmado por el pagador, enlace y evento de transferencia. [Diez pagos](payments.json) y [compra del 24 de diciembre](../m14/README.md).
- [x] Runs de GitHub Actions y artefactos del mismo SHA. [M1 candidate](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51689437978) y su artefacto sobre `f856c8c`. [M1](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51701085110) sobre `3161f04`, que agrega documentos, evidencias y el script que las comprueba.
- [x] Docker Compose, nginx y reglas Cloudflare junto a salidas de caché, replay y fallas. [M10](m10/README.md) y [salida de Docker](m11/docker.log).
- [ ] Video corto que muestre 402, firma del pagador, estado, 200, rechazo del reenvío y explorador.
- [x] Inventario OSS regenerado con el lockfile final y avisos de licencia revisados. [Inventario](../../docs/OSS.md). El CI lo regenera y falla si hay diferencias.

Cada evidencia externa debe incluir fecha UTC, red, versión, comando reproducible y resultado. Eliminar credenciales, cookies, tokens y firmas reutilizables.

## M05 · Observador y entrega Standard

[Pruebas generales](m05-tests.log) y [PostgreSQL](m05-postgres.log) con `pnpm test` y `pnpm test:db`. Con firmas reales locales y cadena simulada se verifican profundidades 1 y 2, recibos inválidos, indisponibilidad, caducidad, bifurcaciones, recuperación del SDK y pérdida de respuesta. La carrera sobre dos réplicas produce una ejecución y 99 conflictos. Una reserva perdida impide volver a ejecutar el recurso.

[Lectura de testnet](m05-testnet.log) con el adaptador de [M05](../../apps/worker/README.md). Se contrastaron dos bloques contiguos y el formato de un evento público ajeno al proyecto. Sigue pendiente la evidencia de un pago patrocinado propio.

## M06 · Express, Hono y x402 v2

[Suite general](m06-tests.log) y [pruebas HTTP con PostgreSQL](m06-postgres.log). Reproducir con `pnpm test` y `pnpm test:db`. Los servidores locales usan Express 5.3.0, Hono 4.13.27 y el adaptador de Node 1.19.9. La prueba usa los esquemas de oferta y solicitud de pago y los codecs HTTP de `@x402/core` 2.34.0 con Stacks.js 7.8.0. Los tamaños registrados son bytes de los valores Base64, excluidos los nombres de los headers.

Se ejercitan el pago inmediato con Managed y BYOS, el 202 con consulta firmada y reanudación en la otra réplica, el rechazo de un memo cambiado y la competencia entre entrega inmediata y reanudaciones. Se comprueba caché privada y preservación de Vary incluso con una política pública previa. La cadena y el envío son simulados. [Guía y límites de compatibilidad](../../docs/standard-http.md).

## M07 · Modelo A, seguridad y costes

[Simnet](m07-simnet.log) · `pnpm contracts`. Incluye 125 comprobaciones de la matriz, mediciones por llamada, firmas locales de Stacks.js y la comparación de Q entre TypeScript y Clarity. [Protocolo](m07-protocol.log) · `node --test packages/protocol/test/*.test.mjs` tras compilar el monorepo.

Las dos versiones comparten G1. Se ejercitan replays en ambos órdenes, fallos del token, pausa, retiro exclusivo, rotación, revocación, rollback, sellado y una sucesión G2 aislada con fallo de lectura. Los resultados positivos usan sponsor simulado y token de prueba. Los identificadores de transacción son de firmas sin difusión. La reversión nativa por postcondiciones de U05 y la liquidación pública siguen pendientes. Ver [alcance y costes](../../contracts/README.md) y [manifiesto local](../../contracts/simnet.json).

## M08 · Strict de extremo a extremo

[Pruebas generales](m08-tests.log), [integración con PostgreSQL](m08-postgres.log) y [regresión de Clarity](m08-simnet.log). Ejecutar `pnpm test`, `pnpm test:db` y `pnpm contracts`. La [guía](../../docs/strict-http.md) detalla la configuración y las limitaciones de la simulación.

La matriz cubre Express y Hono, Managed y BYOS, reanudación tras rotación, rollback, pérdida de canonicidad y carrera de 32 solicitudes. Los casos BYOS comprueban en Simnet el saldo, la lectura de G1 y el rechazo del segundo consumo. Se prueban la denegación de un escritor desconocido y la revocación antes de firmar o transmitir. Las firmas son locales, la transmisión y la cadena pública están simuladas.

## M10 · Entregable 9

[Replay, caché en origen, nginx y Cloudflare, fallos y restauración](m10/README.md).

## M11 · Candidata local

[Dashboard, consulta de compra, distribución, licencia y verificaciones](m11/README.md).

## M14.10 · Conciliación de pagos públicos

[Índice de diez pagos de testnet](payments.json) con seis pagos del piloto y demo, [M13](../m13/agent-pass.json), [M14](../m14/cloud-purchase.json) y dos de Lucas con [0.1.2](../m14/lucas-0.1.2.json) y [0.1.3](../m14/lucas-0.1.3.json). Los dos débitos que N2.9 no reconoció en el inventario antiguo corresponden a M13 y M14. Los pagos de Lucas pertenecen a otra wallet. El índice enumera los casos documentados, no el historial completo de cada wallet.

Desde la raíz, `node scripts/m1-payments.mjs` comprueba IDs únicos, importe, topes y correspondencia con los archivos. Con `--write` regenera el índice. Con `node --use-system-ca scripts/m1-payments.mjs --hiro` contrasta en modo lectura los diez registros con la API pública de testnet, sin wallet. El 25 de diciembre de 2026 a las 00:07 UTC pasaron los diez controles de bloque, resultado canónico, comisión, patrocinio y transferencia del activo desde el pagador. Los identificadores de destinatario y sponsor se comparan cuando figuran en el archivo de origen. La comprobación externa requiere red y queda separada del CI local.
