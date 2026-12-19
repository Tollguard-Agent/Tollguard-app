# 01 · Protocolo de pagos v1

[Índice](README.md) · Borrador para revisión · Perfil HTTP de Tollguard sobre Stacks

## Interoperabilidad

Adoptar la estructura de [x402 v2](https://github.com/x402-foundation/x402/blob/main/specs/x402-specification-v2.md) y su [transporte HTTP](https://github.com/x402-foundation/x402/blob/main/specs/transports-v2/http.md). Los tres headers de pago transportan JSON codificado en Base64. La versión del sobre x402 es 2. La versión del perfil Tollguard es 1. Son independientes de las versiones npm y de Clarity.

El soporte Stacks, la transacción patrocinada, la vinculación de sesión, el 202 y la recuperación son propuestas propias. Antes de declarar compatibilidad, fijar una revisión de la especificación, validar identificador de red CAIP-2, esquema y formato de la transacción con un cliente independiente. Un mecanismo desconocido se rechaza. Evitar que un adaptador degrade Strict a Standard.

La extensión [payment-identifier](https://github.com/x402-foundation/x402/blob/main/specs/extensions/payment_identifier.md) contempla un ID del cliente y respuestas reutilizables. En M1 el servidor asigna el pay-id y una prueba consumida devuelve 409. No anunciar esa extensión con semántica incompatible.

## Compra de referencia

Un agente autenticado solicita un informe de 250 sats. El comercio conoce su identidad y la dirección Stacks que ha demostrado controlar. El saldo adicional para comisiones depende de quién patrocine. Los valores son ilustrativos.

| Paso | Intercambio | Resultado esperado |
|---|---|---|
| 1 | GET del informe bajo sesión válida | El servidor determina precio, destinatario y recurso a partir de su configuración. Persiste una intención y devuelve 402 con `PAYMENT-REQUIRED`. |
| 2 | La billetera revisa origen del sitio, recurso, red, importe, destinatario, activo, vencimiento y contrato | Firma localmente el origen de la transacción Stacks con límites de gasto explícitos. Ninguna clave privada viaja al servidor. |
| 3 | Mismo GET y sesión con `PAYMENT-SIGNATURE` | El servidor reconstruye la solicitud, verifica la firma de origen, la transacción y la cotización. Reserva un único intento antes de patrocinar. |
| 4 | Patrocinio y transmisión | El sponsor comprueba presupuesto, nonce y comisión. Firma su parte. Se guarda la referencia de la transacción final antes de enviarla. |
| 5 | Observación | Con evidencia suficiente dentro del plazo HTTP se puede completar el paso 6. En caso contrario, devolver 202, `Location` y `Retry-After`. Consultar estado sin firmar otra operación. |
| 6 | Primera entrega autorizada | El adaptador reserva la entrega en el registro central, ejecuta el manejador una sola vez y devuelve 200 con `PAYMENT-RESPONSE`. |
| 7 | Se vuelve a presentar la prueba | Responder 409, sin ejecutar el manejador, crear una segunda transferencia ni devolver contenido previo. |

### Continuación después de 202

Mantener el mismo pay-id y el mismo sujeto. `GET /v1/payments/{payId}` permite conocer el avance, sin conceder acceso ni gastar la entrega. Cuando el estado sea elegible, repetir el GET original con `Tollguard-Resume: <payId>` bajo la misma sesión autenticada. La referencia por sí sola no autoriza nada. Exigir coincidencia de comercio, usuario, recurso y cotización. Impedir el envío conjunto de prueba y reanudación. La respuesta inmediata y la reanudación compiten por la misma reserva única.

Si se pierde el 202, el agente ya conoce el pay-id del 402. Si se pierde el 200, consultar estado y abrir conciliación ante una entrega incierta. Un 402, 409 o timeout posterior a la firma nunca inicia otro pago automáticamente.

## Contenido que debe quedar vinculado

| Grupo | Campos y regla |
|---|---|
| Dominio | Identificador de Tollguard, versión del perfil, red, modo, operador y comercio. Identificadores estables, independientes del hostname de despliegue. |
| Intención | `payId` aleatorio de 32 bytes generado por el servidor, publicado como 64 caracteres hexadecimales en minúscula. Unicidad en el registro local. No reutilizar IDs vencidos. |
| Solicitud | Identificador de recurso versionado, método, origen público configurado, ruta y query. Para M1 solo GET sin cuerpo. Rechazar claves repetidas o codificaciones ambiguas y fijar el orden de parámetros admitidos por ruta. |
| Identidad | Principal Stacks del pagador y referencia opaca al sujeto de la sesión. Comprobar la asociación antes de emitir. Evitar exponer datos personales en cadena. |
| Economía | Principal receptor, contrato e identificador de activo sBTC de esa red, cantidad positiva en sats como cadena decimal sin signo ni fracciones. Comisión STX en microSTX por separado. |
| Vigencia | Instante límite de admisión en UTC, segundos Unix. Strict agrega una altura límite de Stacks. Ambos límites son exclusivos y explícitos en la oferta. |
| Ejecución | Contrato y función de destino, versión, política de patrocinio y umbral de confirmación fijados al emitir. Strict fija también el guard, la generación de escritor y la clave emisora según [02](02-contracts.md). |

**Propuesta de representación.** Construir una tupla tipada de Clarity con campos de tamaño acotado, separar el dominio y aplicar SHA-256 a su serialización de consenso. Definir el esquema binario exacto y vectores comunes antes de congelar v1. El servidor calcula el identificador de solicitud desde los valores admitidos y lo compara con la solicitud recibida. Excluir encabezados variables, credenciales y datos de infraestructura. El cliente debe poder reconstruir los términos económicos sin confiar ciegamente en un resumen opaco.

- **Standard.** El pagador firma la llamada directa a la función de transferencia del contrato sBTC permitido. Proponer el compromiso de 32 bytes en el memo. Verificarlo en la transacción original y comprobar el evento. El [contrato de referencia de sBTC](https://github.com/stacks-network/sbtc/blob/main/contracts/contracts/sbtc-token.clar#L108-L115) acepta un memo opcional de hasta 34 bytes. Verificar el despliegue real de testnet antes de fijar esta integración.
- **Strict.** El pagador firma una llamada a la versión concreta de Settlement, con los términos y autorización del emisor definidos en [02](02-contracts.md). El contrato consume el ID y transfiere sBTC atómicamente.
- **Ambos.** Revisar red, firmante, tipo de transacción, función, argumentos, límites de gasto, contrato de token y destinatario. Verificar en cadena resultado exitoso canónico y transferencia exacta del pagador al receptor. No aceptar el txId informado por el cliente como comprobante.

## Política de admisión y estados

La intención se admite una sola vez antes del vencimiento. Consultar saldo disponible del pagador en sBTC y del sponsor en STX neto de reservas. Una lectura fallida es un error de dependencia. Tras admitir una transacción en plazo, continuar observándola aunque venza la oferta. En Standard una transferencia directa puede ejecutarse tarde. Si se detecta una transferencia fuera del flujo admitido, pasar a conciliación sin emitir un cobro adicional. En Strict la altura límite rige al ejecutar en cadena. Una inclusión válida puede confirmarse después de esa altura o del retiro del escritor. Si la oferta se ejecuta sin admisión registrada, pasar a conciliación sin conceder automáticamente el recurso ni solicitar otro pago.

| Dimensión | Estados y reglas |
|---|---|
| Cotización | `issued → admitted` o `issued → expired`. Una admitida conserva sus condiciones. |
| Liquidación | `pending → submitted → included → confirmed`. `failed` requiere evidencia de fallo definitivo. `reconciling` representa incertidumbre o pérdida de canonicidad. |
| Entrega | `ungranted → reserved → served`. `uncertain` bloquea otro intento hasta revisión. `served` indica ejecución registrada por el servidor, sin afirmar recepción física. |

`GET /v1/payments/{payId}` devuelve las tres dimensiones, red, referencia de transacción cuando exista, política, profundidad observada, altura y hash canónicos observados, fecha de la última lectura y código de error si aplica. Limitar por comercio y sujeto. Un ID inexistente o ajeno devuelve 404. Un estado desactualizado debe indicarse y bloquear decisiones de entrega.

| Política | Evidencia mínima |
|---|---|
| `fast` | Inclusión exitosa en un bloque canónico de Stacks y evento válido. |
| `depth(N)` | Misma evidencia y al menos N bloques contando el de inclusión. Comprobar ascendencia antes de usar altura de punta menos altura de inclusión más uno. Probar N=1 y N=2 en M1. |
| `bitcoin-final` | Requiere verificación específica del anclaje y de su cadena Bitcoin. Mantener deshabilitada hasta demostrarla. [Finalidad de Stacks](https://docs.stacks.co/learn/block-production/bitcoin-finality). |

## Respuestas y controles HTTP

| HTTP | Código o resultado | Conducta |
|---|---|---|
| 400 | `INVALID_PROOF` | Rechazar formatos ambiguos, duplicados, sobredimensionados o ilegibles. |
| 401 / 403 | `AUTH_REQUIRED` / `BINDING_MISMATCH` | Autenticar o rechazar antes de patrocinar. |
| 402 | `PAYMENT_REQUIRED` | Ofrecer cotización al primer GET. |
| 422 | `PAYER_INSUFFICIENT_SBTC` | Informar saldo insuficiente sin exponer el saldo exacto. |
| 503 | `SPONSOR_INSUFFICIENT_STX` / `DEPENDENCY_UNAVAILABLE` | Distinguir el responsable. Consultar estado antes de reintentar. |
| 409 | `PAYMENT_IN_PROGRESS` / `PAYMENT_REPLAY` | Remitir a estado. Sin contenido protegido. |
| 410 | `QUOTE_EXPIRED` | Solo cuando la oferta caducó sin admisión. |
| 202 / 200 | En curso / recurso autorizado | La consulta de estado puede devolver 200 sin entregar el recurso. |

En rutas protegidas y de estado emitir `Cache-Control: private, no-store`. Combinar `Vary: PAYMENT-SIGNATURE, Tollguard-Resume, Authorization` con los valores existentes, respetar `*` y agregar `Cookie` si se usa sesión por cookie. Aplicar al resultado final, incluidos 200, 402, errores y reanudaciones. En un navegador exponer explícitamente los headers necesarios a orígenes autorizados. Nunca incluir pruebas, sesiones o recibos de acceso en URLs o registros.
