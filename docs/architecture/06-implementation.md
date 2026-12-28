# 06 · Decisiones técnicas de M1

> **Design document, written before the implementation (December 2026), in Spanish.** For the current status see the [M1 matrix](../M1.md). El estado actual está en la [matriz de M1](../M1.md).

[Índice](README.md) · Revisión 1.0 · Línea base de ingeniería para testnet · [Primeros resultados M01](../../packages/protocol/README.md)

El primer resultado a demostrar es que un agente sin cuenta compra una lectura, firma una sola vez y recupera su operación tras reiniciar. Un segundo proceso compite por el mismo recurso y solo uno consigue ejecutarlo. Después se repite con sponsor propio y con contratos intercambiables.

Este documento resuelve las opciones técnicas de 01–05 para el piloto. Los parámetros son decisiones iniciales de ingeniería sujetas a pruebas. Los criterios de aceptación están en [M1](../M1.md).

## 1. Alcance cerrado

| Área | Decisión para construir | Límite |
|---|---|---|
| Producto | GET HTTPS sin cuerpo, recurso versionado, precio fijo positivo en sats, un pagador, un receptor, sBTC de Stacks testnet. Consumer sin API key, Merchant y Platform con permisos de servidor por comercio. | Sin reparto, custodia, comisión de protocolo, mainnet ni operaciones de escritura del comprador. |
| Distribución | Un monorepo pnpm, Node 24, TypeScript estricto, Clarity 3 y epoch 3.1 como base local a verificar contra testnet. Facilitador, observador, patrocinio, firmante de referencia, migraciones, SDK, adaptadores, dashboard básico y manuales abiertos. | Facturación, soporte y administración comercial avanzada quedan fuera de M1. Ninguna dependencia privada para operar. |
| Operación | Mismos artefactos para instalación propia y administrada. API modular, worker independiente, PostgreSQL, firmante aislado. Docker Compose para referencia y piloto en host controlado por el equipo. GitHub para CI y releases, Cloudflare delante del origen de pruebas, Amplify para sitio estático según [infraestructura](../../infra/README.md). | El dashboard muestra marca, red, versión, contratos, enlaces y datos de demostración. Permitir consulta de estado y exportación básica con prueba de compra válida en el origen autorizado. Sin secretos, firma, consultas por ID público ni panel comercial. Alojamiento productivo fuera del hito. |
| Pago | Standard y Strict con Managed y BYOS. Exigir en Q modalidad y principal exacto en las cuatro combinaciones. Sponsor y pagador con identidades distintas en las pruebas. | Self-Paid ausente de ofertas y rechazado antes de firmar. La rotación solo reasigna ofertas nuevas. Las antiguas esperan a su sponsor o pasan a revisión. |
| Cliente | Agente Node, wallet programable de referencia con [Stacks.js](https://docs.stacks.co/reference/stacks.js/stacks-transactions/signing/transactionsigner) que devuelve origen patrocinado firmado sin transmitir. SDK con transporte fetch dedicado y adaptador opcional para x402 core. | Navegador, axios y wallets que difunden al firmar quedan fuera del soporte inicial. Documentar cada versión efectivamente ensayada. |
| Distribución npm | SemVer con Changesets en grupo fijo para SDK, Express y Hono. Raíz, servicios y herramientas internos privados en npm. | Apache-2.0 para el código, los contratos y la documentación propia. |

## 2. Contratos entre componentes

### Compra y continuidad

1. El SDK asocia la operación local a un purchaseId aleatorio de 32 bytes y una clave Ed25519 por compra. Persistir antes del primer GET en SQLite local con control de acceso por agente y clave privada cifrada mediante un almacén de secretos del operador. Una única operación activa por referencia. Fallar antes de gastar si no se puede guardar y recuperar. Mantener la wallet separada.
2. Aplicar [RFC 9421](https://www.rfc-editor.org/rfc/rfc9421.html) con biblioteca mantenida, algoritmo ed25519 y una prueba nueva por solicitud. Cubrir método, URI pública completa y los headers de [01](01-protocol.md) de compra, pagador, clave y pago o reanudación según la operación. Incluir comercio y operación mediante campos firmados `Tollguard-Merchant` y `Tollguard-Operation` contrastados con la ruta. Rechazar duplicados, campos incompatibles y redirecciones. Verificar firma antes de reclamar nonce de 16 bytes por clave en PostgreSQL. Incluir `created`, `expires` y `nonce`.
3. El comercio obtiene una oferta inmutable. Con la misma referencia y términos devuelve la misma oferta. Ante conflicto devuelve 409. La referencia se resuelve antes de seleccionar la versión activa. El GET de descubrimiento sin prueba solo informa capacidades. La compra autorizable usa el perfil privado x402 v2 de [05](05-integration.md), `exact`, `upfront` y método específico por modo. Nunca inventar un identificador público de red. Fijar el valor de testnet y el activo en los vectores del manifiesto tras verificarlos. Sin identificador interoperable comprobado, declarar el perfil experimental.
4. La wallet valida y firma el origen. Persistir la fase de firma antes de invocarla y guardar el resultado protegido antes de enviarlo. Ante interrupción incierta consultar el intento y detener cualquier nueva firma. El cliente repite el GET con PAYMENT-SIGNATURE. El facilitador valida bytes, términos vinculados, vigencia, saldos, permisos y cuota. Un 202 exige admisión durable. Guardar txId final antes de transmitir.
5. Tras 202 consultar `GET /v1/payments/{payId}` en el comercio con nueva prueba, respetar Retry-After y reanudar con Tollguard-Resume sin firma económica adicional. Usar los resultados de 05. `delivered` requiere contenido recibido, `pending` permite seguimiento, `rejected` exige certeza de ausencia de operación pendiente y `review` detiene automatismos. Un estado served sin cuerpo recibido pasa a revisión.

### Vinculación de los términos y ejecución

- Usar [la tupla de 01](01-protocol.md) con K permanente por red, identificadores de dominio, comercio y payId de 32 bytes cada uno, principales Clarity, enteros uint y campos opcionales explícitos. Q es SHA-256 de la serialización de consenso de la tupla. Comprometer la clave con SHA-256 de sus 32 bytes públicos. Probar igualdad byte a byte TypeScript–Clarity, límites, ausencias y mutación individual de todos los términos. Reservar los valores de versión y códigos de modo en un único esquema versionado.
- Standard llama al token con Q como memo. El verificador y el observador comprueban sponsor y transferencia. La exclusión depende del registro compartido. Un envío externo con otro sponsor o fuera de plazo puede mover fondos y exige conciliación. La caducidad HTTP por sí sola no cancela una transacción.
- Strict llama directamente al Settlement firmado. El emisor autoriza Q con firma secp256k1 recuperable validada contra la clave de esa versión. Validar origen, llamada directa, destino, token, generación, E y [tx-sponsor?](https://docs.stacks.co/reference/clarity/keywords) igual al principal comprometido. Consumir K en G1 y transferir en una operación atómica. Verificar postcondiciones restrictivas, evento de consumo y transferencia efectiva. Aplicar [02](02-contracts.md) para convivencia, emergencia y sucesión.
- Manifiesto por red y versión con chain ID, token y activo exactos, ABI, fuentes y hashes, emisor, guard, escritores, generaciones, alturas, administración y transacciones de despliegue. Verificar contra nodo y fuente publicada antes de habilitar una ruta. Separar emisor, sponsor, despliegue y administración. Guardián independiente solo pausa. Cambios y reapertura con autoridad multifirma 2 de 3, revisión de dos personas y demora de 12 bloques para activaciones programadas. Permitir revocación de emergencia inmediata. G2 y sellado solo en ensayo aislado durante M1. Conservar G1 público y lectores V1 al activar V2.

### Política inicial del piloto

| Parámetro | Valor de partida | Prueba o acción al excederlo |
|---|---|---|
| Prueba HTTP | Vida máxima 60 s, tolerancia de reloj 5 s, nonce retenido hasta expiración más tolerancia. Presupuesto total de headers 12 KiB. | Probar bordes y 431 en toda la ruta. Si Strict excede el límite, revisar el formato antes de congelarlo. |
| Oferta | Admisión antes de 120 s UTC. Strict usa E igual a altura canónica de emisión más 24. Exigir al menos 4 bloques de margen al patrocinar. | Comprobar ambos límites por separado. En retiro exigir E ≤ R. No extender una oferta firmada. |
| Entrega | Profundidad Stacks 2 por defecto en ambos modos, 1 solo por política explícita comprometida en Q. Confirmar cambios administrativos a profundidad 2. | Probar N−1 y N, inclusión a E−1 y confirmación posterior. Sin promesa de finalidad Bitcoin. |
| Observación | Última verificación canónica de punta y ascendencia hace como máximo 30 s. | Datos antiguos, nodo desincronizado, fuentes divergentes o reorg llevan a conciliación. Congelar entrega y recomputar desde ancestro común. |
| Espera | Máximo 5 s para respuesta síncrona tras admisión, seguimiento automático hasta 120 s con espera incremental de 2 a 15 s respetando Retry-After. | Devolver pending al agotar espera. El worker continúa. La cancelación del cliente no cancela la operación. |
| Patrocinio | Una operación económica pendiente por dirección de sponsor. Topes obligatorios por intento, wallet, comercio y delegación por día UTC en microSTX. Presupuesto efectivo cero sin configuración. | El dueño del sponsor financia y asume las comisiones efectivamente cobradas, incluso en fallos. Los topes de testnet se registran antes de habilitar la firma. |
| Recuperación | Conservar clave hasta cierre terminal más 7 días, marca de cierre y exclusión sin secretos después. Logs operativos depurados 30 días. Evidencia pública sanitizada junto a la release. | Revisar pendientes diariamente. Clave perdida, pago tardío o ejecución incierta abren incidente. El operador coordina con el comercio y registra la resolución o la compensación manual acordada. Sin reembolso automático. |

Medir latencias de firma, inclusión, profundidad y entrega por modalidad, espera en cola y tamaño máximo real de headers. Registrar muestras y percentiles con su tamaño de muestra. Revisar los márgenes antes de la candidata. Los valores anteriores son hipótesis de testnet.

## 3. Límites transaccionales y recuperación

| Operación | Escritura durable | Si el proceso cae |
|---|---|---|
| Emitir | Unicidad por dominio, comercio y purchaseId, payId único, términos y Q inmutables. Publicar el 402 solo tras persistir oferta completa. | Recuperar por referencia. Una emisión parcial queda bloqueada hasta completar la misma versión. |
| Admitir | Transacción PostgreSQL condicional de issued a admitted, intento activo único, cuotas y trabajo de salida. Separar rechazo previo de resultado ambiguo. | Recuperar trabajo con versión y vencimiento de posesión. Ningún worker atrasado puede modificar un intento reasignado. |
| Patrocinar | Firmante separado con mTLS, orden tipada por attemptId y huella inmutable. Consulta por el mismo ID. Managed y BYOS comparten interfaz. Cada autoridad reserva saldo y nonce en su propio registro durable. | Repetir consulta. Otra huella con el mismo ID falla. Si el resultado es incierto mantener reserva y detener la cola afectada. |
| Difundir | Solo el facilitador transmite. Verificar firma final, persistir bytes protegidos y unicidad global de red y txId. | Buscar txId y nonces antes de retransmitir únicamente los mismos bytes si sigue autorizado. Sin reemplazo automático. |
| Observar | Guardar eventos deduplicados, hash, altura, cursor y proyección en la misma transacción. Separar éxito económico y entrega. | Volver a leer desde el último punto canónico. Tras reorg conservar entrega previa y abrir incidente si se pierde el pago. |
| Entregar | Una transición condicional a reserved por K tras comprobar permisos, recurso y evidencia reciente. Solo el ganador invoca al manejador. Registrar served o uncertain. | Sin reserva se permite reanudar con prueba fresca. Tras reserva sin certeza bloquear repetición, incluso al restaurar un respaldo. |

La garantía es como máximo una ejecución del recurso. No se puede probar recepción física del HTTP 200. Una prueba HTTP repetida se rechaza antes del pago. Para demostrar replay económico usar prueba HTTP fresca con el pago consumido y esperar 409 sin contenido. Conservar auditoría independiente de entregas para aislar ventanas perdidas al restaurar.

## 4. Pruebas y aceptación

- **Cada PR.** Instalar con lockfile congelado, revisar marca y enlaces, compilar, ejecutar pruebas y Clarinet, regenerar inventario y comprobar diferencias. Agregar PostgreSQL efímero y pruebas de carrera a partir de M02. Sin secretos de testnet en PR.
- **Integración.** Ejecutar los 78 casos definidos en [01](01-protocol.md), [02](02-contracts.md), [03](03-system.md), [04](04-security.md) y [05](05-integration.md). Registrar por separado las 16 combinaciones positivas de dos modos, dos sponsors, dos frameworks y dos respuestas iniciales. Añadir rechazo de Self-Paid sin firma. Probar 100 presentaciones concurrentes sobre dos réplicas con pruebas HTTP distintas. Exigir una ejecución, una transferencia aceptada y cero respuestas adicionales con contenido.
- **Red y proxies.** Ejecutar fallos inducidos en entornos controlados. Para cada framework contrastar origen, nginx y Cloudflare, cliente pagador y cliente ajeno, 402, 202, 200 y 409, Vary previo y ruta pública con HIT. Una ruta protegida con HIT o un control sin HIT impiden cerrar la prueba.
- **Candidata.** Fijar SHA en el repositorio definitivo antes de producir evidencia final. Repetir los recorridos públicos con ese código, comparar fuentes desplegadas y registrar los hashes. Vincular resultados externos mediante manifiesto adjunto a la release para evitar que incorporar los propios logs cambie el SHA validado.

Los nueve criterios y su evidencia están en la [matriz de M1](../M1.md) y en el [índice de evidencia](../../evidence/m1/README.md).
