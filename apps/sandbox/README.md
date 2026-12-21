# Agent Pass · M14.2

El dominio [sandbox.tollguard.dev](https://sandbox.tollguard.dev/v1/sandbox) funciona en Cloudflare Workers con la base de tollguard-api en Amplify. Admite consultas y ofertas de prueba. No requiere API key del comprador, saldo, Docker ni un túnel. No firma transacciones, no entrega pases y no consulta compras históricas del piloto local.

## Ensayo desde el monorepo

Con las dependencias instaladas, ejecutar `pnpm build` y `node --use-system-ca apps/signer/check-sandbox.mjs public`. La prueba usa dos direcciones efímeras, permite únicamente la operación de oferta del SDK y bloquea la firma de wallet. Para un cliente ya instalado usar un tope de **124 sats** y no autorizar ninguna transacción. Las versiones anteriores del SDK podrían ignorar la cabecera Tollguard-Quote-Only.

| Solicitud | Resultado |
| --- | --- |
| GET /v1/sandbox | 200 con quoteOnly en true, accepting y broadcast en false |
| GET /agent-pass | 402 por 125 sats, Standard Managed |
| Oferta con tope 124 | LIMIT_EXCEEDED |
| Oferta con tope 125 en el SDK de esta rama | QUOTE_ONLY antes de consultar el nonce |
| Repetición de la misma prueba HTTP | 409 PROOF_REPLAY |
| Envío de un pago o reanudación | 503 SANDBOX_PAUSED |

## Operación

El Worker del comercio llama a la entrada privada Sandbox del Worker de api.tollguard.dev con una credencial de servidor. La entrada pública de la API mantiene la configuración del piloto. No se reenvían IP sin procesar ni credenciales de cliente. La API comprueba la prueba HTTP y Amplify limita las solicitudes por comercio y registra el nonce de la oferta de prueba. La tabla de ofertas pagables no recibe estas solicitudes.

La migración 20261221030000 vincula solo sujetos preexistentes por la huella de su ID inmutable. En ramas nuevas sin estos sujetos no concede permisos. provision.mjs crea las identidades sin privilegios. No ejecutarlo para renovar permisos. El alta concede 30 días a cada identidad para operar los contadores, con sponsor_routes.enabled y sandbox_routes.accepting desactivados. Antes del vencimiento revisar y renovar explícitamente la asignación y el permiso comercial. Nunca trasladar el diario del sponsor ni claves de wallet a estos Workers.

El conector M13 ya no controla el dominio. No reiniciar el trabajador local para activar pagos. La siguiente fase debe conciliar el presupuesto y el diario, implementar firma y observación y autorizar el corte antes de permitir liquidación. Ver [evidencia](../../evidence/m14/sandbox-merchant.json).
