# 04 · Modelo de amenazas y validación

> **Design document, written before the implementation (December 2026), in Spanish.** For the current status see the [M1 matrix](../M1.md). El estado actual está en la [matriz de M1](../M1.md).

[Índice](README.md) · Revisión 0.3 · Revisión de diseño y del prototipo local · Controles propuestos

[06 · Decisiones técnicas](06-implementation.md) fija los valores iniciales de testnet para M1.

**Decisión de alcance.** El [facilitador completo es abierto](03-system.md), con motor de patrocinio y observador. Un operador independiente debe poder aplicar las mismas comprobaciones de pago, límites y recuperación sin conectarse a Tollguard Cloud. El operador administrado añade separación entre organizaciones, financiación y respuesta operativa.

**Qué acredita esta revisión.** Lectura del diseño y de los componentes locales indicados abajo. Las matrices definen validaciones futuras. No se han auditado despliegues, infraestructura de terceros, claves ni fondos. Este documento no certifica la seguridad del producto.

## 1. Estado real y prioridades

| Elemento revisado | Qué existe hoy | Condición recomendada antes de usarlo con pagos |
|---|---|---|
| [API local](../../apps/api/src/index.ts) | Facilitador en loopback con credencial de servidor y filtro por comercio en PostgreSQL. El simulador solo se instancia en pruebas. | Verificar compra y ámbito en cada consulta antes de conectar datos reales. |
| [SDK](../../packages/sdk/src/index.ts) | El [comprador](../../packages/sdk/README.md) conserva la clave por compra cifrada en SQLite y verifica la firma de origen. El simulador aún presupone recibos válidos. | Sustituir esa hipótesis por un observador verificable y exclusión durable entre procesos. |
| [Express](../../packages/express/src/index.ts) y [Hono](../../packages/hono/src/index.ts) | Middleware de caché. El de Express escribe antes del manejador. | Validar la autorización antes de ejecutar y los headers definitivos antes de enviar cualquier byte. |
| [Guard local](../../contracts/contracts/replay-guard.clar) | Registra por pagador e ID sin comprobar una liquidación. | Reemplazar este prototipo por [Modelo A](02-contracts.md) antes de presentarlo como Strict. |
| [Pruebas](../../tests/m1.test.mjs) y [CI](../../.github/workflows/m1.yml) | Fixtures, comprobación de Simnet y artefactos. El workflow usa referencias por etiqueta para varias acciones. | Separar evidencia simulada, integración y testnet. Revisar dependencias y permisos antes de habilitar publicación. |

**Orden de trabajo.** Primero proteger la autorización de gasto, la firma de sponsor y la decisión de entrega. Luego demostrar recuperación, aislamiento y continuidad entre versiones. Antes de distribuir, comprobar reproducibilidad y que la instalación abierta funciona sin secretos o servicios privados del proveedor.

## 2. Garantías y límites de confianza

El pagador controla sus sBTC. El sponsor limita su exposición en STX. El comercio decide qué vende y recibe el importe cotizado. El operador debe entregar una sola autorización, proteger datos entre comercios y demostrar las decisiones con evidencia verificable.

Se consideran no confiables los datos del cliente, los proxies, las entradas de red, las lecturas desactualizadas y cualquier contrato que únicamente afirme implementar una interfaz. Una base administrada, un emisor autorizado y un administrador de contratos son puntos de confianza explícitos. Strict añade un control de consumo en cadena. La confidencialidad del recurso sigue dependiendo del comercio y sus intermediarios.

### Fronteras y autoridad

| Frontera | Qué se acepta | Qué se debe comprobar localmente |
|---|---|---|
| Agente → wallet | Solicitud de pago y oferta | Origen, red, activo, precio máximo por compra, presupuesto acumulado, receptor y destino admitido. El texto devuelto por un recurso nunca cambia la política de gasto. |
| SDK → comercio | Prueba fresca y autorización de origen | Clave de entrega vinculada a Q, URI y operación correctas, nonce fresco, identidad del pagador y permisos privados si corresponden. |
| Merchant o Platform → facilitador | Credencial de servidor | Comercio, aplicación, red, acción y delegación vigente. Resolver precio y receptor desde política autorizada y conservar la versión de la oferta. |
| Trabajador → firmante | Intento durable ya admitido | Volver a interpretar la transacción y comprobar límites, autorización y reserva. El firmante puede denegar aunque el trabajo esté en cola. |
| Nodo → observador | Bloques y resultados recuperables | Identidad de red, estado canónico, activo, direcciones, importe, txId y compromiso de compra. Un reporte del cliente carece de autoridad. |
| Facilitador → comercio | Reserva de una entrega concreta | Correlacionar respuesta autenticada con el intento, la compra, el comercio y recurso correctos. Una autorización vieja no habilita otro manejador. |
| Contribución pública → distribución | Código y pruebas propuestos | Revisar procedencia, permisos y contenido del artefacto. Separar compilación de publicación y firma operativa. |

### Qué garantiza cada modo

- **Ambos.** Una autorización económica explícita del origen y, en la instalación conforme al protocolo, como máximo una reserva de entrega por intención. La wallet controla el gasto. El comercio mantiene el contenido y puede incumplir la entrega. El pago anticipado no incorpora escrow, garantía de calidad ni reembolso automático.
- **Standard.** La base compartida garantiza exclusión local para las operaciones que pasan por el operador. El memo vincula la transferencia a Q, pero el token no evalúa caducidad ni impide una segunda transferencia directa. Una base restaurada sin reconciliar no es evidencia de que una intención esté libre.
- **Strict.** Además de lo anterior, un guard compartido protege K entre escritores autorizados que cumplan el protocolo. La integridad del escritor, del emisor y de la gobernanza sigue importando. El guard no puede impedir que un contrato defectuoso invoque el token por otra vía. Dos guards independientes no comparten exclusión automáticamente.
- **Fuera de las garantías.** Una wallet comprometida puede firmar gastos, un comercio puede copiar su propio contenido y un operador que controla todas las fuentes de observación puede falsear su proyección local. Las transacciones públicas permiten correlación. Separar poderes, usar límites y facilitar verificación independiente reduce el impacto sin eliminar esos riesgos.

## 3. Decisiones que deben fallar de forma segura

### Antes de firmar y transmitir

1. **Comprador.** Comparar el destino real con la política local, incluso cuando el cliente provenga de x402. Exigir el modo, perfil y pago anticipado previstos. Verificar Q y el compromiso de la clave de entrega local. El SDK no sigue instrucciones recibidas en el cuerpo del recurso para incrementar presupuestos ni cambiar wallets.
2. **Emisor.** Crear una única oferta durable por referencia de compra y ámbito. Recalcular el recurso desde el origen público configurado. Mantener K y Q ante reintentos. Exigir consentimiento nuevo después de conciliar cualquier cambio económico. Una dirección declarada durante el descubrimiento no demuestra control.
3. **Facilitador.** Validar la firma de origen usando bibliotecas mantenidas, red y tipo de autorización, función y argumentos completos, destino, monto, activo y [postcondiciones de Stacks](https://docs.stacks.co/learn/transactions/post-conditions). Comprobar el receptor explícitamente. En Strict, verificar emisor, generación, guard, ventanas y versión fijados. Un rechazo definitivo no se degrada al otro modo.
4. **Presupuesto.** Verificar por separado sBTC del pagador, STX disponible del sponsor, cuota del comercio y delegación. Reservar cuota y trabajo atómicamente con el nonce cuando sea local. En BYOS remoto, usar la [coordinación por intento](03-system.md) en el firmante del titular. No liberar una reserva ante un resultado desconocido. Registrar coste real también para transacciones abortadas. Una lectura ausente no significa saldo cero.
5. **Firmante.** Aceptar una orden tipada por intento y autorización de servicio. Comprobar de nuevo límites y destino antes de firmar. Solo admitir el mismo resultado al recuperar una operación idéntica. Un cambio de bytes exige revisión. Mantener un registro recuperable del resultado y no exponer una operación genérica de firma pública.
6. **Transmisor.** Verificar la transacción final contra el origen y el sponsor previstos, persistir txId y material protegido de reenvío antes de difundir. Si se desconoce el resultado, bloquear firmas nuevas y consultar la operación. Mantener separados el nonce HTTP, el de origen y el de sponsor.

### Antes de autorizar la entrega

El observador abierto debe poder producir un informe reproducible por intento. Registrar red, referencia de transacción final, hash y altura del bloque, posición, resultado, emisor de cada evento, activo, monto, pagador y receptor, profundidad, instante de lectura y versión del decodificador. Conservar solo referencias opacas a la compra fuera del almacenamiento protegido.

| Comprobación | Standard | Strict |
|---|---|---|
| Transacción original | Transferencia al token autorizado con el memo Q exacto | Llamada a la implementación admitida en la oferta y autorización de emisor válida |
| Resultado económico | Éxito canónico y movimiento exacto del activo permitido | Igual, más consumo de K y Q por el guard y escritor esperados dentro del mismo txId |
| Evidencia insuficiente | Retener ante resultados contradictorios, parciales o atrasados | También retener si hay consumo sin transferencia o transferencia sin consumo |
| Cierre | Umbral de la oferta y txId exclusivo | Igual, incluso después del retiro del escritor si se ejecutó a tiempo |

Comprobar la ascendencia antes de contar bloques. No otorgar acceso con datos de mempool, por inspección de un evento aislado o por una variación de saldo. Definir un máximo de antigüedad por entorno. Si se supera, pasar a conciliación. Para producción evaluar fuentes independientes y documentar cómo resolver desacuerdos. Dos endpoints del mismo proveedor pueden compartir el mismo fallo.

**Última decisión de entrega.** Volver a comprobar titularidad y recurso, leer la versión vigente de la evidencia y reclamar la reserva bajo una sola transacción local. Si el observador la invalidó, denegar. Si una reorganización llega después de ejecutar, registrar el incidente y conservar el hecho de entrega. No existe una transacción atómica entre la cadena, PostgreSQL y la recepción HTTP.

## 4. Riesgos y pruebas de aceptación propuestas

| ID | Riesgo | Control y prueba | Evidencia |
|---|---|---|---|
| T01 | Cotización alterada | Variar por separado recurso, query, receptor, activo, importe, red, modo, pagador, versión y vencimiento. Rechazar antes de firma de sponsor. | Matriz de errores, cero transmisiones |
| T02 | Uso de una prueba por otro cliente | Vincular prueba temporal de compra, origen Stacks y recurso. Probar otra clave con la misma wallet, otro comercio, nonce repetido y sesión privada revocada cuando corresponda. | Sin contenido ni estado ajeno |
| T03 | Doble pago o entrega | Enviar 32 solicitudes concurrentes a dos réplicas con la misma intención. Reiniciar y repetir. Intentar asignar la misma transferencia a otro pay-id. | Un intento económico, una reserva y una ejecución del manejador |
| T04 | Saldo o comisión insuficiente | Separar falta de sBTC, falta de STX y proveedor inaccesible. Contabilizar reservas concurrentes. Probar también saldo exactamente suficiente. | Códigos del [protocolo](01-protocol.md), registros de reserva |
| T05 | Patrocinio fuera de política | Revisar bytes finales contra red, contrato, función, argumentos, postcondiciones y tope de comisión. Rechazar destinos no permitidos y órdenes repetidas. | Decisión de política sin claves ni transacciones firmadas reutilizables |
| T06 | Falsa confirmación | Inyectar resultado abortado, evento de otro token, nodo atrasado o cambio de bloque. Comprobar que la entrega queda bloqueada. | Hash de bloque, estado y contador de entregas |
| T07 | Reutilización entre versiones | Ejecutar la [matriz de actualización](02-contracts.md), casos U01–U14. Revertir la lógica sobre el registro vigente. Verificar que un guard sellado queda en solo lectura incluso tras un fallo del sucesor. | Saldos, eventos, IDs y permisos antes y después |
| T08 | Fuga por caché | Ejecutar rutas reales 200 y 402 por origen, nginx y Cloudflare. Incluir errores, reanudación, clientes distintos, GET condicional y variaciones de query. | Headers finales, trazas del origen y ruta de control con HIT |
| T09 | Fuga entre comercios | Solicitar estado, métricas, exportación y trabajo de otra organización. Revocar una credencial durante el flujo. | Respuestas indistinguibles de un ID ajeno o inexistente y auditoría interna |
| T10 | Pérdida de datos o doble operación tras restaurar | Restaurar respaldo en entorno aislado. Conciliar transacciones y reservas desde el corte antes de permitir escrituras. | Informe de reconciliación y rechazo de consumos antiguos |
| T11 | Agente que paga en bucle | Simular 402 repetido, redirección de origen, timeout y precio distinto. Limitar gasto por compra, sesión y destino. | Una sola autorización y ninguna prueba reenviada a otro dominio |
| T12 | Fuga en logs o release | Revisar logs, errores, paquetes, capturas y video. Redactar credenciales, cookies, firmas, URLs sensibles y datos de sesión. | Lista de comprobación de publicación |
| T13 | Clave temporal perdida o distinta | Reiniciar antes y después de firmar. Usar dos agentes con una wallet y probar pérdida de clave. | Sin segunda firma económica, entrega cruzada ni reasignación por soporte |
| T14 | Cambio de política o privilegio | Rotar credencial y receptor durante una oferta. Revocar Platform con un pago incluido. | Q intacto, conciliación directa por el Merchant |
| T15 | Incertidumbre de patrocinio | Simular demora de firma, corte de la red y reinicio del trabajador. | Misma autorización por intento, reserva conservada y coste conciliado |
| T16 | Trabajo duplicado | Reasignar un trabajo vencido mientras el proceso anterior intenta finalizarlo. | El proceso atrasado no modifica el resultado ni libera reservas |
| T17 | Evidencia obsoleta | Invalidar un bloque o retirar al escritor después de una inclusión válida. | Distinguir pérdida de canonicidad de retiro programado. Conciliar la primera y respetar la segunda. |
| T18 | Confusión de entornos | Usar en simulación una configuración de contrato, red o credencial distinta de la cotizada. | Rechazo antes de firmar y registros segregados |
| T19 | Publicación indebida desde CI | Revisar permisos de un PR de prueba, contenido de paquetes y separación de release. | Ningún secreto de firma ni permiso de publicación en el PR |
| T20 | Dependencia del operador administrado | Instalar sin acceso a servicios privados de Tollguard y repetir los controles con infraestructura propia. | Mismas decisiones de autorización y denegación |

Para cada caso registrar entorno, versión, precondición, operación simulada, decisión esperada, resultado observado y enlace a evidencia. Usar fixtures sintéticos, Simnet y entornos del equipo. Reservar testnet para evidencia económica controlada.

## 5. Acceso público y plataformas

- **Descubrimiento y cotización.** Limitar tamaño, frecuencia, ofertas activas y trabajo de firma por origen y comercio. El descubrimiento no reserva nonces ni presupuesto. Una dirección sin verificar no permite agotar cupos exclusivos de esa wallet. Probar ráfagas con claves efímeras descartables y respuestas 429.
- **Control por compra.** Aplicar autorización en cada acceso al objeto, incluida la lectura de estado. Un payId visible en el explorador no es una credencial. Ver [OWASP API1](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/). Probar pruebas caducadas, cambio de ruta y carreras del mismo nonce entre réplicas.
- **Revocación y aislamiento.** Probar que Platform limitada a un comercio no consulta otro, cambia su payee ni utiliza otro presupuesto. Al revocar entre emisión y confirmación bloquear la credencial sin perder la conciliación del Merchant. Registrar el caso P17 del [protocolo](01-protocol.md).

### Clave temporal y autorización por objeto

Separar tres pruebas. La wallet autoriza el movimiento, la clave temporal demuestra continuidad y la credencial de servidor autoriza al comercio o delegado. Una clave temporal filtrada puede permitir reclamar una compra aunque no permita gastar fondos. Protegerla durante todo el plazo de resolución del pedido.

- Verificar método, URI externa validada, ámbito comercial, operación, referencia y campos relevantes. El perfil concreto de [RFC 9421](https://www.rfc-editor.org/rfc/rfc9421.html) se valida en M01. Acordar cómo los proxies preservan la ruta y rechazar representaciones ambiguas.
- Reclamar el nonce después de validar la firma, bajo unicidad compartida durante toda su ventana de validez y tolerancia de reloj. Un reintento conserva la compra y cambia la prueba HTTP. Una firma fresca no reabre una entrega anterior.
- Una prueba HTTP inválida o repetida no revela el estado. Una presentación autorizada con prueba HTTP fresca de un pago ya consumido devuelve 409. Una consulta ajena devuelve 404. Un GET público de descubrimiento sin prueba recibe el 402 informativo.
- Guardar la clave antes de autorizar el gasto y aislarla por origen, agente y compra. Ante pérdida tras pagar, conservar la intención y abrir revisión. Soporte no puede cambiar al titular con una captura, un txId o una API key.

### Separación de comercios

Resolver el ámbito en cada petición y tarea de fondo. Probar los permisos SQL con el rol real de ejecución, sin propiedad de tablas ni privilegios de salto de políticas. [PostgreSQL documenta estas excepciones](https://www.postgresql.org/docs/current/ddl-rowsecurity.html). Comprobar conexiones reutilizadas por comercios distintos. Mantener la exclusión global de txId sin revelar quién registró otra transferencia.

Un cambio de receptor crea otra política para ofertas futuras. Si existe indicio de compromiso, detener nuevas ofertas y revisar las anteriores en vez de editarlas. La salida de un comercio no autoriza sellar el guard de un dominio compartido.

### Patrocinio administrado y propio

En M1, exigir patrocinio en origen y en la transacción final. No autorizar gasto STX del comprador ni permitir que una indisponibilidad active `self-paid`. En BYOS verificar alta y alcance de la conexión, autenticar ambos extremos y rechazar resultados inconsistentes con la red, wallet, nonce, comisión, llamada y autorización de origen. El titular no entrega su clave al integrador. Una respuesta desconocida mantiene bloqueado el intento, aunque otra wallet tenga saldo suficiente.

Extender T04, T05, T15 y T18 a ambas modalidades. Simular caída después de firma remota y antes de persistir el resultado local. Verificar que el mismo intento se recupera sin segunda firma ni doble reserva. El soporte futuro de `self-paid` exige revisión independiente de saldo, consentimiento y límites de STX del pagador.

## 6. Fallos en los límites de las operaciones

| Punto de interrupción | Recuperación esperada | Condición de bloqueo |
|---|---|---|
| Antes de confirmar admisión en SQL | Reintentar la misma intención tras leer su estado. | Sin registro durable, no firmar ni transmitir. |
| Tras reservar y antes de firmar | Recuperar el trabajo y verificar vigencia, nonce y presupuesto. | Una reserva incongruente requiere revisión. |
| Tras firmar y antes de persistir | Consultar el identificador de operación en el firmante. | Si el resultado es desconocido, prohibir una segunda firma independiente. |
| Después de transmitir sin respuesta | Buscar el txId final registrado y reconciliar nonce y eventos. | No suponer fallo por tiempo agotado. |
| Caída del observador o divergencia del nodo | Recuperar cursor y comprobar ascendencia y eventos canónicos. | No conceder acceso con observación obsoleta. |
| Pago confirmado, antes de reservar entrega | Reanudar con prueba fresca de la misma compra, sin pago nuevo. | Solo el ganador de la reserva ejecuta el recurso. |
| Tras reservar, durante el manejador o al perder la conexión | Marcar entrega incierta cuando corresponda, conservar auditoría y solicitar revisión. | Sin segunda ejecución automática. |
| Reorganización tras entregar | Preservar el hecho de entrega, señalar exposición y conciliar. | El contenido recibido no puede retirarse. No recobrar sin autorización. |

## 7. Ensayo de caché reproducible

Ejecutar para Express y Hono, con dos identidades independientes y el mismo recurso. Incluir una ruta pública separada que produzca un HIT. Sin esa señal, el ensayo del proxy queda inconcluso.

1. Verificar el 402 informativo sin prueba. Obtener el 402 definitivo con la clave temporal, firmar la oferta y completar el flujo hasta recibir un 200 con una marca sintética exclusiva del primer cliente. Incluir 202 y reanudación cuando corresponda.
2. Desde otra sesión solicitar exactamente esa URL sin prueba. Esperar 402 y verificar que ni el cuerpo ni los headers contienen la marca. Presentar el mismo pago con prueba HTTP nueva y válida después del consumo y esperar 409. Comprobar por separado que la repetición literal del nonce se rechaza antes de acceder al recurso.
3. Comparar `Cache-Control`, `Vary`, `Age`, `CF-Cache-Status` cuando exista y registros del origen. Verificar que una respuesta 304, una redirección o un manejador que sobrescriba headers no permitan reusar el contenido.
4. Aplicar exclusión explícita de caché en rutas protegidas. [Cloudflare documenta condiciones específicas para Vary](https://developers.cloudflare.com/cache/concepts/cache-control/). Un header aislado no demuestra el comportamiento del CDN.
5. Guardar versiones, configuración efectiva, fecha UTC, commit y trazas saneadas según el [plan de infraestructura](../../infra/README.md).

## 8. Custodia, distribución y evidencia

| Material | Quién lo controla | Límite de uso y respuesta ante pérdida |
|---|---|---|
| Clave de la wallet | Comprador | Firma económica en su billetera. Nunca pedir la frase de recuperación. |
| Clave temporal | SDK del agente | Una compra y origen. Eliminar tras la retención acordada. Ante pérdida, conciliación. |
| Credencial comercial | Backend Merchant o Platform | Mínimo permiso por entorno. Revocar y rotar sin modificar derechos previos. |
| Clave de ofertas | Emisor del despliegue | Autoriza Q. Mantener verificación de ofertas válidas al rotar normalmente. Una emergencia puede requerir pausa en cadena. |
| Clave STX | Firmante de sponsor aislado | Límite de saldo y gasto. Detener su cola, revisar nonces y conciliar ante firma inesperada. |
| Autoridad del guard | Responsables del despliegue | Separar pausa de reanudación y cambios de escritor. Proponer aprobación múltiple para acciones irreversibles. |

### Release del facilitador abierto

1. Distribuir validadores, políticas, límites, verificación del observador, procedimientos de restauración y ensayos de conformidad con el código. Iniciar con firma real desactivada hasta configurar red, destinos, límites y autoridades. Mantener el vector público de Simnet separado de testnet.
2. Fijar dependencias con lockfile y revisar cambios de procedencia, scripts, licencias e inventario. Separar validación de PR, construcción reproducible y publicación. Proponer permisos mínimos y [acciones externas fijadas por SHA completo](https://docs.github.com/en/actions/reference/security/secure-use). Los trabajos de PR carecen de claves económicas y permisos de publicación.
3. Construir paquetes, imágenes y manifiestos desde un commit revisado. Registrar huellas, dependencias, fuente de contratos y versiones de herramientas. Inspeccionar contenido y ensayar instalación limpia. Evaluar [publicación de confianza npm](https://docs.npmjs.com/trusted-publishers/) para un flujo de release protegido. No utilizar credenciales de publicación en el servicio.
4. Antes de distribuir, definir un canal privado de reportes, responsables y versiones soportadas. Documentar en SECURITY.md cómo notificar un incidente, coordinar una corrección y avisar a operadores independientes. Evitar secretos en issues públicos.

### Datos y telemetría

Registrar etapa, identificador interno opaco, política aplicada, decisión, motivo, fecha, versión y actor autorizado. Mantener transacciones completas únicamente en el almacenamiento operativo protegido que las necesita. Limitar lectura, cambios y exportación de registros. Acordar finalidad, plazo y eliminación por categoría, incluidos respaldos.

Excluir secretos, material de firma, cabeceras completas de pago, cookies, credenciales y contenido comercial de logs y trazas. Aplicar redacción en CDN, proxy, reportes de error y artefactos. Seguir la [guía de registros de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html). Usar pagos del equipo para evidencia pública de testnet. Aun siendo público el txId, evitar relacionarlo con datos personales o compras de terceros.

## 9. Respuesta operativa

- Separar llaves de emisor, patrocinio, despliegue y administración por red. Limitar presupuestos y rotar credenciales. No usar identidades de simulación en testnet. Los trabajos de PR no reciben secretos de firma.
- Ante actividad de firma anómala, suspender patrocinio y emisión, preservar consultas de lectura, revisar nonces y revocar credenciales afectadas. Rotar firmantes y reconciliar pendientes antes de reanudar.
- Ante fuga de caché, suspender la ruta afectada, purgar contenido y revisar alcance con el comercio. Restablecer solo tras repetir la prueba con dos identidades.
- Ante caída de base o pérdida de evidencia, fallar cerrado para nuevos pagos y entregas. Recuperar respaldo, comparar proyecciones contra cadena y retener casos ambiguos para revisión.

### Interrupción y reapertura

| Señal | Responsable propuesto y alcance del bloqueo | Evidencia mínima para reabrir |
|---|---|---|
| Firma no reconocida o gasto superior al permitido | Operador de firma. Detener la clave y trabajos afectados, conservar lectura y seguimiento. | Inventario de intentos, autorización y saldo reconciliados, credencial sustituida y firma de prueba controlada. |
| Transferencia sin consumo, consumo sin transferencia en Strict o discrepancia económica | Responsable de contratos. Suspender nuevas ofertas y patrocinio de la versión. Evaluar revocación con gobernanza. | Clasificación por K y txId, verificación de orden canónico y repetición de las pruebas de atomicidad y actualización. |
| Contenido cruzado entre compradores | Comercio y operador de infraestructura. Cerrar la ruta, preservar evidencia saneada y purgar cachés. | Ensayo con dos compradores y ruta de control, revisión del alcance y comunicación al comercio afectado. |
| Restauración incompleta | Responsable de datos. Aislar el escritor previo y bloquear decisiones para el intervalo perdido. | Verificar respaldo, cursor, eventos, nonces y registro externo de entregas. Los casos ambiguos permanecen bloqueados. |
| Artefacto publicado con origen dudoso | Responsable de release. Detener promociones y avisar a operadores con versiones afectadas. | Versión corregida verificable, revisión de credenciales y procedimiento de actualización sin perder estado. |

En cada incidente conservar línea de tiempo UTC, versión afectada, responsable de la decisión, compras pendientes y condiciones de cierre. Separar quien ejecuta y quien aprueba una reapertura tras incidente económico. Reabrir solo el ámbito verificado. Documentar si quedan compradores pendientes de compensación o revisión manual.

## 10. Criterios de avance

| Etapa | Evidencia mínima |
|---|---|
| Diseño a implementación | Fijar el perfil de prueba temporal, términos canónicos, permisos, garantías de entrega y política de confirmación. |
| Simulación a testnet | Vectores comunes SDK y Clarity, verificación independiente de red y token, pruebas de consumo, reversión y límites de gasto. |
| Testnet a release M1 | Adjuntar evidencias de los nueve entregables, pruebas con ambos adaptadores, dependencias y licencias revisadas, video y enlaces públicos. Registrar cualquier desviación. |
| Release M1 a producción | Decisión independiente con auditoría, gobierno de llaves, límites, capacidad, recuperación, atención de incidentes y riesgos residuales revisados. |

**Controles del piloto.** [06](06-implementation.md) fija sponsor, profundidad, frescura, retención y respuesta ante pérdida de clave. El operador coordina los incidentes. Verificar el canal privado, las identidades administrativas y los presupuestos antes de habilitar el ámbito correspondiente.

Estas pruebas adicionales son recomendaciones de ingeniería. Los criterios de aceptación están en [M1](../M1.md). La existencia de este documento no acredita su ejecución.
