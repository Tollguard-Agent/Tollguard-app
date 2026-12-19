# 03 · Sistema abierto y operación administrada

[Índice](README.md) · Arquitectura lógica propuesta para M1

## Dos formas de operar el mismo producto

| Capacidad | Instalación propia | Servicio administrado |
|---|---|---|
| Integración | SDK y adaptadores abiertos, facilitador local o propio | Mismos paquetes y protocolo, endpoint y credenciales de servicio |
| Cotización | Política e identidad controladas por el comercio | El comercio configura receptor, precio, modo y umbral. Tollguard opera la emisión delegada. |
| Firma | El pagador conserva la clave. El operador administra emisor y sponsor propios. | El pagador conserva la clave. Tollguard custodia únicamente las claves de servicio que administra. |
| Liquidación | Contratos propios revisados y proveedor Stacks elegible | Despliegue verificado y monitorizado por el operador |
| Datos | PostgreSQL, respaldos y acceso del operador | Separación por comercio, auditoría, exportación y recuperación a cargo de Tollguard |
| Experiencia | Consulta y herramientas mínimas de diagnóstico abiertas | Dashboard, alertas, soporte, límites de patrocinio y conciliación operada |

**Oferta comercial propuesta.** Cobrar por operación administrada, niveles de servicio y patrocinio según presupuesto. Dejar precio y facturación pendientes de producto. En M1 el beneficiario recibe el monto sBTC íntegro. Cualquier futura comisión requerirá términos, postcondiciones, aceptación explícita y nueva evidencia.

## Límites de confianza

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
  O --> D
  H[Dashboard] -->|Lectura autorizada| F
```

El comercio retiene el contenido y autentica al cliente. El facilitador recibe solo identidad opaca, referencia de recurso y términos necesarios. Autenticar cada llamada servidor a servidor y vincularla al comercio. Nunca confiar en un header aportado por el navegador para identificar al comercio. En modo administrado, el operador forma parte de la confianza para emitir ofertas y conceder entregas. El comercio puede operar su propia verificación cuando quiera reducir esa dependencia.

## Componentes que conviene separar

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

## Persistencia y concurrencia

| Registro | Identidad o restricción | Propósito |
|---|---|---|
| Comercios, aplicaciones y recursos | Identidad de comercio y versión de política | Aislamiento de credenciales, origen, receptor y precio |
| Intenciones | pay-id único generado por emisor y términos inmutables | Guardar compromiso, modo, sujeto, vigencia, umbral y versión |
| Intentos | A lo sumo un intento activo por intención | Conservar resultado de firma, transmisión y fallos sin sobrescribir historial |
| Transferencias | Unicidad global de red y txId final para el perfil de una transferencia | Impedir atribuir una transacción a otra intención o comercio |
| Entregas | Una reserva por intención | Resolver competencia entre 200 síncrono y reanudación |
| Reservas del sponsor | Red, dirección y nonce únicos | Evitar competencia de dos trabajadores y contabilizar comisión reservada |
| Eventos y trabajos | ID deduplicable, bloque, cursor y estado canónico | Reconstruir cambios y repetir trabajos con seguridad |

Combinar [restricciones de unicidad](https://www.postgresql.org/docs/current/ddl-constraints.html) con cambios condicionales de estado. Aplicar aislamiento por comercio a lecturas, escrituras, trabajos, exportaciones y métricas. La exclusión de txId se mantiene global por red, incluso si dos comercios no pueden leerse entre sí.

### Tres puntos de control

1. **Admisión.** Validar oferta y origen. En una transacción corta reclamar la intención, reservar presupuesto y nonce cuando corresponda, y registrar un trabajo durable. El perdedor consulta el estado. Evitar mantener bloqueos SQL durante llamadas de red.
2. **Transmisión.** El trabajador usa una clave de operación estable para solicitar firma. Guardar txId final y material de retransmisión protegido antes del envío. Tras un timeout consultar por txId y nonce. Retransmitir únicamente los mismos bytes si la política lo permite. No generar otra operación económica ante un resultado ambiguo.
3. **Entrega.** Tras verificar evidencia canónica, insertar la reserva de entrega y registrar la decisión en una sola transacción. Solo el ganador ejecuta el manejador. Registrar su resultado. Una caída tras reservar pasa a revisión. Evitar liberar la reserva por un simple temporizador.

El diseño garantiza como máximo una autorización por intención dentro de una autoridad de entrega compartida. La red HTTP no ofrece garantía de recepción exactamente una vez. Operaciones futuras con efectos externos requerirán idempotencia también en el sistema del comercio.

## Escala y operación

- Escalar API por réplicas sin memoria local autoritativa. Particionar trabajos por red y sponsor, serializar reservas de nonce por dirección y limitar cola y gasto por comercio. Medir esperas antes de agregar patrocinadores.
- Guardar hash y altura del cursor. Al detectar una divergencia retroceder al ancestro común, invalidar proyecciones afectadas y reconstruir. Bloquear nuevas entregas con evidencia incierta.
- Medir latencia de emisión, tiempo de inclusión y entrega por separado. Vigilar antigüedad del cursor, profundidad de cola, discrepancias, saldo reservado, fallos de firma y entregas inciertas. Usar identificadores de correlación opacos sin secretos.
- El dashboard y la documentación pueden usar Amplify en el proyecto `tollguard-dev` y región elegida `us-east-2`. GitHub conserva fuentes, CI y releases. Cloudflare aplica exclusión de caché en pagos. Mantener pendiente la selección del alojamiento de API, procesos, PostgreSQL y firma hasta comprobar costes, disponibilidad y requisitos. [Plan de infraestructura](../../infra/README.md).

## Independencia y salida del servicio

Preparar una exportación por comercio con versión de esquema, manifiestos públicos, intenciones, consumos, entregas, txIds y evidencia de confirmación. Excluir claves privadas, tokens, material de firma y datos de otros comercios. Definir retención y eliminación con el comercio antes de operar datos reales.

Para cambiar de operador, detener emisión, drenar o conciliar pendientes, fijar un corte, exportar y reconciliar recuentos y referencias. Desactivar el escritor anterior antes de habilitar el nuevo. Conservar acceso de lectura al historial y rotar credenciales. Mantener el mismo espacio de nombres para operaciones antiguas. Si cambia el despliegue, impedir la aceptación de ofertas antiguas en el nuevo dominio y comprobar los consumos históricos. La identidad del dominio de pagos permanece estable al cambiar de proveedor. Si se sustituye el guard de Strict, aplicar la [sucesión de escritura única](02-contracts.md). Un respaldo SQL no transfiere esos permisos ni los mapas de Clarity. Dos bases independientes activas para la misma intención romperían la garantía Standard.

## Distribución y soporte

- Publicar `@tollguard/sdk`, `@tollguard/express` y `@tollguard/hono` con versiones compatibles documentadas. Los adaptadores dependen del motor común. No exigir una cuenta administrada para instalar o usar los paquetes.
- Construir tarballs desde el SHA etiquetado y probarlos fuera del monorepo. Verificar imports, tipos, dependencias de ejecución, frameworks compatibles y ausencia de secretos o referencias locales. Repetir la instalación desde npm.
- Mantener manifiestos de contratos y decodificadores históricos aunque cambien las versiones npm. Una versión nueva del SDK debe poder consultar un pago anterior.
- Antes de liberar, acordar licencia y política de contribuciones, revisar avisos de terceros e incorporar guía de despliegue independiente, respaldo, restauración y reporte privado de incidentes. El [inventario actual](../OSS.md) describe el prototipo y se regenerará con la versión final.
