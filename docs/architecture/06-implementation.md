# 06 · Decisiones técnicas y plan de implementación de M1

[Índice](README.md) · Revisión 1.0 · Línea base de ingeniería para testnet · [Primeros resultados M01](../../packages/protocol/README.md)

El primer resultado a demostrar es que un agente sin cuenta compra una lectura, firma una sola vez y recupera su operación tras reiniciar. Un segundo proceso compite por el mismo recurso y solo uno consigue ejecutarlo. Después se repite con sponsor propio y con contratos intercambiables.

El [acuerdo de M1](../M1.md) rige la aceptación contractual. Este documento resuelve las opciones técnicas de 01–05 para el piloto. Los parámetros son decisiones iniciales de ingeniería sujetas a pruebas. Si falla una premisa, registrar aquí el vector fallido, la alternativa, el impacto en pagos abiertos y la prueba de regresión antes de cambiar el perfil. Ninguna decisión autoriza gastar, otorgar licencias, publicar o desplegar.

## 1. Alcance cerrado

| Área | Decisión para construir | Límite |
|---|---|---|
| Producto | GET HTTPS sin cuerpo, recurso versionado, precio fijo positivo en sats, un pagador, un receptor, sBTC de Stacks testnet. Consumer sin API key, Merchant y Platform con permisos de servidor por comercio. | Sin reparto, custodia, comisión de protocolo, mainnet ni operaciones de escritura del comprador. |
| Distribución | Un monorepo pnpm, Node 24, TypeScript estricto, Clarity 3 y epoch 3.1 como base local a verificar contra testnet. Facilitador, observador, patrocinio, firmante de referencia, migraciones, SDK, adaptadores, dashboard básico y manuales abiertos. | Facturación, soporte y administración comercial avanzada quedan fuera de M1. Ninguna dependencia privada para operar. |
| Operación | Mismos artefactos para instalación propia y administrada. API modular, worker independiente, PostgreSQL, firmante aislado. Docker Compose para referencia y piloto en host controlado por el equipo. GitHub para CI y releases, Cloudflare delante del origen de pruebas, Amplify para sitio estático según [infraestructura](../../infra/README.md). | El dashboard muestra marca, red, versión, contratos, enlaces y datos de demostración. Permitir consulta de estado y exportación básica con prueba de compra válida en el origen autorizado. Sin secretos, firma, consultas por ID público ni panel comercial. Alojamiento productivo fuera del hito. |
| Pago | Standard y Strict con Managed y BYOS. Exigir en Q modalidad y principal exacto en las cuatro combinaciones. Sponsor y pagador con identidades distintas en las pruebas. | Self-Paid ausente de ofertas y rechazado antes de firmar. La rotación solo reasigna ofertas nuevas. Las antiguas esperan a su sponsor o pasan a revisión. |
| Cliente | Agente Node, wallet programable de referencia con [Stacks.js](https://docs.stacks.co/reference/stacks.js/stacks-transactions/signing/transactionsigner) que devuelve origen patrocinado firmado sin transmitir. SDK con transporte fetch dedicado y adaptador opcional para x402 core. | Navegador, axios y wallets que difunden al firmar quedan fuera del soporte inicial. Documentar cada versión efectivamente ensayada. |
| Distribución npm | SemVer con Changesets en grupo fijo para SDK, Express y Hono. Primera candidata 0.1.0 si está libre. Raíz, servicios y herramientas internos privados en npm. | Apache-2.0 como licencia objetivo de código, contratos y documentación propia. Titulares validan derechos y avisos antes de incorporar LICENSE y publicar. |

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
| Patrocinio | Una operación económica pendiente por dirección de sponsor. Topes obligatorios por intento, wallet, comercio y delegación por día UTC en microSTX. Presupuesto efectivo cero sin configuración. | El dueño del sponsor financia y asume las comisiones efectivamente cobradas, incluso en fallos. Acordar y registrar topes de testnet antes de habilitar firma. |
| Recuperación | Conservar clave hasta cierre terminal más 7 días, marca de cierre y exclusión sin secretos después. Logs operativos depurados 30 días. Evidencia pública sanitizada junto a la release. | Revisar pendientes diariamente. Clave perdida, pago tardío o ejecución incierta abren incidente. Cristian coordina con el comercio y registra resolución o compensación manual acordada. Sin reembolso automático. |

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

## 4. Secuencia de implementación por PR

Cada fila es una unidad revisable que puede dividirse manteniendo su criterio de salida. Cristian lidera el desarrollo. Lucas gestiona las dependencias externas indicadas. Los códigos remiten a los ensayos de 01–05. Son pruebas previstas.

| ID | Depende de | Cambio y ubicación prevista | Salida verificable y casos principales |
|---|---|---|---|
| M00 | Inicio | Lucas confirma [migración](../../MIGRATION.md), org npm y subdominio. Cristian prepara fuentes de testnet, revisores, presupuesto y canal privado de incidentes. | Listado de responsables, accesos y bloqueos sin secretos. Puede avanzar en paralelo con el trabajo local. |
| M01 | Inicio | Congelar ejemplos en packages/protocol y fixtures compartidos. Probar con Stacks.js firma de origen sin difusión, memo del token, sponsor y llamada Strict. Probar HTTP firmado y serialización de Q en Clarinet. | Vectores válidos e inválidos, bytes y tamaños medidos. P02–P04, T01, T18, X02–X03, X11, X15. |
| M02 | M01 | Migraciones y repositorios en packages/storage. Aislar simulador de rutas reales. Crear API de ofertas, políticas, permisos y estado en apps/api. | Dos réplicas compiten, misma compra conserva oferta, otro comercio recibe 404, revocación efectiva. P01, P16–P17, S03–S04, T09, T14, T16. |
| M03 | M01 | packages/sdk con operación durable, prueba HTTP, wallet, transporte y continuación. Integrar autorización de lectura con M02 antes de habilitar cobros. | Reinicio, firma única, clave perdida, dos agentes con wallet compartida y actualización de esquema. P13–P15, P18, T02, T11, T13, X04–X05, X08, X16. |
| M04 | M02 | apps/signer y apps/worker con prechequeo, reservas, Managed, BYOS, difusión y recuperación por intento. | Saldo exacto, errores separados, cuota concurrente, denegación y timeout remoto. P05–P06, S05–S06, T04–T05, T15, X10, X12–X13. |
| M05 | M04 | Observador en apps/worker, validación Standard y estado real. Incorporar reserva exclusiva y conciliación en API. | Simular pérdida de respuesta, caída de nodo y reorg antes y después de entrega. P10, T06, T17, U08. |
| M06 | M03, M05 | Middleware común y adaptadores packages/express y packages/hono. Cliente de referencia y adaptador x402. | Standard completo con dos sponsors y dos réplicas. Un ganador entre 200 y reanudación. P07, T03, X01, X06–X07, X09. |
| M07 | M01 | contracts con G1, Settlement V1, V2 de ensayo, sucesión aislada, manifiestos y pruebas de costes. Desarrollar en paralelo con M02–M06. | Simnet y red local con transacciones patrocinadas si Simnet no reproduce el contexto. Rollback, sello, pausa, rotación, misma K en ambos órdenes. U01–U07, U09–U12, U14, P08–P09, T07. |
| M08 | M06, M07 | Integrar Strict con emisor, verificador, observador y SDK. Ensayar cambio en curso sin alterar el destino firmado. | Matriz local completa y reversión lógica conservando guard. U13, X14. Revisión de contratos, claves, topes y manifiesto. |
| M09 | M08, accesos de testnet | Ejecutar primero Standard, después publicar G1 y Settlement revisados. Repetir Strict y demostrar convivencia V1/V2 y lectura histórica. | Cuatro recorridos públicos, uno por modo y sponsor, con txIds distintos, origen, evento, profundidad y consulta. En Strict verificar K y Q. |
| M10 | M08, dominio para CDN | infra y pruebas con Docker, nginx y Cloudflare. Reinicios, restauración, exportación y operación independiente con dominios Tollguard bloqueados en BYOS. | P11–P12, S01–S02, S07–S09, T08, T10, T20. Guardar resultados antes y después, configuración y control HIT. |
| M11 | M06, M07 | apps/dashboard, guías por rol, SECURITY.md, licencia validada, inventario OSS, empaquetado y CI de release. | Compilación pública, instalación de tarballs en limpio, marca, revisión de secretos y permisos. S10, T12, T19. |
| M12 | M00, M09–M11 | Validar en destino final, publicar paquetes, instalar desde registro, etiquetar y adjuntar evidencia y demo. | Todas las filas de aceptación verificadas para la misma revisión. Repetir pruebas afectadas ante cualquier cambio. |

**Primer punto de control.** M01 debe resolver tres riesgos antes de construir la persistencia completa. Comprobar que la wallet entrega los bytes requeridos, que el token objetivo acepta el memo y que el perfil cabe en los intermediarios. Usar origen y proxy local en M01. Repetir sobre el CDN real en M10. Si falla alguno, aislar la incompatibilidad y revisar 01 y 05. Evitar introducir una transferencia del facilitador como alternativa.

**Camino crítico.** M01 → M02 → M04 → M05 → M06 → M08 → M09/M10 → M12. M03 converge en M06, M07 en M08 y M11 en M12. M00 puede bloquear la demostración pública y la distribución. Mientras llega el dominio se puede completar nginx, pero Cloudflare queda pendiente. Si falta la organización npm probar tarballs y dejar abierta la publicación.

## 5. Pruebas y aceptación

- **Cada PR.** Instalar con lockfile congelado, revisar marca y enlaces, compilar, ejecutar pruebas y Clarinet, regenerar inventario y comprobar diferencias. Agregar PostgreSQL efímero y pruebas de carrera a partir de M02. Sin secretos de testnet en PR.
- **Integración.** Ejecutar los 78 casos definidos en [01](01-protocol.md), [02](02-contracts.md), [03](03-system.md), [04](04-security.md) y [05](05-integration.md). Registrar por separado las 16 combinaciones positivas de dos modos, dos sponsors, dos frameworks y dos respuestas iniciales. Añadir rechazo de Self-Paid sin firma. Probar 100 presentaciones concurrentes sobre dos réplicas con pruebas HTTP distintas. Exigir una ejecución, una transferencia aceptada y cero respuestas adicionales con contenido.
- **Red y proxies.** Ejecutar fallos inducidos en entornos controlados. Para cada framework contrastar origen, nginx y Cloudflare, cliente pagador y cliente ajeno, 402, 202, 200 y 409, Vary previo y ruta pública con HIT. Una ruta protegida con HIT o un control sin HIT impiden cerrar la prueba.
- **Candidata.** Fijar SHA en el repositorio definitivo antes de producir evidencia final. Repetir los recorridos públicos con ese código, comparar fuentes desplegadas y registrar los hashes. Vincular resultados externos mediante manifiesto adjunto a la release para evitar que incorporar los propios logs cambie el SHA validado.

| M1 | Trabajo | Evidencia mínima en el [índice](../../evidence/m1/README.md) |
|---|---|---|
| 1 | M00, M11, M12 | Redirección HTTP y Git al destino, búsqueda limpia, dashboard, docs y metadatos npm. |
| 2 | M01, M03–M05, M09 | Enlace público, firma de origen, sponsor, receptor, activo, monto y evento exitoso. |
| 3 | M06, M10 | Headers finales de 200 y 402 en ambos frameworks, preservación de Vary. |
| 4 | M02, M05–M06, M10 | Alterar cada campo vinculado, reenvío 409, carrera y reinicio, contador del recurso igual a uno. |
| 5 | M07–M09 | ID de guard y Settlement, fuentes, explorador, consumo, transferencia y rechazo de segundo uso. |
| 6 | M02, M05, M09 | Consultas autenticadas por payId antes y después del umbral, estados independientes y reorg local. |
| 7 | M04 | Pruebas separadas de PAYER_INSUFFICIENT_SBTC y SPONSOR_INSUFFICIENT_STX para ambos sponsors, sin difusión. |
| 8 | M00, M11–M12 | Enlaces versionados SDK, Express y Hono, instalación limpia desde npm por separado y ejecución de ejemplo. |
| 9 | M05–M10 | Compose y reglas depuradas, salidas por caso de replay, nginx, CDN comercial y fallas. |

## 6. Corte, publicación y contingencia

1. Cristian comprueba con Lucas el destino, org, dominio y enlaces. Los titulares validan licencia. Designar revisores y custodios antes de cualquier despliegue. Probar el canal privado de GitHub y documentar en SECURITY.md la serie soportada, contacto alternativo verificado y responsable de guardia. Sin canal verificado se detiene la distribución.
2. Desde el SHA candidato construir una vez, revisar archivos y dependencias resolubles, comprobar instalación fuera del workspace y registrar integridad. Regenerar [inventario para Andrea](../OSS.md) con propósito, ubicación, licencia, condiciones y posibilidad de uso comercial por dependencia. Resolver manualmente cualquier licencia ambigua.
3. Publicar SDK y luego adaptadores con permisos mínimos. Verificar instalación independiente desde registro, incluyendo los comandos sin versión del acuerdo. Si hay publicación parcial detener promoción, identificar versiones afectadas, corregir con nueva versión y repetir validación. No asumir que se puede sobrescribir una versión.
4. Crear tag vX.Y.Z sobre el SHA verificado. Adjuntar enlaces CI, npm y explorador, manifiesto de evidencia, vídeo breve de compra y rechazo, configuraciones y resultados depurados. Registrar por ensayo ID, entorno, fecha UTC, SHA, versiones, comando, esperado, observado, resultado y hash del adjunto. Nunca adjuntar claves, firmas reutilizables ni datos de clientes.
5. Cristian revisa los nueve criterios con Lucas. Marcar por separado incumplimiento contractual, fallo de ingeniería y prueba aún sin ejecutar. Ante una discrepancia económica detener nuevas admisiones del ámbito afectado, mantener lecturas y conciliación y aplicar [04](04-security.md). Ninguna reversión de software borra consumos, relanza pagos ni retira contratos con ofertas pendientes.

**Estado al cerrar el diseño.** El prototipo local todavía usa datos sintéticos y exclusión en memoria. M01 ya cuenta con vectores y pruebas de firma y transporte locales. M02 incorpora [ofertas y eventos persistentes](../../packages/storage/README.md) para Standard. M03 incorpora [SDK comprador](../../packages/sdk/README.md), recuperación y prueba de estado ligada a la compra. M04 añade [admisión y patrocinio Standard](../../packages/sponsorship/README.md) con mTLS y comprobaciones de red. M05 incorpora el [observador y la entrega Standard](../../apps/worker/README.md) con recibos simulados y firmas locales reales. M06 conecta [Express, Hono y x402 v2](../standard-http.md) con esa reserva. [M07](../../contracts/README.md) implementa el Modelo A y prueba sucesión aislada con patrocinio simulado. [M08](../strict-http.md) integra Strict con Express, Hono, el SDK, el emisor, el patrocinador y el observador. Faltan la validación pública en testnet y la comprobación en un nodo del patrocinio nativo y la reversión por postcondiciones. Los accesos de M00, importes autorizados, nombres de custodios, valores reales de red y enlaces de evidencia se completan con datos verificables durante la ejecución.
