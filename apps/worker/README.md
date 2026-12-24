# Observación y entrega Standard y Strict

[M08](../../docs/strict-http.md) añade la validación de la llamada settle y del evento de consumo de G1. La secuencia que sigue describe Standard.

El observador y el [trabajador de patrocinio](../../packages/sponsorship/README.md) se ejecutan por separado. El primero solo hace lecturas HTTP en testnet. Arranque local desde la raíz con Node 24 y Docker en marcha.

```sh
pnpm db:up
pnpm build
TOLLGUARD_TESTNET_NODE=https://api.testnet.hiro.so pnpm start:observer
```

Usa el rol local de trabajador de PostgreSQL y no requiere la clave de cifrado de las transacciones, una wallet ni habilitar la difusión. Este rol también tiene permisos de M04. Para operación pública separar credenciales y permisos. Ejecutar `pnpm test:db` para reproducir el flujo sin fondos ni acceso al nodo público.

## Qué autoriza una entrega

1. Tomar el txId y los términos persistidos. Consultar la punta del nodo y contrastarla con el bloque indexado de la misma altura. El piloto exige testnet, una antigüedad del bloque de hasta 120 segundos y una tolerancia de reloj futuro de 30 segundos.
2. Verificar los bytes de la transacción con las firmas de origen y patrocinio, nonces, comisión, red, contrato, postcondiciones y memo Q. Comparar el txId y exigir una llamada exitosa a transfer con resultado (ok true) y un único evento fungible del activo esperado con pagador, receptor y satoshis exactos. Consultar los [eventos de Hiro](https://docs.hiro.so/en/apis/stacks-blockchain-api/reference/transactions/get-principal-ft-transfers). Una transacción abortada puede consumir comisión.
3. Verificar inclusión canónica y enlaces de hash e índice hasta la punta. Volver a contrastar la punta al terminar. Calcular profundidad Stacks inclusiva. El umbral de la oferta es 2 por defecto o 1 explícito. La observación vence a los 30 segundos desde el inicio de la lectura según PostgreSQL.
4. Guardar cursor, proyección e historial por pago en una transacción. Una revisión atrasada se descarta. La misma observación renueva la vigencia. Se procesan hasta 12 enlaces por pasada y se retienen la inclusión y los últimos 64 descendientes. Si el cursor guardado ya cubre la profundidad con enlaces y la punta va más de 12 bloques adelante, se leen los bloques más recientes en páginas de 30 y la compra se pone al día en una pasada. Hasta 64 bloques, todo el tramo se enlaza con el cursor. Con más, solo se enlazan los 64 últimos: es la única excepción del paso 3, y el tramo intermedio lo respaldan la inclusión y el último bloque guardado, contrastados como canónicos en la misma pasada. Si la punta cambia durante la lectura, la pasada no avanza (`TIP_CHANGED`) y la consulta siguiente lo reintenta. Durante la reconstrucción se bloquea la entrega. Una bifurcación retrocede al último ancestro común conservado. Si cambia la inclusión, se exige una nueva verificación completa. Un pago perdido tras la reserva deja un incidente persistente.
5. El comercio consulta el estado y permite al comprador reanudar con una nueva firma HTTP. El servidor llama a `deliverStandard({base, credential, payId, url, proof}, handler)` de `@tollguard-stacks/sdk`. Configurar base con el prefijo interno autenticado del comercio, url con la URL externa canónica y proof con los headers de la solicitud GET. Mantener credential y el token de reserva dentro del backend. El handler devuelve una Response 200 que se almacena en memoria antes de marcar served.

## API interna

Rutas relativas a `/internal/v1/{operatorId}/{merchantId}`. Todas requieren la credencial del servidor. Las rutas buyer también exigen la prueba de la compra.

| Ruta | Resultado |
|---|---|
| GET /buyer/payments/{payId} | Estado, profundidad, vigencia, incidente y canResume. El comercio reenvía la consulta firmada de estado. |
| POST /buyer/payments/{payId}/delivery | Cuerpo JSON con url y prueba resume en headers. Reserva exclusiva con token y recibo. 409 si falta confirmación o ya existe una reserva. |
| POST /payments/{payId}/finish | Cuerpo JSON con token y outcome, served o uncertain. Solo se permite cerrar una vez. |

La reserva y la publicación del observador se serializan por payId. Una reserva sin cierre durante 30 segundos aparece como uncertain y continúa bloqueada. Un fallo de red o del manejador requiere conciliación. La garantía es **como máximo una ejecución**. La recepción del cuerpo por el cliente queda fuera de esa garantía.

## Límites del piloto

El sondeo utiliza un proveedor de confianza para el índice y la punta. Sigue vigilando pagos entregados. Medir cuotas, retención e historial antes de escalar. No habilitar entregas tras restaurar una copia anterior sin conciliar las reservas con una auditoría independiente. [M06](../../docs/standard-http.md) integra Express y Hono con entrega inmediata o 202 y reanudación. El pago patrocinado público sigue pendiente.
