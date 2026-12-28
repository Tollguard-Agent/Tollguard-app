# 05 · Integración del SDK y compatibilidad con x402

> **Design document, written before the implementation (December 2026), in Spanish.** For the current status see the [M1 matrix](../M1.md). El estado actual está en la [matriz de M1](../M1.md).

[Índice](README.md) · Revisión 0.2 · Diseño de interfaz para [el protocolo v1](01-protocol.md)

[06 · Decisiones técnicas](06-implementation.md) fija los valores iniciales de testnet para M1.

**Aprobado.** Una clave temporal por compra, sin cuenta ni API key del comprador. La wallet autoriza el gasto. El SDK demuestra continuidad para recoger la respuesta. M1 admite patrocinio administrado y propio. El pago de comisiones STX por el comprador se reserva para una etapa posterior.

**En revisión.** Las interfaces siguientes son bocetos de diseño. No son funciones disponibles, paquetes publicados ni resultados de pruebas.

## 1. Experiencia para el desarrollador

**Objetivo de integración.** El comprador conserva la misma llamada con ambos patrocinadores. El comercio configura quién paga STX en la política del recurso. El cliente verifica la propuesta sin conocer direcciones internas de firmantes ni credenciales del operador.

| Eje | Valores | Quién decide |
|---|---|---|
| Rol | Consumer, Merchant, Platform | Acción y delegación efectivas |
| Alojamiento | Facilitador propio o administrado | Operador y comercio |
| Liquidación | `standard` o `strict` | Política del recurso y aceptación de la wallet |
| Comisión | `managed` o `byos` en M1. `self-paid` futuro | Comercio u operador autorizado al cotizar. El comprador puede rechazar. |

Que una plataforma utilice Tollguard Cloud no le obliga a delegar la custodia de su sponsor. Puede conectar su firmante propio al servicio. Una instalación independiente debe poder completar BYOS sin contratar a Tollguard. Usar patrocinio administrado requiere una relación comercial del backend con el proveedor de STX.

### Punto de entrada por rol

| Situación | Cambio mínimo propuesto | Qué conserva |
|---|---|---|
| Consumer con wallet Stacks | Configurar un cliente y sustituir el GET de pago por una llamada con límite de gasto. | Wallet, firmante local y API de lectura de la respuesta. |
| Aplicación con x402 | Añadir un adaptador solo a las rutas Tollguard. | Cliente, políticas y redes de las demás rutas. |
| Merchant | Configurar el conector del operador una vez y proteger la ruta en Express o Hono. | Manejador del recurso, autenticación propia opcional, precio y receptor configurados. |
| Platform | Resolver en el backend el Merchant autorizado y aplicar la política de ese comercio. | Identidades y presupuestos separados. El agente comprador no recibe credenciales de plataforma. |

### Consumer

El [SDK Node de M03](../../packages/sdk/README.md) usa una política por ruta con los principales de confianza del comercio y los sponsors. El integrador configura wallet y almacén al iniciar. Mantener la clave de protección separada del archivo.

```ts
import { createTollguardClient } from "@tollguard-stacks/sdk/buyer"

const reports = createTollguardClient({
  origin: "https://reports.example",
  network: "testnet",
  wallet,
  store,
  operatorId: config.operatorId,
  merchantId: config.merchantId,
  resources: { "/daily": config.dailyPolicy },
})

const result = await reports.get("/daily", {
  maxSats: 250n,
  operationId: job.id,
})
```

- El SDK rechaza una oferta que exija STX al pagador en M1, incluso si la wallet tiene saldo. El parámetro `maxSats` limita la compra en sBTC. No autoriza comisiones STX. El consumidor puede restringir la lista a una sola modalidad. El comercio no puede ampliarla.
- El SDK transforma una referencia estable del trabajo en una asociación **local** con purchaseId y la clave de compra. No publicar el identificador interno del trabajo. En M03 el integrador proporciona una referencia estable antes del primer gasto.
- Devolver un resultado explícito. Con `delivered`, exponer la respuesta HTTP y el recibo. Con `pending`, devolver una referencia local para `reports.resume(operationId)`. Con `review`, indicar la razón y no pagar de nuevo. Una consulta de estado nunca devuelve el contenido protegido.
- El límite se expresa en sats de sBTC por compra. Vincular la política al origen permitido, red, activo y modo. Comprobar destinatario y condiciones económicas antes de solicitar la firma. Pedir confirmación si falta autorización de gasto. Prohibir aprobación ilimitada por defecto.
- Cancelar la espera HTTP detiene el seguimiento local. Una transacción difundida puede completarse. La siguiente llamada con el mismo identificador recupera la operación. Para comprar de nuevo, crear una operación distinta deliberadamente.

### Merchant y Platform

La [guía M06](../standard-http.md) describe la interfaz implementada para Standard. El callback de protect devuelve una Response. Los ejemplos Strict a continuación son de diseño.

Boceto de ruta con el mismo contrato lógico en Express y Hono. `operator` representa una conexión local o autenticada desde el backend. `merchant` procede de configuración de confianza. El precio se fija en una única política versionada.

```ts
const report = {
  resource: "daily-v1",
  amountSats: 250n,
  mode: "strict",
  sponsorship: { mode: "managed", policyRef: "test-budget" },
}
app.get("/daily", protect({ operator, merchant, ...report }), serveReport)
```

Con BYOS solo cambia la política de la ruta. El operador debe haber registrado previamente una conexión del titular con permisos para ese entorno y comercio.

```ts
const ownSponsor = {
  mode: "byos",
  policyRef: "merchant-test-budget",
  signerRef: "merchant-test-wallet",
}
app.get("/daily", protect({ operator, merchant, ...report, sponsorship: ownSponsor }), serveReport)
```

Los ejemplos son alternativas para la misma ruta. `policyRef` y `signerRef` son referencias privadas del backend. Nunca se incluyen en la oferta pública. Una referencia desconocida, de otra red o sin permiso bloquea la activación de la ruta. Si el operador central gestiona precio y política, los parámetros locales son restricciones a verificar, no instrucciones para sobrescribir su configuración.

El adaptador publica una ruta de estado autorizada en el mismo origen y documenta su montaje. Aplicar los headers al resultado final. Ejecutar el manejador únicamente tras reservar la entrega en el operador. Para Platform, resolver el comercio real antes de cotizar y verificar la delegación en cada operación. Un campo del cliente nunca selecciona libremente el receptor.

### Preparación y comprobación de capacidades

| Paso | Managed | BYOS |
|---|---|---|
| Alta de backend | Vincular aplicación, cuota y política del proveedor. | Registrar firmante propio, red, principal comprobado, responsable y alcance. Verificar conexión autorizada sin exponer secretos. |
| Verificación de inicio | Comprobar versiones compatibles, red, token, permisos y estado del servicio. | Además, comprobar recuperación por intento, exclusividad de nonce y presupuesto del titular. |
| Antes de cotizar | Resolver una modalidad activa y los parámetros públicos. | Igual. No aceptar URL o selector de wallet enviado por el comprador. |
| Firma | Firmante administrado revisa la reserva. | El titular revalida el intento y conserva la autoridad sobre su wallet. |
| Incidencia | Detener la cola afectada y conciliar. | Consultar al mismo firmante mediante el intento estable. Si hay incertidumbre, no transferir el trabajo a otro sponsor. |

Proponer un diagnóstico de inicio que liste capacidades y motivos de incompatibilidad sin transmitir fondos, iniciar firmas ni revelar saldos. Verificar que la wallet puede devolver **una transacción patrocinada firmada solo por el origen sin difundirla**, para el contrato, función, red y postcondiciones solicitados. Una wallet que solo ofrece firmar y transmitir no satisface esta integración. Detectarlo antes de pedir aprobación de gasto.

## 2. Una oferta firmable por compra

**Cliente configurado.** El SDK valida el destino, guarda la referencia y la clave temporal, y envía prueba de posesión en el primer GET. El 402 ya contiene la oferta definitiva de [01](01-protocol.md). Una compra inmediata requiere dos solicitudes al recurso. Las firmas temporales las genera el SDK sin interacción con la wallet. Solo el origen de la transacción requiere autorización económica del pagador.

**Descubrimiento público.** Un GET sin perfil obtiene 402 informativo, sin alternativa ejecutable, sin autorización de emisor y sin encabezado de oferta x402. Incluir precio indicativo, guía y versión mínima del perfil. Un cliente genérico podría mostrar un error de interpretación. Debe ser posible descubrir la integración mediante documentación o metadatos antes de invocar su motor automático de pago. Nunca exponer una transferencia genérica como si cumpliera Strict.

**Resultado pendiente.** Si el operador retorna 202, respetar el plazo de espera y consultar el estado con nuevas pruebas temporales. Resolver Location contra el origen autorizado, exigir misma ruta de estado y mismo payId. Si no se cumplen, detenerse. Con autorización vigente, reanudar en la URL original sin reenviar PAYMENT-SIGNATURE. Limitar intentos y tiempo total. No ejecutar reintentos automáticos de compra ante 402 repetido, 409, errores de interpretación, desconexiones o redirecciones.

### Mensajes y resultados que devuelve el SDK

| Situación | Resultado propuesto | Acción del integrador |
|---|---|---|
| Antes de autorizar, falta el modo de comisión, es desconocido o es `self-paid` | `rejected / UNSUPPORTED_SPONSORSHIP` | Mostrar incompatibilidad. Sin firma, difusión ni cambio de modo. |
| Wallet sin autorización patrocinada de origen | `rejected / WALLET_UNSUPPORTED` | Solicitar una wallet compatible antes de gastar. |
| El operador no puede contactar al sponsor antes de iniciar el trabajo | `rejected / SPONSOR_UNAVAILABLE` si está demostrado que no existe intento | Resolver configuración o disponibilidad. No generar otra firma automáticamente. |
| 422 por sBTC o 503 por STX insuficiente | Conservar el código del [protocolo](01-protocol.md) y el estado de admisión | Distinguir comprador de operador. No sugerir al comprador fondear STX en M1. |
| El sponsor pudo firmar, pero no respondió | `pending` con referencia a estado si la admisión es durable. `review` si no se recupera el estado | Consultar la misma operación. No anunciar difusión sin evidencia. |
| 202 tras transmitir | `pending` | Reanudar con la clave temporal. El SDK valida que estado y recurso pertenezcan a la operación. |
| 200 del recurso y recibo comprobado | `delivered` | Utilizar el contenido. Un 200 de la ruta de estado nunca satisface la compra. |
| 409 por entrega consumida o respuesta perdida tras ejecutar | `review` o estado final ya conocido | Mostrar estado y canal de resolución. No volver a ejecutar el recurso. |

El SDK distingue la fase de la operación del código HTTP. Ante una respuesta ambigua posterior a la firma se prioriza la consulta de estado. `rejected` solo es admisible si se conoce que no hay una operación económica pendiente. El SDK jamás convierte un error de patrocinio en un pago con fondos STX del consumidor.

### BYOS con un firmante remoto

```mermaid
sequenceDiagram
    participant M as Servidor del comercio
    participant F as Facilitador
    participant S as Firmante del titular
    participant N as Nodo Stacks
    M->>F: Prueba de compra y origen firmado
    F->>F: Admitir intento y reservar cuota local
    F->>S: Orden autorizada por attemptId
    S->>S: Verificar, reservar nonce y guardar resultado
    alt Respuesta perdida
      F->>S: Consultar el mismo intento
      S-->>F: Resultado persistido o estado incierto
    else Firma disponible
      S-->>F: Transacción completada
    end
    opt Solo con firma completa verificada
      F->>F: Conservar txId y bytes finales
      F->>N: Transmitir
    end
    F-->>M: Estado de la intención
```

La orden contiene la referencia estable del intento, red, compromiso Q, autorización de origen, identidad de sponsor esperada según política y tope de comisión. La conexión se autentica en ambos extremos. El mismo ID con otra orden se rechaza. El resultado distingue pendiente, firmado, denegación terminal e incertidumbre. Una consulta sin registro tras una desconexión no demuestra que la operación nunca empezó. El firmante no transmite por su cuenta. Una denegación o caída nunca sustituye BYOS por Managed automáticamente.

## 3. Qué reutilizamos de x402

La referencia técnica fijada es la [especificación v2, revisión 6025422](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/specs/x402-specification-v2.md). Distinguir compatibilidad del sobre HTTP, construcción de la transacción Stacks y continuidad de la compra. Un cliente puede entender el sobre y carecer de las otras dos capacidades.

| Campo de la oferta | Propuesta de M1 | Comprobación del comprador |
|---|---|---|
| `x402Version`, `scheme` | 2, `exact` | Exigir ambos. La coincidencia por sí sola es insuficiente. |
| `network`, `asset`, `amount`, `payTo` | Red Stacks acordada, token fijado, monto decimal en sats y principal receptor | Comparar con la configuración de confianza, presupuesto y transacción que se firmará. |
| `extra.paymentFlow` | `upfront` explícito | Rechazar otro orden o ausencia. El operador valida al liquidar, confirma antes de ejecutar el recurso y no usa una fase pública previa de `/verify` para reservar fondos. |
| `extra.assetTransferMethod` | Candidatos privados `tollguard-stacks-standard-v1` y `tollguard-stacks-strict-v1` | Exigir método conocido y modo coherente. Son propuestas de Tollguard, sin registro oficial. |
| `extra.tollguard` | Versión de perfil, vínculo a la clave temporal, términos, Q, política de comisión y datos Strict cuando corresponda | Recalcular el compromiso y cotejarlo con la oferta persistida. Ausencia o inconsistencia impide firmar. |

La [definición de exact](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/specs/schemes/exact/scheme_exact.md) permite distinguir quién transmite y cuándo se ejecuta el recurso. El esquema predeterminado de autorización liquida después del manejador. Tollguard exige liquidación anticipada. El nombre del método describe cómo mover el activo. No usar una extensión opcional como único indicador de una condición de seguridad obligatoria.

### Negociación de la comisión

Fragmento ilustrativo de `extra` para una oferta Strict. El método identifica la ruta de liquidación. La política de comisión representa quién cubre STX. Al cambiar de proveedor se conserva el método. Ver la oferta completa en [01](01-protocol.md).

```json
{
  "paymentFlow": "upfront",
  "assetTransferMethod": "tollguard-stacks-strict-v1",
  "tollguard": {
    "version": 1,
    "mode": "strict",
    "sponsorship": {
      "mode": "byos",
      "sponsorPrincipal": "<principal-testnet>"
    }
  }
}
```

- Vincular `sponsorship.mode` y el principal obligatorio del sponsor a Q. Compararlo con la transacción final. El receptor de sBTC y el sponsor de STX son roles independientes.
- Emitir una única opción ejecutable por intención en M1. Permitir elección antes de cotizar. Si se necesita otro sponsor después de la firma, detener y conciliar antes de solicitar otra autorización. Rechazar indicadores contradictorios.
- No usar `extra.feePayer` como sustituto del perfil. Un cliente heredado puede interpretar la simple presencia de ese campo como instrucción de patrocinio. Solo el cliente con perfil y prueba de posesión obtiene una oferta firmable. El servidor comprueba cada operación.
- El perfil futuro `self-paid` necesita una transacción ordinaria, tope STX explícito y aceptación de la wallet. No habilitarlo por omisión de campos, ausencia de sponsor o fallo de un conector.

### Ruta de integración por cliente

Revisión estática de los cuatro paquetes npm indicados. Se comprobó SHA-512 contra `dist.integrity` del registro y se inspeccionaron módulos distribuidos sin ejecutar su código. La coincidencia verifica la descarga respecto de los metadatos. No acredita procedencia independiente ni compatibilidad de extremo a extremo.

| Cliente | Observación | Estrategia | Estado |
|---|---|---|---|
| SDK Tollguard con wallet Stacks | Requiere firmar una transacción patrocinada con la llamada y postcondiciones correctas. | Cliente propio con GET, estado y reanudación. | Objetivo M1 |
| [@x402/core](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/typescript/packages/core/src/client/x402Client.ts) 2.34.0 | La selección en `dist/esm/client/index.mjs` admite varios flujos conocidos o campo ausente. Registrar además una política que exija upfront y el método esperado. | Adaptador opcional para crear el payload de Stacks. Aislar la instancia si ya existe otro mecanismo exact para esa red. Conservar las restricciones de gasto del integrador. | Candidato prioritario |
| [@x402/fetch](https://github.com/x402-foundation/x402/blob/60254227619f7a4e9d4462db1d40e31f23f813fa/typescript/packages/http/fetch/src/index.ts#L95-L176) 2.34.0 | Interpreta el primer 402 antes de ejecutar el hook. Si el reintento del hook obtiene otro 402, puede construir el pago con la oferta original. Un hook de recuperación puede pedir otro payload. | Enrutar antes del wrapper. Para Tollguard, usar transporte HTTP sin pagos automáticos y controlar el ciclo completo. Las demás rutas conservan su fetch actual. | Requiere integración |
| [@x402/axios](https://docs.x402.org/getting-started/quickstart-for-buyers) 2.34.0 | En `dist/esm/index.mjs` el interceptor puede pedir un payload nuevo durante la recuperación. | Una instancia sin interceptor de pago en las rutas Tollguard. Evaluar conector específico después de fetch. | Pendiente de ensayo |
| [x402-stacks](https://github.com/tony1908/x402Stacks/blob/7d3cb2973ecc1318ad5af0bd64c1e8f946d3280a/src/interceptor-v2.ts#L139-L246) 2.1.0 | El interceptor selecciona por red, comprueba si `extra.feePayer` es texto, genera su propio memo y construye `transfer`. | Evaluar reutilizar el firmante. Standard exige Q en el memo y Strict exige llamar a Settlement. Evitar su interceptor automático para ambas rutas. | Sin compatibilidad directa demostrada |
| Clientes EVM, Solana o x402 v1 sin firmante Stacks | No pueden autorizar el origen Stacks requerido por este perfil. | Mantener su cliente para sus redes. Ofrecer integración explícita con una wallet compatible. | Fuera de alcance directo |

La revisión de [core](https://www.npmjs.com/package/@x402/core/v/2.34.0), [fetch](https://www.npmjs.com/package/@x402/fetch/v/2.34.0), [axios](https://www.npmjs.com/package/@x402/axios/v/2.34.0) y [x402-stacks](https://www.npmjs.com/package/x402-stacks/v/2.1.0) identifica dos tareas. El mecanismo construye la transacción. El transporte añade las pruebas HTTP, controla reintentos y maneja 202. Registrar solo el mecanismo deja incompleta la continuidad de compra.

### Convivencia sin reemplazar el cliente existente

```mermaid
flowchart TD
    A[Petición de la aplicación] --> B{Origen y ruta configurados}
    B -->|Tollguard| C[SDK con transporte sin pagos automáticos]
    B -->|Otras rutas conocidas| D[Cliente x402 existente]
    C --> E[Oferta ligada a la compra]
    E --> F{Perfil y wallet compatibles}
    F -->|Sí| G[Firma de origen y envío]
    F -->|No| H[Detener antes de gastar]
    G --> I[Estado o entrega]
```

Validar origen exacto, método y ruta normalizada. Ante destino ambiguo, rechazar antes de delegar. No apilar dos interceptores de pago sobre una misma operación. Un fallo de Tollguard no pasa la petición al otro cliente. Si se detecta un perfil nuevo en una ruta desconocida, requerir configuración explícita antes de volver a intentar. Ninguna política de la aplicación puede relajarse al cambiar de transporte.

**Distribución propuesta.** Mantener el cliente normal en `@tollguard-stacks/sdk` y evaluar un punto de entrada opcional `@tollguard-stacks/sdk/x402` con dependencia peer opcional de core. Instalar únicamente lo necesario para cada entorno. No obligar a los consumidores de Express o Hono a instalar wallets o adaptadores de otras redes.

## 4. Ciclo de vida de la clave por compra

1. **Crear y persistir.** Reservar atómicamente la referencia local, purchaseId y clave antes del primer GET vinculado. Mantener el estado separado por aplicación, agente, entorno y origen. Un intento concurrente del mismo trabajo reutiliza el registro y solo uno puede solicitar firma económica.
2. **Asegurar continuidad.** Guardar la oferta, la versión, el identificador de pago y la etapa antes de firmar. El SDK debe poder retomar un trabajo en otro proceso autorizado. En Node usar SQLite cifrado con un archivo y una clave de protección por agente y entorno. Para navegador, evaluar claves no exportables y persistencia por origen. Un almacén solo en memoria sirve para simulación con advertencia explícita. Ante falta de persistencia real, detenerse antes de gastar.
3. **Separar permisos.** La aplicación recibe una referencia opaca. El SDK usa la clave solo para pruebas de la compra en el origen permitido. No colocarla en parámetros de URL, eventos, telemetría, sesión comercial, dashboard ni copias de depuración. La wallet nunca entrega al SDK su frase de recuperación.
4. **Reanudar.** Tras reiniciar, leer el registro y consultar el estado antes de solicitar otra firma. Conservar el vínculo original durante una transición Settlement V1 → V2. La falta de respuesta no equivale a un fallo definitivo. Si se perdió la clave, abrir conciliación. Bloquear cobros automáticos para esa referencia.
5. **Cerrar.** Tras resultado terminal y plazo de recuperación acordado, eliminar la clave y conservar una marca de operación cerrada sin secreto. No confundir la expiración de la oferta con el cierre de una entrega pendiente. Definir retención y eliminación antes de producción.

### Actualizaciones del cliente y del sponsor

Persistir versión del perfil, red, destino firmado, K, Q, modalidad, referencia local de clave y fase. Si una actualización no puede leer el registro, conservarlo y devolver `review`. Un cambio de configuración de V1 a V2, del socio comercial o del sponsor predeterminado solo se aplica a ofertas nuevas.

## 5. Criterios de compatibilidad

### Matriz funcional de M1

| Liquidación | Managed | BYOS | Self-Paid |
|---|---|---|---|
| Standard | Transferencia directa, memo Q, sponsor administrado | Transferencia directa, memo Q, firmante propio | Rechazar antes de firmar |
| Strict | Settlement y guard con sponsor administrado | Settlement y guard con firmante propio | Rechazar antes de firmar |

Ejecutar las cuatro combinaciones positivas sobre Express y Hono, tanto con respuesta rápida como con continuación tras 202. Son 16 variantes de integración local. Comprobar adicionalmente que Self-Paid en ambos modos no solicita firmas. Como evidencia pública proponer una transacción controlada por modalidad habilitada, sin exigir un pago en testnet por cada variante local.

### Casos de conformidad

Ejecutar sobre artefactos npm publicados en un proyecto limpio, con versiones fijadas y un servidor de pruebas que registre solicitudes, firmas económicas, transmisiones, eventos y entregas. Primero usar simulación. Para acreditar pago real, repetir con sBTC en testnet y guardar la referencia pública saneada.

| ID | Escenario | Resultado medible |
|---|---|---|
| X01 | Cliente configurado, respuesta rápida, ambos modos y ambos frameworks | Dos GET al recurso, una autorización de origen, una transferencia y una ejecución. Sin cuenta de comprador. |
| X02 | GET genérico de descubrimiento con cliente sin perfil | Ninguna firma económica, transferencia o reserva de sponsor. Registrar el error real del cliente si no entiende el 402. |
| X03 | Método desconocido, falta de upfront, cambio de red o sustitución de Strict por Standard | Cero firmas. Sin retorno automático a otro mecanismo. |
| X04 | 202, cierre del proceso y reanudación después de activar otra versión | Misma compra y destino, pruebas HTTP nuevas, una sola firma económica y una sola entrega. |
| X05 | Repetición del 402 tras firmar, 409 o timeout del nodo | Sin segundo payload económico ni solicitud por el cliente alternativo. Recuperar estado. |
| X06 | Aplicación con rutas x402 previas y rutas Tollguard | El cliente existente mantiene su conducta en sus rutas. Ninguna clave ni prueba cruza de origen. |
| X07 | Interceptor Stacks previo con memo distinto o llamada directa en Strict | Rechazar antes del patrocinio. Comprobar con fixtures locales y sin transmitir fondos. |
| X08 | Dos procesos recuperan el mismo trabajo, pérdida de clave o fallo del almacén | Sin doble autorización. Estado incierto exige revisión. Sin persistencia inicial no hay gasto. |
| X09 | Combinación de SDK, wallet y cliente candidato de terceros | Documentar versiones, perfil, red, modo, tamaños HTTP y límites detectados. Informar por separado qué funciona con adaptador y qué funciona sin cambios. |
| X10 | Comparar Managed y BYOS con el mismo cliente | Misma interfaz, sin credenciales comerciales del consumidor. El sponsor correcto paga STX. |
| X11 | Política ausente, desconocida, contradictoria o Self-Paid en M1 | Sin firma de origen, llamada al firmante ni gasto STX del comprador. |
| X12 | Firmante BYOS pierde la respuesta tras firmar | Recuperar el mismo intento, una reserva de nonce, una firma del sponsor y una operación económica. |
| X13 | Plataforma usa referencia de firmante de otra organización, red o comercio | Bloqueo sin exponer saldos ni datos de conexión. |
| X14 | Cambio de BYOS a Managed y de versión de Settlement durante el seguimiento | Conservar modalidad, K, Q y destino originales. Nueva política solo en compras nuevas. |
| X15 | Wallet que solo firma y transmite o cambia la llamada solicitada | Detener si se declara incompatible. Verificar bytes devueltos antes del patrocinio. |
| X16 | SDK actualizado con registro de compra de la versión anterior | Reanudar con la misma clave o pasar a revisión. Nunca descartar el registro para crear otra compra. |

Publicar por combinación probada la versión, el modo, el adaptador necesario, el enlace a CI y sus limitaciones. La revisión estática actual no demuestra compatibilidad ejecutable. La prioridad M1 es el cliente de referencia y una integración TypeScript con core y fetch. La expansión a otros clientes queda condicionada a los resultados.

## 6. Implementación de referencia

Adoptar los cuatro resultados de la sección 2 y el perfil Node con Stacks.js y fetch de [06](06-implementation.md). El firmante BYOS recupera el resultado por intento. M01 comprueba los vectores y tamaños, M03 implementa continuidad y M06 mide interoperabilidad. Publicar compatibilidad solo para versiones y rutas demostradas.
