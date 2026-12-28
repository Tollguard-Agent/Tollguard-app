# 07 · Compras de agentes mediante MCP

> **Design document, written before the implementation (December 2026), in Spanish.** For the current status see the [M1 matrix](../M1.md). El estado actual está en la [matriz de M1](../M1.md).

**Decisión propuesta para M2.** Probar un servidor local de herramientas sobre el SDK de Node 24 con Stacks testnet. La primera versión solo consultaría el catálogo y el estado. Este documento evalúa el diseño. Todavía no hay servidor, paquete npm ni herramientas instalables.

## Cuándo aporta valor

| Integración | Elegirla cuando | Coste específico |
|---|---|---|
| SDK directo | El equipo controla el código Node y la wallet del agente | Cada cliente implementa su interfaz de compra |
| MCP local por stdio | Un equipo o un comercio quieren que distintos asistentes usen el mismo comprador y diario | Distribución local, control del proceso, compatibilidad con cada cliente y aprobación externa |
| MCP remoto por Streamable HTTP | Un integrador necesita compartir herramientas alojadas | Aislamiento por cliente, autorización, continuidad de sesión y un firmante externo. Posponer hasta resolver estos requisitos |

El comercio conserva Express o Hono, su API y el flujo HTTP de Tollguard. El adaptador vive junto al comprador. Reutiliza el SDK, el diario SQLite cifrado y una wallet que solo firma el origen. El sponsor conserva su rol. El operador no recibe la clave de gasto. La ausencia de API key del comprador no concede acceso al diario. Un servicio remoto necesitaría su propia autorización.

## Ejemplo de experiencia

El usuario pide «Compra un Agent Pass de testnet por hasta 125 sats y avísame cuando esté listo». El agente encuentra el recurso registrado, muestra precio, activo, destinatario, red y patrocinio y pide aprobación por un canal de confianza. La wallet muestra los mismos términos y firma una vez. Si hay conciliación, el agente comunica que sigue verificando y conserva el identificador. Una vez confirmado, el consumidor local recibe el pass. El modelo solo obtiene el recibo saneado y una referencia local opaca.

| Herramienta propuesta | Entrada acotada | Resultado | Efectos permitidos |
|---|---|---|---|
| tollguard_catalog | resourceId registrado | Precio anunciado, moneda, red y disponibilidad | Lectura. El precio anunciado no es una oferta vinculante |
| tollguard_status | operationRef de esta sesión | Estado, confirmaciones, código y demora | inspect, sin reclamar ni firmar un nuevo pago |
| tollguard_quote | resourceId, maxSats como entero decimal positivo | Referencia opaca, importe, destinatario, sponsor y vencimiento | Persistir oferta verificada sin consultar nonce ni firmar con la wallet |
| tollguard_purchase | quoteRef aprobada | pending, delivered, review o rejected | Una autorización de origen como máximo por operación. Puede entregar de inmediato |
| tollguard_resume | operationRef de esta sesión | Estado o recibo | Puede consumir la entrega única. Nunca crea otro pago |

### Dependencias antes de habilitar gasto

1. Hoy `client.get()` puede firmar y pagar. Separar en el SDK preparación y ejecución de una oferta persistida. Reutilizar la validación del SDK, incluido el vínculo con la clave efímera. No usar un tope bajo como simulador de cotización. Una oferta vencida exige volver a mostrar los términos.
2. El host genera y persiste un identificador por intención antes de llamar a la herramienta. Vincula sesión, wallet, red, operador, comercio, recurso, payee, activo, precio, tope, sponsor, modalidad, profundidad y vencimiento. La wallet o un control local independiente debe verificar y consumir la aprobación una sola vez. Un argumento del modelo como approved=true carece de autoridad.
3. El adaptador impone catálogo cerrado, topes por operación y acumulados, reserva atómica y exclusión de duplicados incluso con dos procesos. Un identificador nuevo del modelo nunca elude la cuota. El gasto incierto permanece reservado hasta conciliar. No confundir el presupuesto en sats del comprador con la comisión STX del sponsor.
4. Un timeout del cliente MCP no cancela un pago ya iniciado. Devolver pending rápido, persistir antes de responder y recuperar con status. Reutilizar la operación y respetar retryAfterMs. Detener ante incidente, discrepancia, entrega incierta o firma incierta. Si el proceso cae tras consumir el recurso y antes de guardarlo, marcar entrega incierta y escalar. El diario actual no garantiza recuperación del contenido ya servido.
5. Procesos por usuario y entorno aislado, firmante fuera del alcance del modelo, almacenamiento privado y logs saneados. Bloquear URLs arbitrarias, redirecciones, SQL, rutas de disco e instrucciones incrustadas en la respuesta del comercio. No exponer al asistente secretos, pass, cuerpos crudos, firmas ni herramientas generales de firma o transmisión.

## Contrato y validación del prototipo

Definir esquemas cerrados de entrada y salida, herramientas con permisos mínimos y resultados estructurados. Las anotaciones sirven de ayuda al cliente. La autorización se aplica en el host y el firmante. Un pago pendiente es un resultado normal. Los fallos de negocio se devuelven con isError y un código público del SDK. Ejemplo de contenido estructurado durante conciliación, con identificador ficticio.

```json
{"operationRef":"op_demo","status":"pending","settlement":"reconciling","observed":1,"required":2,"retryAfterMs":5000,"automaticRepayment":false}
```

Primero probar con un host local y wallet simulada. Exigir cero firmas al consultar o rechazar, aislamiento de referencias entre sesiones, bloqueo de recursos ajenos, importes alterados y aprobaciones vencidas. Con dos solicitudes concurrentes y reinicio debe haber una sola firma de origen, un solo envío del pago y una entrega como máximo. Probar pérdida de respuesta, 429, conciliación persistente, caída durante entrega y ausencia de secretos en stdout y logs. Solo después de superar estos casos proponer una prueba de testnet autorizada por separado.

El diseño sigue las especificaciones de [herramientas, esquemas y errores](https://modelcontextprotocol.io/specification/latest/server/tools) y [transportes MCP](https://modelcontextprotocol.io/specification/latest/basic/transports).
