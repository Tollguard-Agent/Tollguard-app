# 03 · Sistema abierto y operación administrada

[Índice](README.md) · Revisión 0.4 · Facilitador abierto aprobado · Operación propuesta

[06 · Plan de implementación](06-implementation.md) fija las decisiones técnicas y los valores iniciales de testnet para M1.

**Decisión aprobada.** El facilitador completo será open source, incluidos el motor de patrocinio STX y el observador blockchain. La distribución deberá permitir emitir ofertas, validar y transmitir pagos, controlar comisiones, observar la cadena, conciliar incidentes y recuperar entregas con infraestructura y claves propias. Tollguard podrá cobrar por operar el servicio, financiar el patrocinio y prestar soporte. Un comercio debe poder cambiar de operador conservando los comprobantes y los derechos de entrega de sus compradores.

**Alcance.** Están aprobados Consumer sin API key, Merchant, Platform, clave temporal por compra y [Modelo A](02-contracts.md). La licencia, el perímetro del dashboard y de los módulos comerciales, las tecnologías de ejecución, los presupuestos y los objetivos de servicio siguen en revisión. La base actual es un prototipo local.

[Componentes abiertos](#1-frontera-de-publicación) · [Servicio administrado](#2-servicio-administrado) · [Datos y concurrencia](#3-persistencia-y-concurrencia) · [Operación](#4-escala-y-operación) · [Salida](#5-independencia-y-salida-del-servicio) · [Validación](#6-criterios-de-aceptación)

## 1. Frontera de publicación

**Contenido mínimo aprobado para el facilitador.** Publicar el código del servicio, los trabajadores, el control de políticas y límites, el coordinador de nonces, la interfaz de firma y una implementación de referencia utilizable con claves propias. Incluir lectura y verificación de eventos, detección de reorganizaciones, conciliación, migraciones de datos, pruebas y una guía de operación independiente. Una interfaz que solo funciona con un firmante o un indexador privado de Tollguard incumpliría esta decisión.

La operación administrada conserva la responsabilidad sobre sus claves y fondos, configuración de producción, datos de clientes, controles de acceso internos y personal de guardia. Los controles de seguridad que permiten operar el protocolo de forma segura deben estar disponibles para ambas modalidades. Ver [modelo de amenazas](04-security.md).

**Prueba para decidir qué abrir.** Si quitar una pieza impide que un comercio cobre sBTC en Standard o Strict, verifique el resultado, sobreviva a un reinicio o resuelva un pago pendiente, la distribución abierta necesita esa capacidad. La operación comercial puede ofrecer otra implementación detrás de la misma interfaz.

| Componente | Distribución abierta · alcance mínimo y propuestas | Qué ofrece Tollguard administrado |
|---|---|---|
| Protocolo, esquemas y ejemplos | Especificación, errores, vectores de conformidad, formatos de evidencia y exportación | Entornos de prueba compartidos y soporte de integración |
| Clarity | Settlement, Replay Guard, administración de permisos, pruebas de actualización y manifiestos de despliegue | Despliegues revisados, vigilancia de cambios y coordinación de retiros |
| Cliente y adaptadores | SDK, clave temporal, conector x402 opcional, Express y Hono | Soporte de compatibilidad y diagnósticos por comercio |
| Facilitador · aprobado | API ejecutable, políticas, cotizaciones, verificación, liquidación, reserva de entrega y estado | Endpoint operado, capacidad, aislamiento y guardias de incidentes |
| Emisor y sponsor · aprobado | Interfaces de firma, validación de operaciones, reservas, límites y conexión de referencia a claves propias | Infraestructura de firma, financiación STX, gestión de saldos y reposición operada |
| Observador y almacenamiento · aprobado | Lectores de cadena, conciliación, trabajos, migraciones SQL, respaldo, restauración y exportación | Redundancia de proveedores, operación de bases y recuperación asistida |
| Administración | Gestión básica de comercios, revocación, delegaciones, cuotas y auditoría exportable mediante API o CLI | Alta comercial, equipos, facturación, soporte y administración central de muchos clientes |
| Dashboard | Vista funcional de pagos y estado, explorador, red, confirmaciones y exportación básica | Analítica agregada autorizada, alertas, reportes programados y vistas de cartera |
| Operación | Instalación reproducible, Compose, configuración nginx, métricas mínimas, pruebas y manuales | Infraestructura de producción, automatización de flota, guardias y compromisos de servicio |

**Separación de repositorios propuesta.** Mantener en el monorepo público todo el recorrido anterior, incluidas las herramientas operativas básicas. Si se aprueba desarrollo privado, aislar portal comercial, facturación, operación de flota y conectores internos en un repositorio privado que consuma versiones públicas. La dependencia va del servicio al núcleo. Prohibir dependencias obligatorias del núcleo en servicios de licencia, registros privados, telemetría, claves o dominios de Tollguard. Ningún repositorio debe contener secretos, volcados de clientes o llaves de producción.

**Licencia pendiente.** La raíz carece de `LICENSE` y los paquetes están marcados `private: true` en la revisión inicial. La visibilidad de GitHub, la licencia y la publicación en npm son decisiones distintas. [GitHub explica las consecuencias de publicar sin licencia](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository). Proponer [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) para código y contratos si el equipo acepta redistribución comercial por terceros bajo sus condiciones. La ventaja comercial dependerá de operar mejor el servicio. Verificar titularidad, condiciones del hito, marcas, avisos y licencia de documentación antes de adoptar el texto. Mantener la raíz y apps internas fuera de npm. Publicar solo paquetes listos para consumo con sus dependencias resolubles.

### Dos formas de operar el mismo producto

| Capacidad | Instalación propia | Servicio administrado |
|---|---|---|
| Integración | SDK y adaptadores abiertos, facilitador local o propio | Mismos paquetes y protocolo, endpoint y credenciales de servicio |
| Cotización | Política e identidad controladas por el comercio | El comercio configura receptor, precio, modo y umbral. Tollguard opera la emisión delegada. |
| Firma | El pagador conserva la clave. El operador administra emisor y sponsor propios. | El pagador conserva la clave. Tollguard custodia únicamente las claves de servicio que administra. |
| Liquidación | Contratos propios revisados y proveedor Stacks elegible | Despliegue verificado y monitorizado por el operador |
| Datos | PostgreSQL, respaldos y acceso del operador | Separación por comercio, auditoría, exportación y recuperación a cargo de Tollguard |
| Experiencia | Consulta y herramientas mínimas de diagnóstico abiertas | Dashboard, alertas, soporte, límites de patrocinio y conciliación operada |

**Oferta comercial propuesta.** Cobrar por operación administrada, niveles de servicio y patrocinio según presupuesto. Dejar precio y facturación pendientes de producto. En M1 el beneficiario recibe el monto sBTC íntegro. Cualquier futura comisión requerirá términos, postcondiciones, aceptación explícita y nueva evidencia.

## 2. Servicio administrado

### Tres funciones con permisos distintos

| Función | Responsabilidad | Si queda indisponible |
|---|---|---|
| Gestión | Organizaciones, roles, aplicaciones, destinos de cobro, políticas, credenciales y delegaciones | Suspender cambios. Seguir resolviendo operaciones admitidas con términos persistidos. Bloquear autorizaciones nuevas si no se puede comprobar vigencia o revocación. |
| Pagos | Oferta, admisión, patrocinio, observación y entrega por intención | Fallar cerrado ante evidencia incompleta. Conservar los intentos para conciliación y exponer estado con su antigüedad cuando sea seguro. |
| Operación comercial | Medición de uso, planes, facturación, soporte y reportes | Diferir el procesamiento comercial. Preservar los topes de gasto locales y los derechos adquiridos. Una factura atrasada no invalida un pago ya firmado. |

Separar estas funciones mediante módulos y permisos. Para M1 compartir código entre la API y los procesos de trabajo. Evitar introducir una llamada al portal comercial en cada pago.

### Alta de un comercio y primera venta

1. Un administrador de la organización crea un comercio y una aplicación de testnet. El entorno tiene su propia red, credenciales, despliegues y presupuesto. El comprador no participa en el alta.
2. El comercio declara el origen de su API, demuestra control de la dirección receptora por un procedimiento verificable y configura recurso, activo, precio, modo y confirmaciones. Publicar una versión de política inmutable. Auditar y someter a aprobación reforzada los cambios de receptor.
3. El backend recibe una credencial limitada a la aplicación y entorno. Instala el adaptador y valida con un pago del equipo que el origen, el evento y el abono coinciden. La clave comercial nunca se envía al SDK comprador.
4. Si interviene una plataforma, el comercio concede permisos explícitos y un límite. El operador conserva la relación y el actor de cada evento. El titular puede revocar la delegación sin perder la consulta directa.
5. Con la ruta habilitada, Consumer realiza el [flujo de compra](01-protocol.md). El SDK conserva la clave temporal. El backend del comercio controla el contenido. El facilitador administra la decisión durable de pago y reserva.
6. Al suspender un servicio, detener nuevas ofertas y conservar consulta, exportación y conciliación de pagos existentes. Una pausa por riesgo de firma puede bloquear operaciones en curso según el [procedimiento de emergencia](02-contracts.md).

### Autoridad, organizaciones y credenciales

Una organización administra uno o más comercios. Cada comercio tiene aplicaciones con entornos aislados y políticas de recurso versionadas. Platform puede recibir acceso a comercios de otras organizaciones mediante delegaciones concretas. Un mismo proveedor puede vender sus propios recursos y representar a terceros. Resolver el rol en cada solicitud.

| Identidad | Acciones habituales | Restricción |
|---|---|---|
| Consumer | Pagar, consultar y reanudar su compra | Sin alta de Tollguard. La referencia pública del pago nunca concede acceso. |
| Propietario del comercio | Administrar equipo, cobro, permisos y salida | Reautenticación y aprobación reforzada para acciones sensibles |
| Operador de aplicación | Consultar incidencias y operar recursos autorizados | Sin cambio de beneficiario ni acceso a claves de firma |
| Backend Merchant | Solicitar ofertas, admitir pruebas, consultar y reclamar entrega de su aplicación | Sin facultad de cambiar roles o firmar movimientos |
| Backend Platform | Ejecutar solo operaciones delegadas por el comercio elegido | Intersección de permisos de credencial, delegación vigente, entorno, política y presupuesto |
| Soporte Tollguard | Diagnóstico acotado y auditado con referencia de incidente | Acceso temporal de solo lectura por defecto, sin acceso al contenido ni al material de firma |

Para personas proponer sesiones administrativas con autenticación multifactor. Para servidores proponer una clave independiente por aplicación y entorno, con identificador público, secreto aleatorio mostrado una vez, verificador no reversible, permisos, vencimiento, último uso y revocación. Rotar con un solapamiento limitado y auditar el retiro. La revocación de emergencia debe prevalecer sobre cachés. Evitar credenciales maestras compartidas. Ninguna credencial comercial autoriza por sí sola el gasto de una wallet.

### Límites de confianza

```mermaid
flowchart TD
  A[Agente y billetera] -->|HTTPS| R[API del comercio]
  R -->|Adaptador Express o Hono| F[API del facilitador]
  F --> E[Motor de pagos]
  E --> D[(PostgreSQL)]
  E --> Q[Emisor de ofertas]
  D --> W[Procesador de trabajos]
  W --> S[Firmante del sponsor]
  W --> N[Nodo Stacks]
  O[Observador] --> N
  O -->|Estado canónico| D
  H[Dashboard] -->|Sesión administrativa| M[Administración]
  M -->|Políticas y permisos| D
  D -->|Eventos de uso deduplicados| C[Facturación opcional]
  P[Platform] -->|Delegación vigente| F
```

El comercio retiene el contenido y verifica la continuidad de la compra sin alta de Consumer. Solo exige autenticación propia adicional cuando el recurso la requiere. El facilitador recibe las referencias opacas, el pagador Stacks y los términos necesarios. Autenticar cada llamada servidor a servidor y vincularla al comercio. Nunca confiar en un header aportado por el navegador para identificar al comercio. En modo administrado, el operador forma parte de la confianza para emitir ofertas y conceder entregas. El comercio puede operar su propia verificación cuando quiera reducir esa dependencia.

### Delegación de Platform

El servidor de Merchant puede operar directamente o delegar en una Platform. En el servicio administrado, mantener credenciales de integración en el backend, separadas por entorno. Resolver el permiso efectivo por plataforma, comercio, aplicación y acción en cada solicitud. Separar emisión, lectura operativa y patrocinio, con presupuestos independientes. La API key de gestión no es un comprobante de compra. Para administración delegada exigir una relación explícita con vigencia y revocación.

Validar el receptor contra la configuración del comercio antes de firmar. Un cambio de plataforma o una rotación de claves no cambia la identidad del dominio. Al revocar, cortar permisos de servidor y preservar evidencia y consulta directa del comercio. Mantener una ruta de conciliación para entregas pendientes. Registrar accesos con referencias opacas. La plataforma no debe recibir automáticamente las claves de cada agente. Si opera el SDK por cuenta de sus usuarios, documentar quién controla la clave temporal y aislarla por compra.

### Componentes que conviene separar

| Unidad lógica | Responsabilidades | Exclusión |
|---|---|---|
| Protocolo y SDK | Representación de ofertas, validación, políticas de gasto, billetera inyectable, estado y reanudación | Sin claves de servicio, acceso SQL ni dependencia de AWS |
| Adaptadores | Reconstruir recurso, autenticar, delegar verificación y aplicar headers al resultado final | Sin reglas de liquidación duplicadas |
| Motor de pagos | Estados, límites de gasto, política de confirmación y autorización de entrega | Sin acoplamiento al framework HTTP |
| Adaptador Stacks | Construcción y lectura de transacciones, ABI, manifiestos, activo y eventos | Sin decisiones de precio o entrega |
| Emisor y sponsor | Autorizaciones separadas y auditadas, límites por comercio y red | Sin firma genérica de mensajes arbitrarios |
| Observador y conciliador | Seguir inclusión, canonicidad, profundidad y resultados inciertos desde un cursor recuperable | Sin permiso para firmar |
| Dashboard | Mostrar datos del API con procedencia, antigüedad, red y link al explorador | Separación visible de simulación y testnet. Sin claves del sponsor. |

**Unidad de despliegue inicial.** Un monolito modular con API replicable, un proceso de trabajo reiniciable y firmantes aislados. Empezar con cola transaccional en PostgreSQL. Extraer servicios o adoptar otra cola cuando el retraso, la carga o los límites de seguridad lo justifiquen. Medir primero. Los límites lógicos no obligan a crear un paquete npm por módulo.

### Interfaces por frontera

| Interfaz lógica | Consumidor | Contrato operativo |
|---|---|---|
| Recurso protegido y estado de compra | Consumer → API del comercio | Headers y prueba fresca del [documento 01](01-protocol.md). GET de estado sin efectos de entrega. |
| Emitir o recuperar oferta | Adaptador → facilitador | Resolver política confiable y recuperar por purchaseId. Mantener el mismo K y Q al reintentar. |
| Admitir y liquidar | Adaptador → facilitador | Entregar una decisión y referencia de intento durable. La espera HTTP no controla la vida del trabajo. |
| Reservar y registrar entrega | Adaptador → facilitador | El ganador obtiene la reserva. Registrar el resultado con referencia de reserva. Una respuesta interna perdida no concede una segunda ejecución. |
| Gestión y auditoría | Dashboard, CLI y servicios autorizados → administración | Operaciones por ámbito con versión de política y registro de cambios. El navegador nunca accede directamente a la base de pagos. |
| Firma y observación | Trabajos internos → firmantes o nodo | Autorizar operaciones económicas tipadas por intento y consultar evidencia con lectores independientes. Sin endpoint público de firma arbitraria. |

## 3. Persistencia y concurrencia

| Registro | Identidad o restricción | Propósito |
|---|---|---|
| Comercios, aplicaciones y recursos | Identidad de comercio y versión de política | Aislamiento de credenciales, origen, receptor y precio |
| Referencias de compra | Dominio, comercio y purchaseId únicos en conjunto | Recuperar la misma oferta ante un 402 perdido, incluso durante una actualización. Rechazar otro recurso con esa referencia. |
| Intenciones | pay-id único generado por emisor y términos inmutables | Guardar Q, pagador, vínculo de entrega, permisos adicionales si aplican, modo, vigencia, umbral y versión |
| Delegaciones | Plataforma, comercio, entorno, aplicación y permiso | Autorizar por acción y revocar sin borrar las compras previas |
| Pruebas HTTP | Clave temporal y nonce únicos durante la ventana de validez | Detectar repetición entre réplicas. Conservar la clave pública de verificación por el plazo de resolución. |
| Intentos | A lo sumo un intento activo por intención | Conservar resultado de firma, transmisión y fallos sin sobrescribir historial |
| Transferencias | Unicidad global de red y txId final para el perfil de una transferencia | Impedir atribuir una transacción a otra intención o comercio |
| Entregas | Una reserva por intención | Resolver competencia entre 200 síncrono y reanudación |
| Reservas del sponsor | Red, dirección y nonce únicos | Evitar competencia de dos trabajadores y contabilizar comisión reservada |
| Eventos y trabajos | ID deduplicable, bloque, cursor y estado canónico | Reconstruir cambios y repetir trabajos con seguridad |

Combinar [restricciones de unicidad](https://www.postgresql.org/docs/current/ddl-constraints.html) con cambios condicionales de estado. Aplicar aislamiento por comercio a lecturas, escrituras, trabajos, exportaciones y métricas. La exclusión de txId se mantiene global por red, incluso si dos comercios no pueden leerse entre sí.

### Aislamiento y consistencia

Usar un esquema PostgreSQL compartido por entorno para M1. Usar claves foráneas compuestas que incluyan el ámbito del comercio, filtros de aplicación y [políticas por fila](https://www.postgresql.org/docs/current/ddl-rowsecurity.html). Fijar el contexto de autorización dentro de la transacción después de autenticar al actor. No arrastrarlo a otra petición en el pool. Evitar que el rol de ejecución sea propietario, superusuario o tenga `BYPASSRLS`. Evaluar `FORCE ROW LEVEL SECURITY` donde corresponda. Probar también accesos desde trabajos y exportaciones.

El índice de transferencias por red y txId debe conservar la exclusión global. Resolver conflictos sin exponer qué otro comercio registró una transferencia. Separar las referencias económicas internas de las vistas de soporte. Prohibir IDs globales como única condición de acceso.

Guardar la operación y su trabajo pendiente en la misma transacción. Los trabajadores pueden reclamar lotes con [bloqueo de filas y SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html) para la cola. No usar lecturas que omitan filas bloqueadas para decidir si un pago existe o está disponible. Registrar dueño, vencimiento y versión de cada ejecución. Un trabajo vencido puede recuperarse, una transferencia o una entrega incierta deben conciliarse antes de repetir. Los procesos atrasados no pueden escribir con una versión obsoleta.

### Tres puntos de control

1. **Admisión.** Validar oferta y origen. En una transacción corta reclamar la intención, reservar el presupuesto local y el nonce solo cuando el operador sea su coordinador, y registrar un trabajo durable. El perdedor consulta el estado. Evitar mantener bloqueos SQL durante llamadas de red.
2. **Transmisión.** El trabajador usa una clave de operación estable para solicitar firma. Guardar txId final y material de retransmisión protegido antes del envío. Tras un timeout consultar por txId y nonce. Retransmitir únicamente los mismos bytes si la política lo permite. No generar otra operación económica ante un resultado ambiguo.
3. **Entrega.** Tras verificar evidencia canónica, insertar la reserva de entrega y registrar la decisión en una sola transacción. Solo el ganador ejecuta el manejador. Registrar su resultado. Una caída tras reservar pasa a revisión. Evitar liberar la reserva por un simple temporizador.

El diseño garantiza como máximo una autorización por intención dentro de una autoridad de entrega compartida. La red HTTP no ofrece garantía de recepción exactamente una vez. Operaciones futuras con efectos externos requerirán idempotencia también en el sistema del comercio.

### Patrocinio y control de gasto

**Decisión aprobada.** Soportar tres fuentes de comisión en la arquitectura. Implementar `managed` y `byos` en M1. Reservar `self-paid` para una fase posterior. La ubicación del facilitador, el tipo de integración, el modo de liquidación y la fuente de la comisión son elecciones distintas. Una instalación propia puede operar sin Tollguard mediante `byos`.

| Responsabilidad | Managed · M1 | Bring Your Own Sponsor · M1 | Self-Paid · futuro |
|---|---|---|---|
| Saldo y reposición STX | Tollguard | Propietario del sponsor | Pagador |
| Custodia del firmante de comisión | Operador administrado | Infraestructura del titular | Wallet de origen |
| Reserva de nonce de sponsor | Coordinador del operador | Único coordinador del titular | No aplica |
| Cuota y aprobación | Política del servicio y comercio | Política del comercio y límites independientes del titular | Consentimiento y tope de la wallet |
| Seguimiento de inclusión y entrega | Observador del operador | Igual, con conciliación del firmante propio | Requiere definir el flujo de transmisión |

**Contrato de operación BYOS propuesto.** Proveer un conector de referencia abierto, local o remoto autenticado. Dar de alta una identidad de sponsor comprobada por entorno, con comercios permitidos y límites. El backend conserva una referencia de conexión. La clave de la wallet queda bajo control de su titular. Una aplicación no puede pasar una URL arbitraria ni elegir otra wallet en una solicitud de compra.

La admisión local confirma el intento, la cuota comercial y un trabajo durable en PostgreSQL. Si el firmante es externo, reservar y firmar por `attemptId` estable en su dominio, con consulta de resultado idempotente. El firmante del titular es la autoridad única para saldo operativo y nonce STX. No asumir una transacción SQL común entre organizaciones. Una denegación terminal libera solo reservas sin gasto comprobado. Tras un timeout conservarlas, consultar el mismo intento y conciliar antes de cualquier otra firma. En M1 solo el facilitador transmite los bytes finales. El firmante remoto no debe retransmitir de forma independiente.

Mantener separados los tres flujos de valor.

| Flujo | Origen → destino | Unidad y control |
|---|---|---|
| Compra | Wallet del pagador → receptor del comercio | Sats de sBTC. Monto íntegro y evento canónico verificado. |
| Comisión de red | Sponsor → red Stacks | MicroSTX. Presupuesto reservado por intento y conciliación de coste real. |
| Servicio administrado | Organización contratante → Tollguard | Facturación separada según plan acordado. Ninguna deducción automática del pago sBTC en M1. |

**Política de sponsor.** Configurar máximos por transacción, comercio, delegación, ventana y wallet. Calcular disponibilidad como límite menos gasto confirmado y reservas abiertas para cada ámbito. Admitir solo si todos los ámbitos y el saldo disponible de la wallet cubren el máximo reservado. Usar enteros, ventanas UTC definidas y un orden de bloqueo consistente. Contabilizar una reserva en cada ámbito sin sumar dos veces el desembolso real. Diferenciar cuota agotada, saldo insuficiente y fallo de lectura.

**Ejemplo ilustrativo.** Un comercio tiene un límite de 100 000 microSTX, 60 000 gastados y 25 000 reservados. Quedan 15 000. Dos solicitudes simultáneas de 10 000 no caben juntas. Solo una obtiene la reserva. Si el coste real es 7 000, al resolverla quedan 8 000 disponibles. La segunda compra requiere una nueva comprobación. Un timeout mantiene la reserva hasta aclarar si se difundió.

- Empezar con una wallet de testnet por autoridad de patrocinio y red, financiada con un tope de exposición. Mantener una cola por dirección y un único coordinador de nonce. Para M1 priorizar una transmisión pendiente por sponsor hasta demostrar concurrencia segura. Medir el bloqueo que introduce antes de ampliar la capacidad.
- Separar emisión de cotizaciones, firma de sponsor y administración de contratos. El firmante revisa operación, red, destino, monto, gasto, nonce y autorización de origen. Persistir por intento el resultado recuperable de la firma. Ninguna firma se solicita desde una ruta pública genérica.
- Fijar el sponsor en Q al emitir. La oferta fija la identidad del sponsor. El presupuesto se reserva al admitir. El control real se hace al admitir y antes de firmar. No trasladar automáticamente una oferta a otra wallet ante falta de fondos. Conservar las rutas de V1 hasta su retiro programado.
- En fallos, registrar por separado éxito del pago y comisión efectiva. Nunca liberar presupuesto por un timeout ni asumir coste cero ante una transacción abortada. Revisar divergencias de nonce y saldo antes de reanudar una cola.
- Mantener contabilidad de uso comercial independiente y deduplicada por evento, con correcciones trazables tras reorganizaciones. Para un piloto, evaluar cuota por organización más operaciones confirmadas y patrocinio sujeto a límite. No contar reintentos HTTP como ventas. Definir previamente quién absorbe comisiones de operaciones fallidas.

## 4. Escala y operación

- Escalar API por réplicas sin memoria local autoritativa. Particionar trabajos por red y sponsor, serializar reservas de nonce por dirección y limitar cola y gasto por comercio. Medir esperas antes de agregar patrocinadores.
- Guardar hash y altura del cursor. Al detectar una divergencia retroceder al ancestro común, invalidar proyecciones afectadas y reconstruir. Bloquear nuevas entregas con evidencia incierta.
- Medir latencia de emisión, tiempo de inclusión y entrega por separado. Vigilar antigüedad del cursor, profundidad de cola, discrepancias, saldo reservado, fallos de firma y entregas inciertas. Usar identificadores de correlación opacos sin secretos.
- El dashboard y la documentación pueden usar Amplify en el proyecto `tollguard-dev` y región elegida `us-east-2`. GitHub conserva fuentes, CI y releases. Cloudflare aplica exclusión de caché en pagos. Usar Compose en el piloto y evaluar alojamiento productivo por separado. [Plan de infraestructura](../../infra/README.md).

### Despliegue propuesto

| Elemento | Instalación propia de referencia | Candidato administrado |
|---|---|---|
| Fuentes y entrega | Release reproducible, lockfile y artefactos verificables | GitHub Actions con promoción del mismo artefacto por entorno |
| Portal y documentación | Build estático y dashboard conectado al operador elegido | [AWS Amplify](https://docs.aws.amazon.com/amplify/latest/userguide/welcome.html) y dominio gestionado por Cloudflare |
| API y procesos | Contenedores con configuración externa, Compose en desarrollo | Evaluar [ECS sobre Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html) para API, trabajadores y observador reiniciable |
| Datos | PostgreSQL con migraciones y respaldo documentado | Evaluar RDS PostgreSQL y [restauración a un instante](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html) con simulacro aislado |
| Firmantes | Adaptador a infraestructura del operador, identidad exclusiva de prueba en Simnet | Servicio privado restringido. Validar compatibilidad real de firma Stacks, representación y recuperación antes de elegir proveedor. |
| Red y evidencia | nginx como proxy de ensayo, nodo Stacks configurable | Cloudflare con bypass en pagos. El acceso a servicios internos y base no depende de un endpoint público. |

Para M1 probar primero la instalación local y el recorrido público mínimo en testnet. Antes de aprovisionar verificar disponibilidad, plan, gasto base y región del proyecto. El coste mensual debe separar capacidad fija, almacenamiento y respaldo, observabilidad, consultas a nodos, transferencia de datos y comisiones STX. No dimensionar ni comprometer un SLA sin mediciones.

### Operación degradada y recuperación

| Incidente | Conducta inmediata | Condición de reapertura |
|---|---|---|
| Portal o facturación caído | Mantener consultas y compromisos válidos dentro de cuotas locales. Posponer cambios administrativos. | Reprocesar los eventos deduplicados sin volver a cobrar. |
| Nodo atrasado o cadena divergente | Exponer antigüedad de datos, detener nuevas entregas afectadas y conciliar desde el último cursor confiable. | Eventos y bloques canónicos verificados. |
| Sponsor sin saldo o firma incierta | Frenar la cola afectada. Continuar observación y entregas ya confirmadas. | Presupuesto, nonce y resultado del firmante conciliados. |
| Base no disponible o restaurada | Detener cotizaciones definitivas, patrocinios y reservas de entrega. Deshabilitar el antiguo escritor antes de promover otro. | Recuperar registros posteriores al respaldo y comprobar historial de cadena, nonces y reservas. |
| Servicio del comercio interrumpido | Conservar pagos y derechos confirmados. Reportar la indisponibilidad de contenido. | Reanudar solo compras sin ejecución previa o con recuperación explícitamente segura. |

**Límite de recuperación.** La cadena puede acreditar un pago y no demuestra quién recibió una respuesta HTTP. Después de restaurar un respaldo incompleto, tratar las entregas de la ventana perdida como inciertas hasta reconstruirlas con evidencia independiente del comercio. No marcar todas las compras confirmadas como disponibles. Mantener un registro externo de decisiones y ensayar pérdida parcial de datos antes de prometer recuperación.

Priorizar alertas por retraso del último bloque observado, antigüedad de la cola, presupuesto disponible, firma sin resolver, discrepancia entre token y guard, tasa de errores y entregas inciertas. Medir tiempos por etapa y comercio sin incluir secretos. Definir responsables de guardia, objetivo de recuperación y pérdida máxima de datos tras el primer simulacro.

## 5. Independencia y salida del servicio

Preparar una exportación por comercio con versión de esquema, manifiestos públicos, intenciones, consumos, entregas, txIds y evidencia de confirmación. Excluir claves privadas, tokens, material de firma y datos de otros comercios. Definir retención y eliminación con el comercio antes de operar datos reales.

Para cambiar de operador, detener emisión, drenar o conciliar pendientes, fijar un corte, exportar y reconciliar recuentos y referencias. Desactivar el escritor anterior antes de habilitar el nuevo. Conservar acceso de lectura al historial y rotar credenciales. Mantener el mismo espacio de nombres para operaciones antiguas. Si cambia el despliegue, impedir la aceptación de ofertas antiguas en el nuevo dominio y comprobar los consumos históricos. La identidad del dominio de pagos permanece estable al cambiar de proveedor. Si se sustituye el guard de Strict de todo el dominio, aplicar la [sucesión de escritura única](02-contracts.md). Un respaldo SQL no transfiere esos permisos ni los mapas de Clarity. Dos bases independientes activas para la misma intención romperían la garantía Standard.

### Salida de un solo comercio desde un operador compartido

Un comercio que migra no puede sellar el guard de los demás. Tampoco adquiere las claves del sponsor, emisor o administrador del operador anterior. La transición de un comercio y la sucesión de un guard completo son procedimientos distintos.

| Etapa | Condición verificable |
|---|---|
| Inventario | Identificar por comercio políticas, ofertas vigentes, intentos, pagos, entregas, versiones y delegaciones. Fijar un corte reconocido por ambos operadores. |
| Drenaje | Detener nuevas ofertas de ese comercio en el origen. Mantener el camino original para las firmas que aún pueden ejecutarse. Resolver o bloquear individualmente las operaciones inciertas. |
| Exportación | Incluir versión de formato, recuentos, integridad, referencias de compra, compromisos de clave pública, historial de consumos y reservas. Proteger el archivo y limitar su acceso. |
| Importación aislada | Verificar unicidad, evidencias y correspondencia de referencias. Preservar estados de entrega y permisos de consulta. Bloquear los pagos históricos que no puedan conciliarse. |
| Activación | Confirmar desactivación del escritor anterior para el comercio. Habilitar solo ofertas nuevas en la ruta nueva. Verificar que el primer reenvío antiguo no cause nueva entrega. |

Si se mantiene un guard común, conservar K y verificar quién está autorizado a emitir y escribir para el dominio. Si se usan contratos independientes, mantener los pagos antiguos en su despliegue original y aceptar en el destino únicamente ofertas nuevas vinculadas a su propio principal y guard. Importar los consumos históricos para exclusión local y mantener la lectura de los contratos anteriores. **No prometer exclusión global en cadena entre dos guards independientes.** Si se necesita conservar esa garantía, exigir un registro común o una sucesión verificable antes de habilitar Strict.

Para compras en curso conservar, cuando sea posible, el origen HTTPS del comercio y la validación de la prueba de entrega original. Si cambia el origen, no redirigir automáticamente credenciales ni pruebas. Mantener una ruta de resolución en origen durante la transición. Tras una primera escritura en destino no revertir a una instantánea anterior sin incorporar todos los efectos nuevos.

### Distribución y soporte

El SDK es responsable de la clave temporal por compra, el seguimiento de la entrega y la selección del transporte. Los conectores x402 son opcionales. Ver [diseño de integración](05-integration.md).

- Publicar `@tollguard-stacks/sdk`, `@tollguard-stacks/express` y `@tollguard-stacks/hono` con versiones compatibles documentadas. Los adaptadores dependen del motor común. No exigir una cuenta administrada para instalar o usar los paquetes.
- Construir tarballs desde el SHA candidato que se etiquetará y probarlos fuera del monorepo. Verificar imports, tipos, dependencias de ejecución, frameworks compatibles y ausencia de secretos o referencias locales. Repetir la instalación desde npm.
- Mantener manifiestos de contratos y decodificadores históricos aunque cambien las versiones npm. Una versión nueva del SDK debe poder consultar un pago anterior.
- Antes de liberar, acordar licencia y política de contribuciones, revisar avisos de terceros e incorporar guía de despliegue independiente, respaldo, restauración y reporte privado de incidentes. El [inventario actual](../OSS.md) describe el prototipo y se regenerará con la versión final.

## 6. Criterios de aceptación

Ensayos propuestos de arquitectura. Complementan a [M1](../M1.md) y al [modelo de amenazas](04-security.md). No son evidencias ejecutadas ni nuevos compromisos contractuales.

| Caso | Ensayo | Resultado verificable |
|---|---|---|
| S01 | Instalar desde una release sin dominios Tollguard ni servicios privados. | Pago de referencia, consulta, reanudación y rechazo de replay en Standard y Strict. |
| S02 | Repetir con el operador administrado. | Mismas garantías y formatos públicos. Registrar cambios de configuración y autoridades. |
| S03 | Alternar comercios en el mismo pool SQL y en trabajos de fondo. | Ninguna lectura, mutación, exportación ni métrica individual ajena. |
| S04 | Revocar la delegación de una plataforma durante una actualización de Settlement. | Se cierran nuevas operaciones delegadas y el comercio mantiene consulta y resolución del pago original. |
| S05 | Saturar una cuota con trabajos concurrentes y provocar un timeout del sponsor. | Sin sobregasto ni nonce duplicado. Conservar reservas inciertas y luego registrar el coste real. |
| S06 | Caída tras firmar o transmitir y posterior recuperación del trabajador. | Una operación económica por intento, mismo txId y ningún segundo cobro comercial. |
| S07 | Desconectar portal, facturación y telemetría comercial. | Los pagos elegibles conservan estado, límites y entrega. Reprocesar uso una vez recuperado. |
| S08 | Restaurar una instantánea anterior a una entrega y suprimir temporalmente el registro del comercio. | No conceder otra entrega hasta recuperar evidencia. Medir tiempos reales y ventana perdida. |
| S09 | Migrar un comercio mientras otro continúa usando el guard compartido. | Ningún sellado global, sin filtración cruzada y sin aceptar una prueba antigua en el destino. |
| S10 | Compilar y empaquetar desde el monorepo público con acceso privado bloqueado. | Paquetes, imágenes y migraciones reproducibles. Ningún import, secreto o licencia de operación obligatoria del SaaS. |

## 7. Orden de construcción y alcance

| Momento | Alcance propuesto | Qué aplazar |
|---|---|---|
| M1 | Un operador de referencia, dos comercios y una delegación de prueba, sponsor administrado y propio en testnet, API, observador, persistencia, adaptadores, diagnóstico y exportación. Priorizar un recorrido real de pago y los nueve entregables. | Facturación automática, flota de sponsors, panel empresarial y SLA. |
| Piloto administrado | Alta asistida, aislamiento probado, cuotas, rotación, monitoreo, recuperación, exportación y medición de coste por pago. | Tarifas definitivas y expansión sin métricas. |
| Producción | Revisión independiente de contratos y firma, pruebas de capacidad, procedimientos de incidentes, términos comerciales y ventanas de soporte. | Nuevas redes o modalidades sin pruebas propias. |

**Operación del piloto.** Aplicar [06](06-implementation.md) para licencia objetivo, financiación, compensación manual y alcance público. Validar derechos antes de distribuir y registrar topes antes de financiar. Precios, facturación y alojamiento productivo quedan fuera del hito.
