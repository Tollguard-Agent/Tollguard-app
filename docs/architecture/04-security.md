# 04 · Modelo de amenazas y validación

[Índice](README.md) · Requisitos de diseño, pendientes de verificación

## Qué se protege

El pagador controla sus sBTC. El sponsor limita su exposición en STX. El comercio decide qué vende y recibe el importe cotizado. El operador debe entregar una sola autorización, proteger datos entre comercios y demostrar las decisiones con evidencia verificable.

Se consideran no confiables los datos del cliente, los proxies, las entradas de red, las lecturas desactualizadas y cualquier contrato que únicamente afirme implementar una interfaz. Una base administrada, un emisor autorizado y un administrador de contratos son puntos de confianza explícitos. Strict añade un control de consumo en cadena. La confidencialidad del recurso sigue dependiendo del comercio y sus intermediarios.

## Riesgos y pruebas de aceptación propuestas

| ID | Riesgo | Control y prueba | Evidencia |
|---|---|---|---|
| T01 | Cotización alterada | Variar por separado recurso, query, receptor, activo, importe, red, modo, pagador, versión y vencimiento. Rechazar antes de firma de sponsor. | Matriz de errores, cero transmisiones |
| T02 | Uso de una prueba por otro cliente | Vincular identidad autenticada, origen Stacks y recurso. Probar reanudación con otro sujeto, comercio y sesión revocada. | Sin contenido ni estado ajeno |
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

## Fallos en los límites de las operaciones

| Punto de interrupción | Recuperación esperada | Condición de bloqueo |
|---|---|---|
| Antes de confirmar admisión en SQL | Reintentar la misma intención tras leer su estado. | Sin registro durable, no firmar ni transmitir. |
| Tras reservar y antes de firmar | Recuperar el trabajo y verificar vigencia, nonce y presupuesto. | Una reserva incongruente requiere revisión. |
| Tras firmar y antes de persistir | Consultar el identificador de operación en el firmante. | Si el resultado es desconocido, prohibir una segunda firma independiente. |
| Después de transmitir sin respuesta | Buscar el txId final registrado y reconciliar nonce y eventos. | No suponer fallo por tiempo agotado. |
| Caída del observador o divergencia del nodo | Recuperar cursor y comprobar ascendencia y eventos canónicos. | No conceder acceso con observación obsoleta. |
| Pago confirmado, antes de reservar entrega | Reanudar bajo la identidad original, sin pago nuevo. | Solo el ganador de la reserva ejecuta el recurso. |
| Tras reservar, durante el manejador o al perder la conexión | Marcar entrega incierta cuando corresponda, conservar auditoría y solicitar revisión. | Sin segunda ejecución automática. |
| Reorganización tras entregar | Preservar el hecho de entrega, señalar exposición y conciliar. | El contenido recibido no puede retirarse. No recobrar sin autorización. |

## Ensayo de caché reproducible

Ejecutar para Express y Hono, con dos identidades independientes y el mismo recurso. Incluir una ruta pública separada que produzca un HIT. Sin esa señal, el ensayo del proxy queda inconcluso.

1. Sin pago, obtener 402. Firmar y completar el pago hasta obtener 200 con una marca sintética exclusiva del primer cliente.
2. Desde otra sesión solicitar exactamente esa URL sin prueba. Esperar 402 y verificar que ni el cuerpo ni los headers contienen la marca. Repetir la prueba original después del consumo y esperar 409.
3. Comparar `Cache-Control`, `Vary`, `Age`, `CF-Cache-Status` cuando exista y registros del origen. Verificar que una respuesta 304, una redirección o un manejador que sobrescriba headers no permitan reusar el contenido.
4. Aplicar exclusión explícita de caché en rutas protegidas. [Cloudflare documenta condiciones específicas para Vary](https://developers.cloudflare.com/cache/concepts/cache-control/). Un header aislado no demuestra el comportamiento del CDN.
5. Guardar versiones, configuración efectiva, fecha UTC, commit y trazas saneadas según el [plan de infraestructura](../../infra/README.md).

## Operación segura y respuesta

- Separar llaves de emisor, patrocinio, despliegue y administración por red. Limitar presupuestos y rotar credenciales. No usar identidades de simulación en testnet. Los trabajos de PR no reciben secretos de firma.
- Ante actividad de firma anómala, suspender patrocinio y emisión, preservar consultas de lectura, revisar nonces y revocar credenciales afectadas. Rotar firmantes y reconciliar pendientes antes de reanudar.
- Ante fuga de caché, suspender la ruta afectada, purgar contenido y revisar alcance con el comercio. Restablecer solo tras repetir la prueba con dos identidades.
- Ante caída de base o pérdida de evidencia, fallar cerrado para nuevos pagos y entregas. Recuperar respaldo, comparar proyecciones contra cadena y retener casos ambiguos para revisión.

## Criterios de avance

| Etapa | Evidencia mínima |
|---|---|
| Diseño a implementación | Acordar perfil de identidad, términos de la cotización, garantías de entrega, autoridades y política de confirmación. |
| Simulación a testnet | Vectores comunes SDK y Clarity, verificación independiente de red y token, pruebas de consumo, reversión y límites de gasto. |
| Testnet a release M1 | Adjuntar evidencias de los nueve entregables, pruebas con ambos adaptadores, dependencias y licencias revisadas, video y enlaces públicos. Registrar cualquier desviación. |
| Release M1 a producción | Decisión independiente con auditoría, gobierno de llaves, límites, capacidad, recuperación, atención de incidentes y riesgos residuales revisados. |

Estas pruebas adicionales son recomendaciones de ingeniería. Los criterios contractuales se mantienen en [M1](../M1.md). La existencia de este documento no acredita su ejecución.
