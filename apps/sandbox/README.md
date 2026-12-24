# Agent Pass · Stacks testnet

Consultar [la política pública](https://sandbox.tollguard.dev/v1/sandbox) antes de firmar. Una compra requiere `accepting` y `broadcast` en true y una fecha `until` futura. La fecha aplica a nuevas compras. El estado y la recuperación de operaciones previas siguen sujetos a la vigencia del permiso del comercio.

En la raíz `/`, una solicitud cuyo `Accept` empieza por `text/html` y que no trae cabeceras `tollguard-*` ni `payment-signature` recibe una portada estática en inglés, sin consultar la API. El SDK, `curl` y el resto de las solicitudes reciben las mismas respuestas JSON.

## Demostración sin pago

Desde el monorepo con las dependencias instaladas y la ventana abierta, ejecutar

```sh
pnpm build
curl -i https://sandbox.tollguard.dev/agent-pass
node --use-system-ca apps/signer/check-cloud.mjs public
```

El primer GET responde 402. El SDK pide ofertas con dos direcciones efímeras y topes inferiores al precio. Debe devolver LIMIT_EXCEEDED y cada repetición de la misma prueba HTTP debe recibir 409. El ensayo desactiva las firmas de wallet.

## Compra del piloto

El comprador usa su propia wallet de Stacks testnet, saldo de sBTC y una clave temporal de entrega por compra. No necesita API key. La política fijada en [cloud.json](../../infra/sandbox/cloud.json) exige 125 sats por Agent Pass, Standard Managed y dos confirmaciones. El comercio conserva su credencial en Cloudflare.

El agente del piloto usa un diario local cifrado y la wallet de pruebas preconfigurada. Solo ejecutar `node --use-system-ca apps/signer/demo-agent.mjs buy 001 cloud` con autorización para gastar y un diario nuevo. Ante cualquier duda sobre la respuesta, conservar el diario y consultar el estado de la misma operación. La demostración ya ejecutada se puede comprobar sin volver a pagar.

```sh
node --use-system-ca apps/signer/demo-agent.mjs status 002 cloud
```

La operación 001 se rechazó sin transmisión. La 002 quedó servida. Para cualquier compra futura, una vez confirmada y con entrega pendiente, sustituir `status` por `resume` una sola vez. El agente comprueba los encabezados de caché, el recibo, la entrega y el rechazo de un segundo intento. Guarda el pase fuera de Git. Con una entrega ya servida, usar `verify` para comprobar el rechazo sin firmar otro pago. Los comandos del agente usan la configuración privada del piloto. Para un comprador externo usar el SDK y su propia wallet.

## Operación

- El Worker del comercio envía la prueba a la entrada privada Sandbox de la API. La API autentica al comercio y aplica límites por IP seudonimizada y globales en Amplify. La ruta pública del piloto M09 conserva su propia configuración.
- PostgreSQL mantiene el pedido, la reserva y el permiso único de entrega. El coordinador se asigna por red y wallet. Una alarma procesa la reserva y una tarea por minuto recupera avisos perdidos. La clave de patrocinio reside en el Worker privado del firmante, con copia local protegida del piloto. El observador valida la transacción sBTC y sus bloques antes de conceder la entrega.
- Cada diario SQLite impone 10.000 microSTX por pago, 50.000 diarios y dos compras por pagador y día UTC. La tarifa incluye un 10 % de margen sobre la estimación, redondeado hacia arriba y limitado a 10.000 microSTX. El 21 de diciembre se descuenta la compra de M13 y su comisión de 479 microSTX. El nonce empieza en cero con la nueva wallet.
- Si falla el acuse de firma se consulta el diario. Ante un envío incierto se observa el txid. Nunca borrar una reserva ni retransmitir manualmente para despejar una cola. Un caso ambiguo puede requerir conciliación manual.
- Para pausar, desactivar `accepting` de la fila de sandbox_routes de este comercio. Conservar los diarios, la observación y la ruta de recuperación. El cierre automático de la migración 20261221033000 impide emitir ofertas, admitir, iniciar firma o iniciar transmisión tras 168 horas. No renovar la ventana con un redespliegue.
- M13 está retirado. Conservar apagados los procesos locales del antiguo sponsor. Sus datos históricos permanecen separados. El Mac solo interviene cuando actúa como comprador del piloto.

## Guion para grabar el caso real

1. Mostrar el precio con GET /agent-pass y el rechazo de un tope de 124 sats con el ensayo público.
2. Abrir la [evidencia de la compra](../../evidence/m14/cloud-purchase.json). El SDK del comprador firmó el pago de 125 sats. El sponsor pagó 459 microSTX por la comisión.
3. Mostrar la [transferencia en el explorador](https://explorer.hiro.so/txid/0xda3eb7cb404cea7c522be138cf24d321d2a606a57ec637aba19e925b91b38d39?chain=testnet) y las dos confirmaciones registradas al conceder el pase. La evidencia es histórica.
4. En el equipo del piloto ejecutar `node --use-system-ca apps/signer/demo-agent.mjs verify 002 cloud`. La comprobación en vivo debe indicar served y PAYMENT_REPLAY con HTTP 409. Cuando los datos de la cadena tienen más de 30 segundos, el estado puede indicar reconciling durante la actualización. Volver a consultar el estado. Una prueba de entrega caduca siete días después de cerrar la operación.

El agente permite pasar de un intento fallido al siguiente únicamente si la consulta firmada confirma failed sin txid, sin incidente y sin entrega. Conservar el mismo diario. Para grabar esta compra evitar ejecutar buy nuevamente.

## M14.9 · Diagnóstico sin retransmisión

Desde el equipo de operación con las credenciales del sponsor del entorno, ejecutar `node --use-system-ca apps/sandbox/trace.mjs production <payId>` o sustituir production por preview. El comando consulta el intento del sandbox sin firmar, reservar ni transmitir. Los eventos de PostgreSQL comienzan con la migración 20261221043000. Para los intentos anteriores puede no existir historial.

En Cloudflare Workers Logs buscar el payId en la API, el coordinador, el firmante y el observador. Los eventos de aplicación incluyen etapa, código permitido y, cuando corresponde, comisión. Los logs automáticos por invocación permanecen apagados para evitar registrar solicitudes. Las comprobaciones que preceden a la creación de un payId no generan historial de intento.

La API cotiza una vez por admisión. PostgreSQL fija la comisión con un margen del 10 % y tope de 10.000 microSTX. El coordinador y el firmante comprueban de nuevo los saldos, los nonces y los límites sin recotizar. Si se requiere un nuevo precio, no se modifica una operación firmada.

Una denegación previa a la difusión devuelve failed, error y broadcast en false en el estado autenticado. SPONSOR_DENIED conserva la incertidumbre sobre el motivo histórico. Tras una firma o transmisión incierta se mantiene la reserva hasta conciliar. No deducir el rechazo a partir de la ausencia de txId. Un error no autoriza otra compra.
