# Fase cero · Arquitectura de Tollguard

**Revisión 0.2 · Modelo A aprobado para M1 · Implementación pendiente**

El producto combina un protocolo y una implementación de código abierto con un servicio administrado opcional. Un equipo debe poder cobrar sBTC, verificar la liquidación y proteger su API sin contratar a Tollguard. El valor del servicio administrado está en operar el facilitador, patrocinar comisiones, observar la cadena, conciliar incidentes y ofrecer soporte.

La base local es un prototipo. Los siguientes documentos describen objetivos de diseño. Los ejemplos, interfaces y nombres de contratos son propuestas. El [contrato de aceptación de M1](../M1.md) sigue siendo la referencia para el alcance.

## Guía de revisión

| Documento | Decisión que permite tomar | Lectores |
|---|---|---|
| [01 · Protocolo v1](01-protocol.md) | Qué autoriza el pagador y cómo obtiene el recurso | SDK, API, integradores |
| [02 · Contratos Clarity](02-contracts.md) | Revisión 0.3 · Convivencia de versiones, sucesión de guard y 14 ensayos propuestos | Contratos, operaciones |
| [03 · Sistema y operación](03-system.md) | Qué instala un comercio y qué delega al servicio | Plataforma, producto |
| [04 · Seguridad y fallos](04-security.md) | Qué garantías se ofrecen y cómo se demuestran | Ingeniería, QA, operadores |

## Decisiones y límites

| Estado | Decisión | Consecuencia |
|---|---|---|
| Confirmada | Desarrollo desde cero, abierto y con oferta administrada | El repositorio histórico sirve como antecedente y para la redirección. No se importa su código. |
| Confirmada | Clarity, Stacks, SDK, API, Express, Hono y pago sBTC en testnet | M1 exige evidencia real. Una simulación o una transmisión sin confirmar son insuficientes. |
| Confirmada | [Modelo A](02-contracts.md) para Strict en M1 | Settlement intercambiable y Replay Guard compartido. Cada versión autorizada requiere revisión y conserva el destino firmado de sus pagos. |
| Propuesta | Publicar motor, observador, interfaces, contratos, adaptadores, cliente de referencia y receta de instalación | Una instalación independiente debe pasar las mismas pruebas de conformidad. |
| Propuesta | Usar el mismo protocolo en ambas modalidades | Cambiar el operador modifica la configuración de confianza. El cliente conserva el flujo de compra. |
| Propuesta | Un servicio modular con PostgreSQL, un proceso de trabajo y firma aislada | Evitar coordinación distribuida innecesaria. Aislar el material de firma desde el inicio. |
| Propuesta | Primera versión de cobro por lectura GET, un activo, un receptor y una transferencia por intención | Simplifica la prueba de unicidad. Operaciones con efectos externos requieren un contrato adicional de idempotencia. |
| Diferida | Comisiones de protocolo, múltiples activos, otras cadenas, marketplace y gobernanza avanzada | Mantener límites de extensión sin construirlos en M1. |

## Cómo se comprobará la independencia

Un operador nuevo instala la versión etiquetada con su propia base, un proveedor Stacks configurable y sus claves de prueba. Publica sus propios contratos Strict o fija contratos previamente revisados. Con el acceso a los dominios de Tollguard bloqueado, ejecuta el recorrido 402 → firma → pago → 200 → rechazo, consulta el estado y recupera el sistema desde un respaldo. Repite contra el servicio administrado cambiando únicamente la configuración del operador y sus identidades de confianza. Conservar los dos informes.

## Trazabilidad del hito

| M1 | Diseño que lo cubre | Evidencia exigida para el cierre |
|---|---|---|
| 1 | [Migración](../../MIGRATION.md) y distribución | Redirección real, búsqueda de marca, docs y dashboard |
| 2 | 01, 02 · Origen y patrocinio | Transacción pública con origen pagador y evento sBTC |
| 3 | 01, 04 · Respuesta final | Headers en 200 y 402 de ambos adaptadores |
| 4 | 01, 03 · Cotización y exclusión | Carreras, reinicio y una sola ejecución del recurso |
| 5 | 02 · Strict | ID, fuente, explorador, transferencia y rechazo de reutilización |
| 6 | 01, 03 · Observación | Estado por pay-id y pruebas de profundidad |
| 7 | 01, 04 · Saldo | Dos errores con pruebas independientes |
| 8 | 03 · Empaquetado | Instalación limpia desde npm y enlaces versionados |
| 9 | 04 · Matriz de fallos | Salidas de nginx, Cloudflare, reenvíos y fallos inyectados |

Agrupar todo en el [índice de evidencia](../../evidence/m1/README.md) del mismo commit, incluido el video y el [inventario OSS](../OSS.md).

## Qué falta aprobar

| Prioridad | Pregunta | Recomendación para la primera versión | Responsable sugerido |
|---|---|---|---|
| Antes de fijar el protocolo | ¿Qué clientes y recursos admite la primera integración? | Agente con identidad autenticada y dirección Stacks asociada, GET sin cuerpo, precio fijo. Validar el impacto en clientes anónimos. | Producto y Cristian |
| Antes de aceptar pagos | ¿Cuándo se entrega y qué ocurre ante una respuesta perdida? | Umbral configurable de Stacks, sin reentrega automática ante estado incierto. Acordar compensación y atención de incidentes. | Producto y Cristian |
| Antes de testnet | ¿Qué versiones, direcciones, política de expiración y firmantes se autorizan? | Registro de despliegue por red, prueba de firma patrocinada, revisión de permisos y simulación de cambio de versión. | Cristian y revisor de contratos |
| Antes de publicar | ¿Qué licencia y qué perímetro serán públicos? | Evaluar Apache-2.0 para el núcleo y contratos, especificar licencia de documentación y alcance del dashboard. Revisar condiciones del acuerdo y titularidad. | Equipo fundador |
| Antes del cambio en GitHub | ¿Cómo conservar la URL e historial previos? | Lucas valida la ruta histórica y coordina el cambio antes de ocupar el nombre final. | Lucas |

**Salida de fase.** Revisar los cuatro documentos, registrar decisiones aceptadas y disensos, y acordar el recorrido de referencia y las garantías que se comunicarán. Las pruebas técnicas propuestas corresponden a la fase siguiente. Esta revisión no aprueba publicar paquetes, operar fondos ni desplegar infraestructura.
