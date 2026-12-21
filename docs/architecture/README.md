# Fase cero · Arquitectura de Tollguard

**Revisión 0.8 · Facilitador abierto, Modelo A, integraciones y clave temporal por compra aprobados para M1 · Implementación iniciada**

El diseño propone publicar un protocolo y una implementación de código abierto con un servicio administrado opcional. Un equipo debe poder cobrar sBTC, verificar la liquidación y proteger su API sin contratar a Tollguard. El valor del servicio administrado está en operar el facilitador, patrocinar comisiones, observar la cadena, conciliar incidentes y ofrecer soporte.

La base local es un prototipo. Los siguientes documentos describen objetivos de diseño. Los ejemplos, interfaces y nombres de contratos son propuestas. El [contrato de aceptación de M1](../M1.md) sigue siendo la referencia para el alcance.

## Guía de revisión

| Documento | Decisión que permite tomar | Lectores |
|---|---|---|
| [01 · Protocolo v1](01-protocol.md) | Revisión 0.6 · Consumer, Merchant, Platform y 18 ensayos de integración con el Modelo A | SDK, API, integradores |
| [02 · Contratos Clarity](02-contracts.md) | Revisión 0.7 · Convivencia de versiones, sucesión de guard y 14 ensayos propuestos | Contratos, operaciones |
| [03 · Sistema y operación](03-system.md) | Revisión 0.5 · Facilitador abierto, operación administrada, salida y 10 ensayos | Plataforma, producto |
| [04 · Seguridad y fallos](04-security.md) | Revisión 0.4 · Límites de confianza, 20 ensayos, incidentes y riesgos residuales | Ingeniería, QA, operadores |
| [05 · Integración y x402](05-integration.md) | Revisión 0.3 · Patrocinio, ciclo del SDK y 16 ensayos de integración | SDK, integradores, QA |
| [06 · Plan de implementación](06-implementation.md) | Revisión 1.0 · Decisiones, dependencias M00–M12 y evidencia de los nueve entregables | Equipo y revisores |
| [07 · MCP comprador](07-buyer-mcp.md) | Evaluación del cliente local, aprobación y recuperación | Producto, SDK y seguridad |

## Decisiones y límites

| Estado | Decisión | Consecuencia |
|---|---|---|
| Confirmada | Consumer, Merchant y Platform | Compra sin API key ni registro de Tollguard. Credenciales del backend para el servicio administrado y delegación por comercio. |
| Confirmada | Clave temporal por compra en Standard y Strict | La wallet autoriza el gasto. El SDK conserva la prueba de continuidad por compra. No hay API key del comprador. |
| Confirmada | Comisión de red · Managed, BYOS y Self-Paid | M1 implementará Managed y BYOS. Self-Paid queda deshabilitado, sin cambio automático de modalidad. |
| Confirmada | Desarrollo desde cero, abierto y con oferta administrada | El repositorio histórico sirve como antecedente y para la redirección. No se importa su código. |
| Confirmada | Clarity, Stacks, SDK, API, Express, Hono y pago sBTC en testnet | M1 exige evidencia real. Una simulación o una transmisión sin confirmar son insuficientes. |
| Confirmada | [Modelo A](02-contracts.md) para Strict en M1 | Settlement intercambiable y Replay Guard compartido. Cada versión autorizada requiere revisión y conserva el destino firmado de sus pagos. |
| Confirmada | Facilitador completo open source, incluidos patrocinio y observación blockchain | Operación independiente con claves propias. Los controles críticos y la conciliación se distribuyen con el núcleo. |
| Base técnica M1 | Usar el mismo protocolo en ambas modalidades | Cambiar el operador modifica la configuración de confianza. El cliente conserva el flujo de compra. |
| Base técnica M1 | Un servicio modular con PostgreSQL, un proceso de trabajo y firma aislada | Evitar coordinación distribuida innecesaria. Aislar el material de firma desde el inicio. |
| Base técnica M1 | Primera versión de cobro por lectura GET, un activo, un receptor y una transferencia por intención | Simplifica la prueba de unicidad. Operaciones con efectos externos requieren un contrato adicional de idempotencia. |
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

## Paso a implementación

[06](06-implementation.md) resuelve las opciones de diseño de los cinco documentos anteriores para el piloto. M01 comenzó con [pruebas locales del protocolo](../../packages/protocol/README.md). M00 avanza por separado. Los 78 ensayos son criterios de ingeniería por ejecutar. Las autorizaciones de publicación, despliegue, licencia y uso de fondos siguen siendo independientes.
