# 01 · Protocolo de pagos v1

> **Design document, written before the implementation (December 2026), in Spanish.** For the current status see the [M1 matrix](../M1.md). El estado actual está en la [matriz de M1](../M1.md).

[Índice](README.md) · Revisión 0.6 · Diseño para M1 · [Modelo A aprobado](02-contracts.md)

[06 · Decisiones técnicas](06-implementation.md) fija los valores iniciales de testnet para M1.

**Regla central.** La versión activa se consulta al emitir la oferta. Desde entonces la billetera, el sponsor, el observador y el comercio siguen los términos de esa oferta. Una actualización cambia el destino de las compras nuevas. Cambiar de destino exige una nueva autorización tras conciliar el intento anterior.

**Aprobado.** Consumer, Merchant y Platform son las tres formas de integración. El comprador puede pagar sin cuenta, registro previo ni API key de Tollguard. El SDK genera una clave temporal por compra en ambos modos. Strict usa el Modelo A. La arquitectura contempla comisión administrada, propia y pagada por el comprador. M1 admite solo las dos primeras. La codificación de las pruebas HTTP, los campos propios, la fijación de un sponsor concreto, los umbrales y los códigos HTTP adicionales siguen en revisión. El prototipo actual no ejecuta este protocolo.

## 1. Tres integraciones, un protocolo de pago

| Rol en una operación | Qué hace | Credencial de Tollguard | Qué no autoriza |
|---|---|---|---|
| **Consumer** · persona, agente o aplicación | Descubre el precio, paga con su wallet y recibe el recurso. Puede hacerlo sin relación previa con Tollguard. | Ninguna API key, cuenta ni alta de wallet. | Conocer una dirección, un ID o un recibo público no permite reclamar contenido. |
| **Merchant** · proveedor del recurso | Define el recurso, el importe, la dirección de cobro y el modo. Su servidor aplica el control de entrega. | En el servicio administrado, credencial de servidor limitada al comercio y entorno. En instalación propia, confianza configurada localmente. | La credencial comercial no permite gastar fondos del comprador ni actuar por otro comercio. |
| **Platform** · integrador de varios comercios o agentes | Administra integraciones y presupuestos delegados. Selecciona un comercio autorizado por operación. | En el servicio administrado, credencial de servidor con permisos explícitos por comercio, entorno y acción. Sin clave central obligatoria al autoalojar. | No sustituye la firma del pagador, no permite elegir libremente receptor y no concede acceso a todas las compras. |

Los roles corresponden a operaciones, no a planes comerciales ni modos de contrato. Un agente de Nayori que compra un informe es Consumer. Si Nayori vende un informe propio actúa como Merchant. Si gestiona la oferta de un tercero, actúa como Platform por delegación del Merchant. **Ejemplo hipotético**, sin integración verificada. Una plataforma que solo desarrolla un cliente comprador no necesita una credencial de plataforma.

**Límite de M1.** Una oferta identifica a un comercio, un receptor y un pagador. Una plataforma puede gestionar muchos comercios mediante operaciones independientes. No se presupone reparto de fondos, wallets bajo custodia, escrow ni cobro por lotes. El comercio puede exigir permisos propios sobre un recurso privado. El flujo público de referencia debe completarse sin login ni cookies previas.

### 1.1. Descubrimiento sin cuenta

Un agente solicita un informe mediante GET sin cuerpo. El comercio entrega una cotización por 250 sats de sBTC en Stacks testnet. El pagador autoriza exactamente una transferencia al comercio. Un sponsor administrado o propio aporta la comisión de red en STX. Al alcanzar el umbral acordado, el comercio concede como máximo una ejecución del recurso. Es posible operar el flujo con infraestructura propia o administrada.

| Garantía | Standard | Strict · Modelo A |
|---|---|---|
| Destino que firma el pagador | Función `transfer` del token sBTC permitido | Función `settle` del principal exacto de Settlement |
| Vínculo con la oferta | Compromiso de 32 bytes en el memo | Términos autorizados por el emisor y comprobados por Settlement |
| Prevención del segundo consumo | Registro durable compartido del operador | Mismo control y registro de consumo en el guard compartido entre versiones |
| Vencimiento | El operador controla la admisión. El token no impone la caducidad del memo. | Además, Settlement y guard verifican las alturas autorizadas. |
| Entrega HTTP | Reserva única en base de datos | La misma reserva. El guard desconoce la entrega del recurso. |

Standard evita que el servicio acepte dos veces una prueba. No impide que alguien firme y difunda dos transferencias directas distintas. Strict protege las rutas autorizadas que pasan por el guard. Ninguno impide enviar fondos voluntariamente por fuera del protocolo. Prohibir una segunda firma automática, incluso ante un error o una actualización.

## 2. Frontera con x402

[Guía de integración y compatibilidad](05-integration.md) · Los clientes que conocen el perfil envían la referencia de compra y la prueba de posesión desde el primer GET. El 402 informativo queda para descubrimiento público. M1 no exige dos desafíos consecutivos al cliente x402.

Referencia fijada al commit `6025422` de la fundación x402. El sobre usa [x402 v2](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/specs/x402-specification-v2.md) y el [transporte HTTP](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/specs/transports-v2/http.md). Las versiones del perfil Tollguard, de la implementación Clarity, de la generación del escritor y del SDK evolucionan independientemente.

| Elemento | Tratamiento |
|---|---|
| `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE` y `PAYMENT-RESPONSE` | Objetos JSON en UTF-8 codificados en Base64. Los nombres HTTP ignoran mayúsculas. Rechazar duplicados y formatos ambiguos. |
| Pago exacto en Stacks | Proponer `scheme = exact`, `extra.paymentFlow = upfront` y un método Stacks explícito en `extra.assetTransferMethod` para cada modo. Validar el perfil antes de autorizar. El [catálogo exact](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/specs/schemes/exact/scheme_exact.md) revisado no define nuestro flujo patrocinado para Stacks. Un cliente que no lo entiende debe detenerse antes de firmar. |
| [transaction-proof](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/specs/schemes/exact/scheme_exact_transaction_proof.md) | El cliente transmite y presenta la referencia. En el flujo patrocinado de M1, el operador completa y transmite la transacción. Reservar el mecanismo genérico para una futura modalidad compatible. |
| [payment-identifier](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/specs/extensions/payment_identifier.md) | Permite respuestas almacenadas ante ciertas repeticiones. M1 exige 409 tras consumir la prueba. Mantener separadas la referencia de compra del cliente y la identidad de pago emitida por el servidor. No anunciar la extensión como compatible. |
| Procesamiento tardío | `settlement_pending` solo corresponde cuando hubo difusión y se dispone de txId y red. El 202, la consulta y la reanudación de este documento forman parte del perfil Tollguard. |

Antes de declarar conformidad pública, cerrar el identificador CAIP-2 de testnet, los identificadores de activo y mecanismo, el esquema de datos y pruebas cruzadas con un cliente independiente. No deducir compatibilidad del uso de los tres headers.

## 3. Qué identifica cada dato

| Identificador | Quién lo crea | Qué permanece igual |
|---|---|---|
| `purchaseId` | SDK del comprador, aleatorio y opaco antes del primer GET | Una compra lógica aun si se pierde el 402. Un nuevo pedido intencional requiere otra referencia. |
| `payId` | Emisor, 32 bytes aleatorios, 64 caracteres hexadecimales minúsculos en HTTP | Una oferta persistida. Unicidad global en el operador para resolver el endpoint de estado. |
| K | Dominio de pagos | Tupla `(operatorId, merchantId, payId)` en la red. `operatorId` identifica el dominio estable al migrar de proveedor. |
| Q | Emisor, reconstruido por cliente y verificador | Compromiso de los términos exactos de la oferta. En Strict, también lo reconstruye Settlement. |
| `attemptId` | Motor de pagos | Trabajo durable de admisión, firma y transmisión. Mantenerlo durante reintentos de infraestructura. |
| `txId` | Derivado de la transacción final | Referencia en una red después de completar las firmas. No utilizar el identificador preliminar del origen como recibo. |
| Reserva de entrega | Servidor de recursos | Una por intención, común a la respuesta inmediata y a la reanudación. |

**Antes del 402 definitivo.** Exigir `Tollguard-Purchase-Id` obligatorio para cotizar en el cliente M1. Guardar de forma atómica la asociación de dominio, comercio y purchaseId con la solicitud y oferta antes de responder. Fijar en esa fila pagador propuesto, compromiso de clave temporal, recurso y permisos adicionales aplicables. Dos réplicas con pruebas frescas de la misma clave recuperan idéntica oferta vigente. Si cambia la clave, ocultar la compra y responder 404. Si el titular cambia los términos de la solicitud, responder 409. Si ya se admitió, remitir al estado de la intención existente. Si expiró, conciliar posibles envíos antes de autorizar una compra nueva. No sustituir una oferta V1 por una V2 al recuperar un 402 perdido.

### Clave temporal por compra · decisión aprobada

El comprador no recibe un secreto de acceso de Tollguard. El SDK crea un par de claves temporal por compra y conserva la parte privada localmente hasta resolver entrega o conciliación. La clave de la wallet permanece separada. Así se evita pedir una nueva firma de wallet para cada consulta. El coste es gestionar el ciclo de vida de la clave temporal y verificar solicitudes en los adaptadores.

1. **Descubrimiento público.** Un GET sin credenciales ni dirección puede devolver 402 con identificador público del comercio, precio orientativo, activo, métodos y datos requeridos para cotizar. No asignar payId, emitir autorización Strict, reservar presupuesto ni patrocinar. Identificar la respuesta como preliminar y no firmable para el SDK. El SDK configurado inicia directamente el paso 2. Sin prueba, omitir tanto `PAYMENT-REQUIRED` como cualquier lista de alternativas firmables. Incluir instrucciones para el integrador en el cuerpo informativo.
2. **Cotización vinculada.** El SDK envía purchaseId, dirección Stacks propuesta, clave pública temporal y prueba fresca de posesión. El adaptador valida la prueba sobre el GET original. La dirección declarada sigue sin verificar. El servidor genera una oferta definitiva con K y Q, incluyendo el pagador propuesto y el compromiso de la clave temporal. Solo esta oferta puede firmarse. Comparar precio y términos finales antes de autorizar.
3. **Aceptación.** El SDK verifica que el compromiso corresponde a su propia clave y envía la transacción firmada por la wallet junto con prueba fresca de la misma clave temporal. El servidor verifica que el firmante de origen es el pagador comprometido en Q. En Standard la transacción vincula Q mediante el memo y en Strict mediante los términos de Settlement. Una dirección declarada o una prueba HTTP por sí sola jamás acreditan el pago.
4. **Estado y reanudación.** Antes de devolver estado o reservar entrega, verificar una prueba nueva de la clave comprometida para esa compra. Exigir además la identidad y permisos del comercio cuando el recurso sea privado. No usar la firma publicada en la cadena como token de acceso. La autenticación de Merchant o Platform es independiente y ocurre entre servidores.
5. **Pérdida de la clave.** Recuperar desde el almacenamiento seguro del SDK si está disponible. Si desapareció, bloquear la entrega automática y abrir conciliación con el comercio. Para M1 no conceder sustitución de clave por conocimiento de un txId, cuenta de plataforma o mera afirmación de propiedad. No generar una segunda compra automáticamente. Acordar recuperación y retención antes de operar fondos.

**Perfil HTTP de M1.** Implementar [HTTP Message Signatures, RFC 9421](https://www.rfc-editor.org/rfc/rfc9421.html) con una biblioteca mantenida, HTTPS y una clave por compra. Cubrir método, URI externa de destino validada, comercio resuelto, referencia de compra, operación y los headers de pagador, clave, pago o reanudación que correspondan. Vincular la consulta al payId de la ruta. Usar fecha de creación, vencimiento breve y nonce distinto por petición. Verificar frescura y reclamar el nonce de forma atómica entre réplicas tras verificar la firma. Un reintento conserva la compra y cambia la prueba HTTP. No reutilizar el nonce de Stacks para ello. Definir formato, algoritmo, tamaño, tolerancia de reloj y compatibilidad de proxies con vectores independientes antes de publicar el perfil.

**Confianza.** Las firmas HTTP protegen la continuidad del intercambio. Una clave temporal no demuestra por sí sola control de una wallet. La billetera y el SDK deben mostrar y validar el origen y el vínculo de entrega antes de firmar. Una firma HTTP interceptada antes de su primer uso puede competir con el original. Exigir TLS, minimizar intermediarios y eliminar pruebas de los logs. Los identificadores públicos de blockchain permiten correlación. Sin registro no equivale a anonimato.

### Términos vinculados a Q

| Grupo | Valores y validación |
|---|---|
| Dominio | Identificador de protocolo, perfil v1, red, modo y K. Separar dominios en cada red. |
| Compra | Referencia opaca de compra, compromiso de clave temporal de entrega, pagador Stacks, recurso versionado y resumen de la solicitud. Si hay permisos privados, incluir una referencia opaca adicional al sujeto autorizado por el comercio. Evitar publicar usuario, sesión o datos privados. |
| Pago | Receptor, principal del token e identificador del activo permitido, monto positivo en sats como cadena decimal canónica en HTTP y entero en Clarity. Sin fracciones, signo ni ceros iniciales. Separar STX en microSTX. |
| Ejecución común | Principal y función de destino, modalidad obligatoria de comisión, principal obligatorio del sponsor, política de confirmación, instante de emisión y vencimiento UTC exclusivo. |
| Strict | Principal completo de Settlement, versión, guard, generación del escritor, identificador de clave emisora y altura límite exclusiva E. |
| Standard | Función de transferencia directa del token. Ausencia explícita de parámetros Strict. Prohibir reinterpretar una prueba entre modos. |

**Solicitud.** Para M1 aceptar GET sin cuerpo y rutas registradas. Fijar origen público desde la configuración del comercio, método, ruta, parámetros permitidos en orden determinista, versión del recurso y dimensiones que cambien el contenido, como idioma. Rechazar parámetros duplicados, escapes ambiguos, cuerpos y variantes no admitidas. No confiar en Host reenviado por un intermediario sin validar. El servidor reconstruye la solicitud original en cada presentación y reanudación. Mantener la versión vendida disponible hasta completar o resolver las entregas pendientes.

**Representación de M1.** Usar tupla tipada de Clarity y SHA-256 sobre su serialización de consenso para obtener Q. Codificar referencias sensibles como valores opacos acotados. La clave pública temporal se intercambia fuera de cadena. Q vincula su compromiso, nunca la clave privada, una API key, la sesión, el rol comercial ni las credenciales de Platform. No depender de orden JSON, del reloj local del agente ni de concatenación de textos. Excluir de Q las firmas, el propio Q, el txId final y el nonce de sponsor aún desconocido. Mantener separados los límites económicos de la oferta y los datos que se completan al patrocinar. Cerrar el mapeo exacto de tipos, ausencias y tamaños mediante vectores compartidos antes de implementar.

## 4. Quién firma y qué verifica

| Actor | Entrada y decisión | Efecto |
|---|---|---|
| Emisor | Resuelve precio, receptor, política y despliegue permitido. En Strict firma Q con la clave de ofertas autorizada para esa versión. | Acredita los términos del comercio. No mueve sBTC. |
| Pagador | Recalcula Q, revisa el destino contra su configuración de confianza, montos, red, postcondiciones, nonce de origen y vigencia. Firma en su billetera el origen de una transacción patrocinada. | Autoriza la llamada específica que puede gastar sus sBTC. Una firma de mensaje aislada no basta. |
| Operador y sponsor | El operador verifica la autorización de origen y la oferta original. El sponsor comprueba la misma transacción, su propia identidad, comisión máxima, reservas y nonce antes de añadir su firma. | Financia la comisión STX. Conserva la llamada y autorización del pagador. |
| Observador | Verifica txId final, red, éxito canónico, transferencia del activo real y política de confirmación. En Strict correlaciona además el consumo de K y Q por el escritor correcto. | Habilita la decisión de entrega, sin capacidad de firmar. |

La separación entre origen y sponsor sigue [SIP-005](https://github.com/stacksgov/sips/blob/main/sips/sip-005/sip-005-blocks-and-transactions.md) y el [firmante de Stacks.js](https://docs.stacks.co/reference/stacks.js/stacks-transactions/signing/transactionsigner). La billetera restringe el gasto con [postcondiciones](https://docs.stacks.co/learn/transactions/post-conditions). Comprobar explícitamente el receptor y la transferencia efectiva.

### Quién paga la comisión de red

Separar la modalidad de liquidación (`standard` o `strict`) de la financiación de comisiones. Estos identificadores son propuestas para el perfil y se usan de manera uniforme en los documentos. La modalidad se selecciona en una política de servidor antes de emitir, se incorpora a Q y queda inmutable. La identidad concreta del sponsor es una decisión adicional.

| Modalidad | Autorización Stacks y saldo | Alcance |
|---|---|---|
| `managed` · administrado | El pagador firma el origen y Tollguard gestiona el sponsor que financia STX. | M1 |
| `byos` · propio | Misma autorización patrocinada. Merchant, Platform autorizada u operador propio controla su firmante y aporta STX. | M1 |
| `self-paid` · comprador | El pagador autoriza una transacción ordinaria con su propio presupuesto STX además del gasto sBTC. Sin firma de sponsor. | Futuro, deshabilitado en M1 |

En M1 rechazar `self-paid`, un valor ausente o desconocido y una transacción sin autorización de patrocinio. No inferir la modalidad a partir de una dirección vacía. El futuro perfil deberá separar saldo STX insuficiente del pagador de saldo sBTC, explicitar tope de comisión y consentimiento, definir transmisor y demostrar la compatibilidad del contrato. No interpretarlo como reintento de un patrocinio fallido.

**Política de patrocinio para M1.** En Strict fijar por oferta el sponsor seleccionado y exigir coincidencia con [`tx-sponsor?`](https://docs.stacks.co/reference/clarity/keywords) en Settlement. Esto facilita controlar la admisión y obliga a mantener el sponsor original disponible durante la transición. Su caída puede exigir esperar o volver a autorizar. Cada instalación elige su propia identidad. En Standard, incluir la política y el principal en Q y comprobar al sponsor final al observar. El token no interpreta esa política. Una transferencia válida pero inesperada se concilia, sin pedir al cliente pagar otra vez.

## 5. Intercambio y límites de confianza

```mermaid
sequenceDiagram
    participant A as Agente y billetera
    participant R as API del comercio
    participant F as Facilitador
    participant S as Sponsor
    participant B as Stacks
    opt Descubrimiento sin configuración previa
        A->>R: GET público
        R-->>A: 402 orientativo sin autorización
    end
    A->>R: GET con compra, pagador y prueba temporal
    R->>F: Obtener o recuperar oferta
    F-->>R: Términos persistidos y destino fijado
    R-->>A: 402 PAYMENT-REQUIRED
    A->>A: Revisar y firmar el origen
    A->>R: GET con PAYMENT-SIGNATURE y prueba fresca
    R->>F: Verificar y admitir una vez
    F->>S: Patrocinar intento reservado
    S-->>F: Transacción completa
    F->>F: Persistir bytes protegidos y txId
    F->>B: Transmitir
    F-->>R: Intento admitido y estado disponible
    alt Sigue pendiente al cerrar la espera HTTP
        R-->>A: 202 y enlace de estado
        A->>R: Consultar estado con prueba fresca
        B-->>F: Evidencia canónica del observador
        R->>F: Verificar confirmaciones
        R-->>A: Estado elegible para reanudar
        A->>R: GET original con Tollguard-Resume y prueba fresca
    else Confirmación inmediata
        B-->>F: Evidencia canónica
    end
    R->>F: Reclamar entrega si está confirmada
    F-->>R: Reserva única
    R-->>A: 200 PAYMENT-RESPONSE y contenido
```

Ambas ramas requieren evidencia del observador antes de reservar la entrega. El comercio o su plataforma delegada y el facilitador se autentican entre sí. El servidor resuelve el comercio autorizado y su configuración de cobro. Una entrada del cliente no otorga delegación. El agente nunca llama directamente al firmante. El recurso y el precio se determinan en el servidor. El facilitador recibe la referencia opaca y los términos necesarios, sin acceso al contenido pagado.

### Forma propuesta de los mensajes

| Mensaje | Contenido decodificado | Regla de aceptación |
|---|---|---|
| 402 de descubrimiento · perfil propio | Respuesta informativa con precio orientativo, red, activo y requisitos del SDK. Sin payId ni opción de pago ejecutable. | No iniciar una firma ni presentarlo como oferta x402 interoperable. |
| 402 definitivo · `PAYMENT-REQUIRED` | `x402Version=2`, `resource.url` y una opción en `accepts` con `scheme, network, asset, amount, payTo, maxTimeoutSeconds`. Exigir `extra.paymentFlow=upfront` y el método de transferencia acordado para el modo. Proponer `extra.tollguard` para el perfil, términos, Q y autorización del emisor cuando corresponda. | Una oferta equivale a un solo modo. Mostrar términos completos antes de firmar. El plazo anunciado debe ser coherente con la vigencia original. |
| GET · `PAYMENT-SIGNATURE` | `x402Version=2`, `accepted` idéntico a la opción ofrecida y `payload` con payId y bytes de la transacción patrocinable firmada por el origen, codificados en Base64. | Decodificar y validar la transacción entera. Comparar con los términos persistidos, nunca con valores de confianza suministrados solo por el cliente. |
| 202 · Cuerpo de estado | payId, fase, enlace relativo `Location` y espera sugerida `Retry-After`. | Requiere admisión durable. Sin cuerpo protegido ni recibo de éxito. Puede no haber txId todavía. |
| 200 · `PAYMENT-RESPONSE` | `success=true`, `transaction` final, `network`, `payer` y `amount`. El cuerpo contiene el recurso. | Solo después de confirmación, reserva exclusiva y ejecución satisfactoria. El recibo no sirve de credencial de reanudación. |
| 200 · Consulta de estado | Estado de la cotización, liquidación y entrega, con la evidencia disponible. | No ejecuta el recurso. El SDK distingue la ruta de estado de la ruta de contenido. |

Medir el tamaño de los headers tras la doble codificación de los bytes y el sobre. Probar el límite efectivo de cada salto con Express, Hono, nginx y Cloudflare. Rechazar antes de gastar si la prueba supera el límite acordado. Nunca mover firmas a URLs para sortear un límite.

### Comprobaciones antes de patrocinar

1. Autenticar la integración del servidor, resolver el comercio autorizado y verificar la prueba de continuidad del comprador. Verificar método, recurso, referencia de compra, payId y coincidencia de términos. Un PAYMENT-SIGNATURE y un Tollguard-Resume en el mismo GET son inválidas.
2. Consultar el intento durable antes de responder por caducidad. Una operación admitida anteriormente se reconcilia por su estado incluso si transcurrió el plazo. Verificar origen, firma, llamada, perfil, activo, receptor, cantidad, límites y postcondiciones de todo intento nuevo.
3. Leer saldo sBTC del pagador y STX del sponsor disponible tras reservas. Un fallo del proveedor no equivale a saldo insuficiente. Comprobar otra vez presupuesto y elegibilidad al firmar.
4. Reclamar la intención, reservar recursos locales y registrar el trabajo en la misma transacción SQL. En BYOS remoto el firmante reserva el nonce en su propio dominio por intento. Las solicitudes competidoras reciben estado o conflicto. Una caída previa al commit nunca debe dejar una transmisión huérfana.
5. Solicitar una sola firma por intento estable. Validar el resultado, persistirlo antes del envío y proteger los bytes reutilizables. Tras un timeout conciliar txId y nonces. Evitar reemplazar o crear otra transacción con resultado incierto. Ver [controles del sistema](03-system.md).

## 6. Qué ejecuta Stacks

**Standard.** La transacción llama al token sBTC con monto, pagador, receptor y memo con Q de 32 bytes. El [contrato de referencia](https://github.com/stacks-network/sbtc/blob/main/contracts/contracts/sbtc-token.clar#L108-L115) acepta un memo opcional de hasta 34 bytes. Verificar la versión desplegada en testnet. Leer Q de la llamada original y comprobar el evento real. Aplicar unicidad de intención y de la referencia de transferencia por red.

**Strict.** La transacción llama al Settlement de la oferta. Esa implementación valida el Q firmado por el emisor, su propio destino, guard, generación, altura, pagador y política de sponsor. El guard autoriza al contrato llamante y realiza la inserción única por K. Settlement transfiere el monto íntegro en sBTC y propaga cualquier error. Ambos efectos deben quedar en la misma transacción exitosa. Un registro del guard por sí solo no demuestra que el comercio haya cobrado.

| Control de Strict | Fuente de verdad | Motivo de rechazo o conciliación |
|---|---|---|
| Antes de firmar | Oferta y manifiesto de confianza para esa versión | Destino inesperado, firma inválida, pausa o margen insuficiente |
| Al ejecutar | Settlement, guard y token en la red elegida | Generación retirada, autorización incorrecta, K ya consumida, altura vencida o transferencia fallida |
| Al observar | Transacción canónica, resultado, evento del token y evento de consumo del guard identificado | Discrepancia entre K, Q, escritor, txId o transferencia. Revisar antes de entregar o repetir. |
| Al entregar | Prueba de la clave vinculada, permisos aplicables, recurso histórico y reserva central | Entrega anterior, ejecución incierta o recurso diferente |

### Ejemplo completo durante la transición V1 → V2

Supongamos una compra P de 250 sats con intención K, términos Q1, Settlement V1, guard G1, generación 7, vencimiento de ejecución E = 10 120 y política de profundidad 2. El emisor deja de cotizar V1 en C = 10 000. G1 deja de aceptar su escritura en R = 10 120. Se supone que la admisión UTC fue oportuna y que no hay revocación de emergencia.

| Altura | Acontecimiento | Decisión |
|---|---|---|
| 9 998 | Se emite la oferta de P y se pierde el 402. | El emisor conserva K y Q1. |
| 10 000 | V2 comienza a recibir compras nuevas. | Un reintento de P recupera V1 mientras siga vigente. El emisor no elige otra versión. |
| 10 005 | El agente firma para V1 y el sponsor completa la transacción. | Conservar el intento y su txId. Responder 202 si todavía falta evidencia. |
| 10 119 | V1 liquida a tiempo y G1 registra K y Q1. | Profundidad 1. Sin entrega todavía. |
| 10 120 | V1 pierde permiso de escritura. El bloque previo continúa canónico. | Profundidad 2. La liquidación cumple la oferta y puede entregarse por reanudación. |
| 10 121 | Se vuelve a presentar la prueba ya entregada. | 409. No ejecutar otra vez el recurso. |

**Contraprueba.** Si la primera ejecución ocurre a 10 120, el límite exclusivo ya se alcanzó. Comprobar fallo canónico, saldo, consumo y nonces antes de recotizar. Si una reorganización elimina la inclusión anterior, pausar la entrega y conciliar. Si V1 se revocó de emergencia, evaluar el orden real de inclusión. El usuario debe autorizar cualquier cambio de destino. Una reversión operativa a V1 conserva todos los consumos de G1, incluidos los de V2.

Una prueba firmada para V1 enviada a V2 debe fallar por destino. Para validar el guard, probar además dos ofertas válidas distintas Q1 y Q2 con la misma K. Aceptar solo la primera en el orden canónico. Este ensayo requiere un entorno controlado. El emisor normal nunca genera ambas ofertas. Ver [U02 y U03 del Modelo A](02-contracts.md).

## 7. Estado, tiempo y recuperación

Separar cuatro plazos. El tiempo de espera HTTP limita cuánto permanece abierta la conexión. El límite UTC de la oferta controla la admisión. La altura E de Strict controla la ejecución. La profundidad exigida controla la entrega. No convertir segundos en bloques con una tasa fija. La observación de una transacción admitida continúa tras los vencimientos.

| Dimensión | Transiciones | Regla |
|---|---|---|
| Cotización | `issued → admitted` o `issued → expired` | El intento admitido conserva los términos. No convertirlo en expirado al consultar. |
| Liquidación | `not_started → pending → submitted → included → confirmed` | `pending` significa trabajo admitido. `submitted` requiere evidencia de difusión. `failed` exige fallo definitivo. `reconciling` bloquea la entrega ante incertidumbre. |
| Entrega | `ungranted → reserved → served` | `uncertain` impide otro intento automático. `served` registra ejecución del servidor y no acredita que el usuario haya leído la respuesta. |

**Consulta.** `GET /v1/payments/{payId}` exige prueba fresca de la compra en el origen del comercio y verificación de su ámbito. El adaptador consulta al facilitador con la credencial del servidor. El cliente jamás recibe esa credencial. Responder 404 ante ID desconocido o ajeno. Devolver red, modo, principal de destino, generación si aplica, tres estados, txId final cuando esté disponible, altura y hash del bloque, profundidad observada y requerida, vigencia de la observación y código de error. No exponer credenciales ni transacciones reutilizables.

Ejemplo de lectura abreviada antes de la segunda confirmación. Los identificadores son ilustrativos.

```json
{
  "payId": "<payId>",
  "mode": "strict",
  "network": "<red-testnet>",
  "settlementContract": "<principal>.settlement-v1",
  "writerGeneration": "7",
  "quote": "admitted",
  "settlement": "included",
  "delivery": "ungranted",
  "txId": "<txId-final>",
  "blockHeight": 10119,
  "blockHash": "<hash-canonico>",
  "confirmations": { "observed": 1, "required": 2 },
  "canResume": false
}
```

| Política | Evidencia mínima |
|---|---|
| `fast` | Inclusión exitosa en un bloque canónico de Stacks y eventos válidos. Equivale a profundidad 1. |
| `depth(N)` | Confirmar ascendencia y calcular altura de punta menos altura de inclusión más uno. Probar N = 1 y N = 2. |
| `bitcoin-final` | Deshabilitada hasta demostrar anclaje y verificación de Bitcoin. [Finalidad de Stacks](https://docs.stacks.co/learn/block-production/bitcoin-finality). |

**Repetición.** Una prueba HTTP ya usada se rechaza antes de cualquier efecto. Para un reenvío verificable de pago consumido, devolver 409 sin revelar contenido. Un comprador ajeno no puede deducir el estado mediante códigos de error.

**Reanudar.** Con `canResume=true` repetir el GET original con `Tollguard-Resume: <payId>`, referencia de compra y prueba fresca de la clave vinculada, sin repetir `PAYMENT-SIGNATURE`. El servidor vuelve a comprobar autorización, estado canónico reciente y recurso. El indicador es informativo. La respuesta síncrona y la continuación compiten por la misma reserva transaccional. Solo el ganador ejecuta el manejador. El pay-id nunca actúa como credencial.

| Incidente | Acción |
|---|---|
| 402 perdido | Recuperar la oferta con la misma clave temporal, otra prueba HTTP y la referencia de compra. |
| 202 perdido o respuesta incierta después de firmar | Consultar por pay-id. Si el intento sigue sin admisión, comprobar la oferta y el intento original antes de repetir los mismos bytes. Jamás generar otra firma automáticamente. |
| Operador desconoce si se transmitió | Conservar intento, consultar txId y nonce. No anunciar `settlement_pending` sin difusión acreditada. |
| Pago confirmado y contenido no disponible | Preservar el derecho pendiente o marcar ejecución incierta según exista reserva. Resolver con el comercio sin segundo cobro. |
| 200 perdido tras ejecutar | Devolver estado de entrega y canal de revisión. No ejecutar ni devolver otra copia automáticamente. |
| Pago sin admisión, transferencia tardía, evento ausente o cadena divergente | Conciliar aunque la cotización haya vencido. No aceptar como prueba únicamente un saldo, un memo o el reporte del cliente. |

## 8. Respuestas finales y caché

| HTTP | Código o resultado | Conducta del SDK |
|---|---|---|
| 400 / 431 | `INVALID_PROOF` / `UNSUPPORTED_SPONSORSHIP` / headers excesivos | Corregir el formato. No volver a firmar por defecto. |
| 401 / 403 | `AUTH_REQUIRED` / `BINDING_MISMATCH` | Detener la compra y resolver la identidad o la solicitud. |
| 402 | `PAYMENT_REQUIRED` | Distinguir descubrimiento de oferta definitiva antes de firmar. Un segundo 402 tras la firma exige consultar estado. |
| 422 | `PAYER_INSUFFICIENT_SBTC` | Distinguir saldo insuficiente del pagador sin publicar su saldo. |
| 503 | `SPONSOR_INSUFFICIENT_STX` / `SPONSOR_UNAVAILABLE` / `DEPENDENCY_UNAVAILABLE` | No atribuir el fallo al comprador. Consultar estado antes de reintentar. |
| 409 | `PURCHASE_CONFLICT` / `PAYMENT_IN_PROGRESS` / `PAYMENT_REPLAY` | Resolver la referencia o consultar estado. Nunca entregar contenido en el conflicto. |
| 410 | `QUOTE_EXPIRED` | Oferta caducada sin admisión. Comprobar operaciones inciertas antes de iniciar otra compra. |
| 202 / 200 | Trabajo durable / contenido autorizado | Distinguir respuesta de estado, recibo de liquidación y cuerpo del recurso. |

Aplicar `Cache-Control: private, no-store` en rutas protegidas y de estado, incluidos 200, 202, 402, errores y reanudaciones. Combinar `Vary: PAYMENT-SIGNATURE, Tollguard-Purchase-Id, Tollguard-Resume, Tollguard-Payer, Tollguard-Delivery-Key, Tollguard-Merchant, Tollguard-Operation, Authorization` con valores existentes. Respetar `*`, conservar `Origin` y agregar `Cookie` si se usa sesión por cookie. Verificar el resultado después del manejador de Express y Hono. Probar bypass explícito en nginx y Cloudflare y una ruta pública de control con HIT. Un encabezado aislado no demuestra aislamiento.

Los nombres provisionales `Tollguard-Payer` y `Tollguard-Delivery-Key` representan la dirección propuesta y la clave pública temporal. Para navegadores, permitir los headers necesarios en preflight y exponer únicamente a orígenes autorizados los recibos, la oferta y los headers de seguimiento. No reenviar pruebas ni identidad tras una redirección a otro origen. Redactar pruebas HTTP, datos de pago, identificadores de sesión y referencias correlacionables en logs. La prueba de posesión siempre se verifica en origen, incluso cuando el CDN aplica bypass.

## 9. Ensayos antes de congelar v1

| Caso | Ensayo | Condición de aprobación |
|---|---|---|
| P01 | Recuperar un 402 perdido en dos réplicas durante el cambio de versión. | Misma K, Q y destino. Conflicto al cambiar el recurso. |
| P02 | Reconstruir la oferta en SDK, servidor y Clarity. | Igual representación y Q. Cada cambio de términos o red invalida la autorización. |
| P03 | Presentar prueba Standard y Strict en la ruta contraria. | Rechazo sin emitir una nueva oferta ni patrocinar. |
| P04 | Alterar origen, comisión, función, token, receptor o sponsor requerido. | Verificador y firmante rechazan según su autoridad. En M1 Strict exige sponsor en cadena. Verificar identidad contra Q en ambos modos. |
| P05 | Probar saldo exacto, cada saldo insuficiente y proveedor caído. | Resultados distintos, sin difusión indebida. |
| P06 | Perder respuesta del firmante, del nodo y del servidor por separado. | Un intento económico. Solo marcar pendiente de red si consta difusión. |
| P07 | Enfrentar respuesta síncrona, reenvíos y reanudaciones simultáneas. | Una ejecución del recurso y ninguna copia en los conflictos. |
| P08 | Incluir a E−1 y confirmar después del retiro. Repetir con primera ejecución a E. | Respetar el primer derecho y rechazar la segunda ejecución. |
| P09 | Dos autorizaciones válidas con K común en V1 y V2, en ambos órdenes. | Una sola transferencia y consumo. Cubrir también reversión de lógica. |
| P10 | Perder canonicidad antes y después de entregar. | Bloquear nuevas entregas y conservar las realizadas para conciliación. |
| P11 | Repetir el recorrido con ambos frameworks y proxies, incluida la prueba más grande admitida. | Headers preservados, ninguna fuga y tamaños medidos. |
| P12 | Ejecutar el mismo escenario con operador independiente y administrado. | Solo cambian configuración de confianza e identidades. Sin dependencia obligatoria de un servicio central. |
| P13 | Agente nuevo sin cuenta, API key, cookies ni identidad registrada. Probar descubrimiento y cotización directa. | Completa Standard y Strict con su wallet. El descubrimiento no crea pagos ni reserva comisiones. |
| P14 | Intentar leer estado o retirar con IDs públicos, otra clave, nonce repetido o transacción publicada. | Sin contenido ni estado ajeno. La prueba nueva del comprador legítimo conserva acceso. |
| P15 | Dos agentes con la misma wallet y claves de compra distintas. | Cada uno accede únicamente a su compra. Una wallet compartida no aísla por sí sola a los agentes. |
| P16 | Plataforma delegada para A intenta emitir, consultar o gastar presupuesto de B. | Rechazo antes de firmar. Los IDs enviados por el cliente no amplían permisos. |
| P17 | Rotar la credencial comercial o revocar la delegación durante el cambio V1 → V2. | La credencial vieja pierde acceso. El comercio conserva una ruta autorizada para resolver pagos existentes sin cambiar K ni Q. |
| P18 | Perder la clave temporal tras la firma. | Sin nueva transferencia, sustitución automática de titular ni doble entrega. Conciliación documentada. |

Estos casos complementan las matrices de [contratos](02-contracts.md) y [seguridad](04-security.md). Su definición no acredita ejecución.

## 10. Perfil de M1

Aplicar la política de [06](06-implementation.md). Usar Ed25519 por compra, sponsor exacto en ambas rutas y profundidad dos por defecto. Medir compatibilidad y tiempos antes de publicar. El perfil x402 sigue siendo experimental.
