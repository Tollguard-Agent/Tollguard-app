# 02 · Contratos Clarity y continuidad de pagos

> **Design document, written before the implementation (December 2026), in Spanish.** For the current status see the [M1 matrix](../M1.md). El estado actual está en la [matriz de M1](../M1.md).

[Índice](README.md) · Revisión 0.6 · Modelo A aprobado para Strict en Stacks testnet · Sin despliegue

[06 · Decisiones técnicas](06-implementation.md) fija los valores iniciales de testnet para M1.

**Modelo A aprobado para M1 · Settlement intercambiable con Replay Guard compartido.** Desplegar una versión nueva de Settlement por cada cambio de lógica. Conservar un único registro de consumos por dominio, llamado guard. Durante la transición, V1 y V2 pueden liquidar autorizaciones distintas contra ese mismo registro. Cada pago conserva el destino que firmó el pagador.

**Garantía acotada.** En un cambio programado, una oferta V1 válida conserva su oportunidad de ejecución hasta su límite original. La red puede demorar o rechazar su inclusión. Ante una versión comprometida, la prioridad es detenerla, aunque algunas firmas queden inutilizables. Sustituir el propio guard exige un corte de escritura y conciliación.

## 1. Elegir dónde vive el estado

[Stacks documenta la inmutabilidad del código desplegado](https://docs.stacks.co/get-started/path-to-production). Un contrato nuevo tiene otra identidad y almacenamiento propio. Cambiar una dirección en el SDK no traslada mapas ni modifica transacciones ya firmadas.

| Alternativa | Qué sucede con pagos previos | Evaluación para M1 |
|---|---|---|
| Un contrato con lógica y mapa por versión | Cada versión necesita conocer todo consumo anterior. La convivencia permite registros divergentes. | Descartar para migraciones ordinarias. |
| Router estable con destino dinámico | Una firma dirigida al router podría ejecutar otra lógica si el destino se resuelve al incluirse. Exigiría fijar la implementación en la autorización. | Posponer. Añade permisos, llamadas y otra superficie de fallo. |
| Settlement versionado con guard compartido | Las dos versiones consultan y escriben el mismo mapa. La firma selecciona el contrato exacto. | Modelo A aprobado. Requiere confiar en cada escritor admitido. |
| Núcleo fijo que consume y transfiere, con módulos de política | El núcleo controla el movimiento incluso al cambiar la política. Cambiar el flujo económico obliga a migrar el núcleo. | Modelo B descartado para M1. Alternativa si se exige que ningún módulo externo pueda separar registro y transferencia. |

El [registro del protocolo sBTC](https://github.com/stacks-network/sbtc/blob/main/contracts/contracts/sbtc-registry.clar) es una referencia para autorización de módulos. Tollguard necesita además que puedan coexistir dos versiones mientras vencen las ofertas anteriores.

```mermaid
flowchart LR
    I[Emisor] -->|Elige al cotizar| Q[Oferta fija]
    Q --> W[Billetera]
    W -->|Oferta anterior| A[Settlement V1]
    W -->|Oferta nueva| B[Settlement V2]
    A --> G[Guard G1]
    B --> G
    A --> T[Token sBTC]
    B --> T
    C[Administración] -->|Limita escritores| G
    O[Observador] -. Lee ambas versiones .-> G
    O --> D[(Historial y entregas)]
```

| Estado | Autoridad | Comportamiento al cambiar de versión |
|---|---|---|
| Saldos sBTC | Contrato oficial de la red | Transferencia directa entre pagador y receptor. Sin custodia ni migración de fondos en Settlement. |
| ID consumido y compromiso | Guard común | Inserción permanente en la historia canónica. El administrador no borra ni reasigna. |
| Permisos, pausa y límites | Guard común | Ventanas por principal y generación. El permiso administrativo se separa de la firma de ofertas. |
| Oferta, firma y destino | Emisor, billetera y registro durable del operador | Conservar términos y versión originales. Fijar ABI y decodificador histórico. |
| Nonces, intentos, txId y observación | Operador y cadena | Reconciliar por intento, red y transacción. No recrear el intento al actualizar. |
| Derecho HTTP y ejecución | Base transaccional del comercio u operador | Misma reserva única para V1 y V2. Una actualización nunca vuelve a abrir una entrega. |

Standard usa transferencia directa y exclusión en la base compartida. Nunca cambiar una cotización Strict a Standard al fallar una actualización. El guard no puede impedir transferencias directas de sBTC fuera del protocolo.

## 2. Identidad permanente y autorización variable

**Clave de consumo K.** Dentro de una red, usar la tupla `(operatorId, merchantId, payId)`. Definir `operatorId` como identificador permanente del dominio de pagos, independiente de la empresa que hoy lo opera. Transferirlo junto al historial durante un cambio de proveedor. Los IDs deben ser opacos, de longitud fija y autorizados por el emisor. El pay-id tiene exactamente 32 bytes.

**Compromiso Q.** Incluir K, red, perfil, modo, principal de Settlement, principal del guard, generación, identificador de clave emisora, pagador, receptor, token y activo, monto, referencia de compra, compromiso de la clave temporal de entrega por compra y referencia opaca adicional si el recurso es privado, recurso, vigencia, modalidad obligatoria de comisión, principal obligatorio del sponsor y política de confirmación. Usar la representación canónica del [protocolo](01-protocol.md). Verificar en Clarity los campos necesarios para ejecutar el pago y vincular los restantes al compromiso que vuelve a comprobar el servidor.

**Consecuencia.** Dos ofertas con igual K y distinto Q compiten por un solo consumo. Cambiar de versión, pagador, importe, guard, firmante o txId nunca genera otra K. Una firma de V1 presentada a V2 falla por destino. Para comprobar además la unicidad entre versiones, el ensayo debe incluir dos autorizaciones válidas por separado con igual K. Rechazar una firma mal dirigida por sí solo no demuestra la protección compartida.

El emisor persiste K y Q antes de devolver el 402. La generación identifica una habilitación específica del escritor, independiente de la versión de su código. Settlement debe rechazar una generación diferente de la autorizada por G1 y vincular la generación de Q a la que presenta al guard. Todas las réplicas deben consultar la misma decisión. Una segunda oferta con otro pay-id para la misma compra escaparía a la unicidad de K. Durante reintentos, conservar la referencia de compra y prohibir recotizar automáticamente mientras se desconozca el resultado anterior.

### 2.1. Impacto de Consumer, Merchant y Platform en el Modelo A

**Decisión de arquitectura.** Mantener el mismo guard y las mismas reglas de sustitución para los tres roles. Los permisos comerciales se resuelven antes de emitir la oferta. El contrato recibe los términos económicos autorizados y el origen Stacks. No hay una lista de compradores registrados ni un contrato por plataforma.

| Componente | Ajuste propuesto | Invariante |
|---|---|---|
| Consumer | La dirección propuesta en la oferta se acredita con la firma de origen. Validar que el pagador corresponde a `tx-sender` y la ruta de llamada permitida. | Un identificador o una prueba HTTP no transfieren fondos. |
| Merchant | El emisor resuelve `merchantId` y receptor desde la configuración autorizada. Ambos quedan comprometidos en Q. | Cambiar un receptor requiere otra autorización. El comercio y el pagador pueden usar identidades distintas. |
| Platform | Comprobar delegación por comercio en el servidor. Registrar qué plataforma actuó y con qué permiso solo en la auditoría privada. | Gestionar un comercio no otorga el rol de escritor, de emisor de confianza ni de administrador del guard. |
| Settlement | Incorporar a la representación de Q el compromiso opaco de entrega del [protocolo](01-protocol.md). Recalcular Q y validar autorización y origen. | Los nonces y firmas HTTP se comprueban fuera de cadena. Nunca pasar API keys a Clarity. |
| Guard | Seguir almacenando K y el compromiso validado por el escritor habilitado. | Ni la credencial, ni la plataforma, ni la clave temporal, ni el pagador amplían la clave de consumo. |

**Ejemplo de continuidad.** Una plataforma P emite por delegación una oferta para el comercio M mediante V1. Se activa V2 y M revoca a P. El operador bloquea nuevas acciones de P y conserva K, Q, la referencia de entrega y la versión V1 para que M pueda conciliar directamente. Si la firma ya se difundió, observar el resultado. Si todavía no se admitió, verificar con M si conserva una ruta de patrocinio y permisos vigentes. No sustituir destinatario, sponsor requerido ni destino firmado. Si el recurso solo existía detrás de P y M carece de una ruta de entrega, abrir conciliación. La cadena no puede restituir ese acceso.

**Implicación de ABI.** Antes del primer despliegue, reservar el campo de compromiso de entrega en la tupla canónica del perfil y probar los mismos vectores en SDK y Clarity. Si después cambia su representación, introducir otro perfil con separación de dominio y versiones compatibles de Settlement, conservando K en G1. Una rotación de API key del servidor no requiere cambiar Q, desplegar contratos ni migrar estado.

**Ensayos complementarios.** Para P15–P17 del protocolo verificar que dos agentes con una wallet no intercambian entregas, que una delegación de A no produce una oferta firmada para B y que rotar credenciales entre V1 y V2 no habilita otro consumo. Conservar la prueba U03 de dos autorizaciones válidas para una K común.

### 2.2. Aislamiento entre operadores

Un guard compartido por versiones de Settlement pertenece a un dominio de confianza. Para M1 compartir G1 únicamente entre escritores revisados por el mismo operador. Limitar cada escritor al dominio autorizado y validar el comercio contra la oferta del emisor. No admitir en G1 escritores controlados por terceros sobre la base de su compatibilidad de interfaz. La delegación de Platform solo concede acciones de servidor.

La [salida de un comercio](03-system.md) no autoriza sellar G1 ni revocar una versión que otros comercios necesitan. Si el nuevo operador usa otro guard sin vínculo histórico, la exclusión en cadena queda acotada a cada despliegue. Conservar referencias anteriores, drenar ofertas y rechazar su reutilización en la nueva instalación. Reservar el sellado de la sección 6 para la sucesión de la autoridad completa.

### 2.3. Patrocinio y Modelo A

En M1, `managed` y `byos` ejecutan la misma ruta de Settlement. El emisor vincula la modalidad a Q y valida la política del comercio. Settlement debe exigir presencia de [`tx-sponsor?`](https://docs.stacks.co/reference/clarity/keywords) para ambas y exigir igualdad con el principal obligatorio de Q. La cadena permite comprobar al sponsor efectivo. La relación comercial, la autorización de Platform y los presupuestos internos se verifican fuera de cadena.

Mantener K y el guard independientes de la modalidad. Una oferta de V1 con sponsor propio conserva sus condiciones aunque el comercio pase a administrado en V2. Si no puede completarse, conciliar primero. Ninguna rotación legitima un segundo consumo o un cambio de destinatario.

Reservar `self-paid` para un perfil futuro con autorización ordinaria, ausencia de sponsor y límites de gasto del pagador. Rechazarlo en M1. Si cambia la ABI o la validación, desplegar un escritor nuevo que reconozca explícitamente el perfil y comparta el guard conforme a las reglas de continuidad. No relajar V1 mediante una bandera de configuración.

## 3. Contratos y permisos mínimos

[M07](../../contracts/README.md) implementa estas operaciones en Clarity 3. La guía recoge la ABI, las aprobaciones, la rotación y los [costes de Simnet](../../evidence/m1/m07-simnet.log). El despliegue público sigue pendiente.

| Operación | Llamante y efecto |
|---|---|
| Settlement · `settle` | El pagador llama a la versión fijada. Valida Q, origen, emisor y vigencia. Solicita consumo a G1 y transfiere sBTC en la misma operación. |
| Guard · `consume` | Solo contrato escritor autorizado e identificado por `contract-caller`. Requiere generación válida, altura dentro de ventana y K libre. Registra compromiso, escritor real, generación y altura. |
| Guard · `get-consumption` | Lectura histórica por K, incluso en pausa o tras retirar un escritor. Diferenciar ausencia demostrada de lectura fallida. |
| Guard · `get-writer` y `get-status` | Consultar permisos, límites de altura, pausa y estado de sellado sin depender del manifiesto externo. |
| Guard · programar, limitar y revocar | Autoridad de actualización bajo control separado. Solo principales de contrato revisados. Una generación retirada nunca se reactiva. |
| Guard · pausa y reanudación | El guardián puede pausar. Reanudar requiere autoridad de actualización y comprobación de estado. La pausa no extiende ofertas. |
| Guard · sellar | Operación irreversible, separada de una pausa. Cierra todas las escrituras y cambios de permisos. Mantiene lectura y fija el único sucesor permitido. Reservada para migrar G1. |

### Reglas específicas de Clarity

- Para el perfil de cuenta directa de M1, vincular `tx-sender` al pagador autorizado y comprobar que el llamante inmediato corresponde al origen esperado. Restringir el tipo de pagador admitido. Una comparación de igualdad aislada no demuestra por sí sola el recorrido de llamada. En G1 validar al escritor por `contract-caller`. El sponsor financia STX y no adquiere derechos sobre el saldo del pagador. [Contexto de llamada y patrocinio](https://docs.stacks.co/reference/clarity/keywords).
- Fijar guard y token mediante referencias estáticas en cada Settlement. Un trait define forma, sin certificar la implementación. Si se admite despacho dinámico, comparar `contract-of` con la identidad autorizada y el destino de Q. Los valores trait no se almacenan en mapas. [Referencia de Clarity](https://docs.stacks.co/reference/clarity/functions).
- Insertar K con `map-insert`, comprobar su booleano y propagar cualquier fallo mediante un resultado público de error. Comprobar también la respuesta efectiva del token. Evitar convertir un fallo interno en éxito exterior. [Semántica de llamadas, inserción y reversión](https://docs.stacks.co/reference/clarity/functions).
- Conservar el origen pagador al llamar al [token sBTC](https://github.com/stacks-network/sbtc/blob/main/contracts/contracts/sbtc-token.clar#L108-L115). La billetera limita el gasto mediante [postcondiciones](https://docs.stacks.co/learn/transactions/post-conditions). Verificar explícitamente el receptor, el evento del activo y el éxito canónico. Una reversión de efectos económicos puede igualmente implicar coste de red y consumo de nonce. Conciliar ambos.
- La base local fija Clarity 3 y epoch 3.1. Usar `stacks-block-height` para los límites del contrato. No confundir altura de Stacks, altura de Bitcoin y segundos UTC. Evitar depender de primitivas posteriores sin revisar compatibilidad.

**Límite de confianza.** G1 controla la admisión y unicidad de sus registros. Un escritor defectuoso podría marcar un ID sin pagar o invocar el token al margen de G1. Por eso cada principal requiere revisión del flujo completo. Restringir también billetera, patrocinio y observación. El servidor solo entrega tras correlacionar consumo, transferencia y autorización en la misma transacción exitosa. Una revocación en G1 protege únicamente las rutas que respetan su resultado.

## 4. Actualización programada con pagos en curso

### Dos relojes y tres alturas

El servidor admite antes del instante UTC pactado. El contrato exige que la altura de ejecución sea inferior al vencimiento firmado de la oferta, `E`. Una oferta firmada en manos de un cliente podría llegar directamente a la cadena. La revocación de una sesión HTTP no anula una transacción ya autorizada. Si se requiere que toda llamada pase por un sponsor específico, incluir su identidad en Q y exigirla en contrato. Dejar esa elección explícita antes de testnet.

| Símbolo | Ejemplo | Función |
|---|---:|---|
| A | 9 980 | Primera altura en que G1 admite V2. Esperar evidencia canónica de la autorización antes de emitir. |
| C | 10 000 | Corte de emisión. El emisor deja de cotizar para V1 y empieza a usar V2. Persistir esa decisión incluso si la punta retrocede. |
| R | 10 120 | Primera altura sin ejecución V1. Debe cubrir cada vencimiento V1 emitido, es decir, `R ≥ máximo E de V1`. |

Las cifras ilustran el orden, sin prometer tiempos de red. Entre C y R ambas versiones pueden ejecutar ofertas válidas. Una oferta V1 con E = 10 040 sigue siendo ejecutable a 10 039, pero caduca a 10 040 aunque V1 siga habilitada. Otra incluida a 10 119 puede alcanzar el umbral de confirmación después de 10 120 sin necesidad de ejecutar de nuevo.

```mermaid
sequenceDiagram
    participant I as Emisor
    participant P as Pagador
    participant V1 as Settlement V1
    participant V2 as Settlement V2
    participant G as Guard G1
    participant O as Observador
    I->>P: Oferta K1 para V1 antes de C
    Note over I,G: Corte C. Solo las ofertas nuevas cambian
    I->>P: Oferta K2 para V2
    P->>V2: Ejecuta K2
    V2->>G: Consume K2
    P->>V1: Ejecuta K1 mientras siga vigente
    V1->>G: Consume K1
    Note over V1,G: Altura R. Cierre de escrituras V1
    O->>G: Comprueba K1 y K2
    Note over O: Sigue confirmando ambas versiones
```

El diagrama resume los consumos exitosos. Cada consumo requiere además la transferencia atómica correspondiente. Los pagos pueden incluirse en cualquier orden compatible con sus nonces.

### Procedimiento del operador

1. **Preparar.** Publicar V2 sin permiso de escritura. Fijar red, principal completo, fuente revisada, ABI, versión Clarity, epoch, guard, token, generación, claves emisoras, esquema de eventos y decodificador. Desplegar lectores, SDK y observador capaces de entender ambas versiones antes del primer pago V2. Ensayar una reversión.
2. **Acotar V1.** Serializar en el emisor la programación del cambio y la creación de ofertas. Inventariar ofertas ya firmadas, incluso no presentadas, y tomar el máximo E. Fijar R sin acortar ninguna. Limitar toda emisión V1 posterior a E ≤ R. Si falta el inventario o existe una oferta sin límite demostrable, detener el retiro programado. Un corte escrito en el manifiesto por sí solo no revoca transacciones.
3. **Habilitar.** Registrar en G1 el principal V2, su generación y altura inicial. Comprobar en cadena las ventanas de ambas versiones y los permisos de emisor. G1 debe rechazar generaciones equivocadas y vencimientos que excedan el fin del escritor. No iniciar V2 con una lectura atrasada ni una activación huérfana.
4. **Cambiar emisión.** Al alcanzar C y cumplir las precondiciones, actualizar una única política durable de emisión. Cada oferta y trabajo conserva el destino original. Retirar V1 de la creación de ofertas, manteniendo firma de sponsor, transmisión y observación de ofertas V1 válidas. Si V2 aún no está lista, detener ofertas nuevas o reprogramar con permisos comprobados. Evitar extender firmas existentes.
5. **Drenar.** Vigilar por versión las ofertas aún válidas, pendientes de firma, transmitidas, incluidas sin confirmar y en conciliación. Revisar reservas y nonces de pagador y sponsor. Evitar que un cambio de cola reordene operaciones de una misma cuenta. Una oferta incluida espera confirmaciones incluso si vence después.
6. **Retirar.** En R el propio guard bloquea a V1 por altura, sin esperar un trabajo de administración. Confirmar la transición sobre la cadena canónica antes de darla por cerrada. Mantener decodificadores, manifiestos y lector histórico. Cerrar el incidente de migración solo con los pendientes conciliados o individualmente asignados.

**Rotación de claves.** Una clave emisora nueva sirve para ofertas nuevas. Mantener la validación de la anterior hasta su último E durante una rotación normal. Si el emisor está fijado en el código, desplegar una versión nueva para cambiarlo. Si la clave queda comprometida, tratarlo como emergencia. La clave de despliegue, el administrador y el sponsor deben ser independientes. Proponer transferencia administrativa en dos pasos y aprobación múltiple para permisos y sellado.

### Tratamiento por estado de pago

| Estado al cortar | Acción permitida | Qué evitar |
|---|---|---|
| Oferta V1 emitida y sin firma del pagador | Permitir firmar V1 dentro de sus límites y con margen razonable. Si caduca, consultar el estado antes de recotizar. | Sustituir el principal dentro de la oferta. |
| Firma de origen recibida | Validar el destino original y reservar una sola vez. Preservar la firma si sigue vigente. | Firmar como pagador o mover la firma a V2. |
| Patrocinada, envío desconocido o en mempool | Mantener intento, txId, bytes y nonces. Consultar la red y retransmitir solo el mismo material si sigue siendo elegible. | Suponer fallo por timeout o emitir una operación competidora. |
| Incluida antes de E y R | Seguir el bloque y el umbral firmado con decodificador V1. | Evaluar retroactivamente el vencimiento contra la altura de confirmación. |
| Confirmada sin entrega | Reanudar con prueba fresca del titular de la compra y la reserva única del [sistema](03-system.md). | Exigir un segundo pago porque cambió la versión. |
| Entrega reservada, servida o incierta | Mantener la decisión previa. Revisar una caída durante el manejador. | Liberar la reserva al cambiar de contrato. |
| Bloque huérfano o evidencia contradictoria | Suspender nuevas entregas, reconstruir desde el ancestro común y revisar K, txId, eventos y nonces. | Confundir una vista SQL antigua o un único nodo con la historia definitiva. |
| Fallo definitivo o expiración sin inclusión | Conciliar posibles intentos y confirmar que ninguno puede liquidar. Solicitar nueva autorización si el usuario desea continuar. | Crear otro pay-id en automático. |

## 5. Reversión de lógica y parada de emergencia

**Problema operativo en V2 con G1 íntegro.** Detener nuevas ofertas V2. Si V2 es segura, permitirle terminar su ventana. Volver a cotizar con V1 solo si continúa autorizada y puede cumplir los límites. Si ya fue retirada, usar otra generación vinculada a firmas nuevas o desplegar una copia revisada con otro principal. Si V1 no incluye generación en sus validaciones, prohibir reactivarla. En todos los casos, conservar G1 y consultar también los consumos realizados por V2.

**Defecto crítico o clave comprometida.** Detener emisiones y patrocinio, pausar o revocar al escritor afectado en G1 y verificar la inclusión del cambio. Si comparten el componente afectado, pausar ambas versiones. Preservar lectura y conciliación. El orden canónico determina si un pago se ejecutó antes o después de la revocación, incluso dentro del mismo bloque. Una transacción ya difundida no se puede dar por cancelada por una acción local.

**Recuperación.** Clasificar cada K por resultado económico y entrega. Ante transferencia sin registro válido, consumo sin transferencia, o saldo ambiguo, bloquear reintento automático y abrir investigación. Si el pago se confirmó correctamente, respetar el derecho pendiente. Si ya no puede ejecutarse, obtener consentimiento y firma nuevos para continuar. Documentar costes de red y compensaciones pendientes. Una pausa no revierte transferencias finalizadas.

## 6. Sustitución excepcional del registro de consumos

**Regla innegociable.** Puede haber varias versiones de Settlement habilitadas sobre un registro común. Para cada K solo puede existir una autoridad activa de escritura. El nuevo registro debe rechazar toda K consumida en la historia previa antes de aceptar la primera escritura.

### Sucesión de G1 a G2

| Fase | G1 | G2 | Condición |
|---|---|---|---|
| Preparación | Escribe y lee | Deshabilitado | G2 referencia estáticamente a G1 y entiende la clave histórica. Preparar Settlement nuevo fijado a G2. |
| Drenaje | Termina ofertas originales | Deshabilitado | Detener emisión Strict y esperar el límite máximo de ejecución. Conciliar operaciones ambiguas. |
| Sellado | Solo lectura irreversible | Deshabilitado | Administración fija el principal único de G2 y sella G1 en la misma operación. Verificar inclusión canónica y política de confirmación administrativa. |
| Activación | Solo lectura | Lee ambos y escribe solo en G2 | G2 comprueba que G1 está sellado a favor de su principal y que mantiene la misma identidad de dominio. |
| Operación | Histórico consultable | Activo | Para cada K, exigir ausencia demostrada en G1 e inserción única en G2. Exponer lectura consolidada y procedencia. |

Implementar en G1 desde su primera versión una interfaz histórica mínima y estable. Para evitar dependencias estáticas circulares, G1 conserva el principal sucesor como dato, sin llamar al sucesor. G2 consulta el estado de G1. El control de permisos no debe poder reabrir G1, sustituir su sucesor ni borrar sus registros una vez sellado. Un fallo de lectura histórica debe impedir la escritura nueva.

**Punto de no retorno.** Antes del sellado se puede cancelar el cambio. Después, la recuperación avanza mediante el sucesor. Aunque G2 aún no tenga pagos, G1 continúa sellado. Una vez que G2 acepta pagos, volver a G1 dejaría fuera esos consumos. Una corrección de lógica debe apuntar a G2. Una corrección de almacenamiento exige otro sucesor capaz de consultar toda la historia.

**Coste y disponibilidad.** Ensayar el coste máximo de lectura histórica y ejecución completa, incluidos errores, sobre el epoch objetivo. Para M1 diseñar y probar una sucesión como máximo. No prometer una cadena ilimitada de consultas. Una equivocación al fijar el principal sucesor o un fallo de lectura del guard anterior puede detener Strict. Exigir revisión independiente de ambos contratos, prueba de sucesión y confirmación de la dirección exacta antes del sellado. Si no se puede demostrar la integridad de G1, mantener el sistema detenido para ese dominio. Los eventos indexados son evidencia de conciliación, no una sustitución automática de los mapas.

### Cuándo no migrar

Un índice adicional para el dashboard, un campo nuevo en recibos, cambios de precio o un contrato de liquidación distinto normalmente se resuelven con proyecciones, eventos versionados o un nuevo escritor. Reservar la sustitución del guard para cambios incompatibles de su interfaz o de sus garantías. Cambiar una clave del mapa requiere conservar una búsqueda inequívoca de la K histórica. Si esa correspondencia se pierde, la transición no es segura.

## 7. Ensayos de aceptación de la arquitectura

Estos escenarios son requisitos de validación propuestos. No se han ejecutado. El [prototipo de Simnet](../../contracts/contracts/replay-guard.clar) actual permite consumir directamente por pagador e ID. Carece de autorización de escritor, liquidación conjunta, generaciones y sellado. No desplegarlo como guard de M1.

| Caso | Preparación y acción | Resultado comprobable |
|---|---|---|
| U01 | Oferta V1 anterior al corte y V2 nueva con otra K. Ejecutar primero V2. | Ambas liquidan con su destino original. Una entrega por K. |
| U02 | Reutilizar oferta firmada V1 en V2 o alterar guard, red, receptor, token o importe. | Rechazo antes de consumo y sin transferencia. |
| U03 | Dos ofertas válidas independientes, igual K, distintos destinos. Probar ambos órdenes e inclusión dentro de un bloque. | Un único consumo, un débito sBTC y un abono. La segunda operación falla por K ocupada. |
| U04 | Ejecutar a E−1 y E con IDs distintos. Repetir a R−1 y R con E = R. Intentar fijar E > R. Confirmar después de R. | Los límites son exclusivos. Verificar también el permiso de escritor aisladamente para distinguirlo del vencimiento de la oferta. |
| U05 | Fallo de token tras inserción, error de guard, postcondición fallida y monto inválido. | Sin transferencia sBTC ni consumo parcial. Conciliar fees y nonces aparte. |
| U06 | Llamada directa al guard, intermediario inesperado, escritor falso con trait compatible, administrador no autorizado. | Sin cambios de saldo, consumo ni permisos. |
| U07 | Consumir por V2, volver a lógica anterior sobre G1 y presentar la misma K. | Rechazo. Probar además que antiguas firmas no reviven al cambiar la generación. |
| U08 | Cortar tras firma, tras transmisión sin respuesta y tras reservar entrega. Reiniciar dos réplicas. | Mismo intento y misma reserva. Sin nueva autorización económica ni segunda ejecución. |
| U09 | Revocar antes y después del pago dentro del mismo bloque en simulaciones separadas. | El orden determina el resultado. Mantener lectura y conciliación para ambos casos. |
| U10 | Intentar activar G2 antes de sellar G1, activar otro sucesor y reabrir G1 tras sellar. | Todas las operaciones se rechazan. Nunca hay dos autoridades de escritura. |
| U11 | Consumir en G1, sellar y repetir en G2. Consumir una K nueva en G2 y revertir la lógica sobre G2. | Historial consolidado. Ninguna K consumida vuelve a pagar. |
| U12 | Simular lectura histórica fallida o coste fuera de presupuesto. | Se detiene la operación completa sin efectos parciales. Registrar coste y margen. |
| U13 | Simular pérdida de canonicidad de activación, sellado o pago después de que el observador los haya leído. | Suspender decisiones dependientes de evidencia obsoleta, reconciliar y conservar entregas previas. |
| U14 | Rotación ordinaria y revocación de una clave emisora comprometida. | La primera respeta ofertas vigentes. La segunda detiene la ruta comprometida y clasifica cada pendiente. |

**Reparto de pruebas.** Simnet cubre permisos, mapas, límites, orden y atomicidad. Integración con base y trabajadores cubre reinicios, transmisión incierta y entrega. Simular divergencias de cadena en el observador y usar testnet para demostrar un pago sBTC firmado por el pagador, la coexistencia de versiones y la consulta histórica. No inducir incidentes en una red pública.

**Evidencia por caso.** Guardar commit, red, epoch, contratos, generación, altura y orden, K sintética, txIds, estados de G1 y G2, eventos del token, saldos previos y finales, nonces, número de entregas y resultado esperado frente al observado. Redactar firmas y credenciales. Enlazar desde [evidencia M1](../../evidence/m1/README.md). La matriz amplía el [modelo de amenazas](04-security.md) sin cambiar los términos originales del hito.

## 8. Controles previos al despliegue

Aplicar [06](06-implementation.md) para ventanas, multifirma, pausa y revisión. Medir inclusión, verificar el margen de patrocinio y ensayar activación y retiro. Mantener G1 en testnet durante M1. Limitar el sellado irreversible y la sucesión a entornos aislados. Registrar custodios y responsables antes de desplegar.
