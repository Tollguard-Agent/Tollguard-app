# M04 · Patrocinio Standard en Stacks testnet

El pagador autoriza la transferencia íntegra de sBTC y una wallet independiente cubre la comisión STX. Managed usa el firmante de Tollguard. BYOS usa el del titular, incluso en una instalación sin servicios administrados. Ambos ejecutan el mismo software abierto. La oferta fija el principal, la modalidad, el receptor y los términos. No hay sustitución automática ni soporte para Self-Paid en M1.

## Ensayo local

Con Docker, OpenSSL, Node 24 y el monorepo instalado, ejecutar `pnpm test:db`. La prueba inicia el SDK, una API interna, PostgreSQL, el trabajador y un servidor de firma HTTPS con certificados y wallets efímeros. El nodo se simula y los fallos son deterministas. La prueba elimina solo sus filas y archivos temporales. El volumen local sigue activo.

Para contrastar el proveedor, después de compilar ejecutar `node --use-system-ca apps/signer/test/testnet.mjs`. Hace lecturas de datos públicos y estima una comisión con una llamada sintética sin firma. La difusión está bloqueada. No exige una wallet financiada.

## Fronteras y permisos

1. El comercio reenvía la prueba de compra al [facilitador](../../apps/api/src/facilitator.ts) usando POST sobre `/internal/v1/{operatorId}/{merchantId}/buyer/payments/{payId}`. El cuerpo JSON contiene únicamente `url`, la URL HTTPS pública exacta del recurso. Pasar la credencial de servidor en Authorization y preservar los headers de la solicitud GET firmada. La API verifica comercio, URL, clave temporal, nonce HTTP, oferta recuperada de PostgreSQL y transacción patrocinable del pagador.
2. [Admisión](../storage/src/admission.ts) comprueba sBTC líquido del pagador, STX del sponsor, disponibilidad de nonces y comisión estimada. Responde 202 solo tras persistir intento, autorización cifrada y reserva. El SDK consulta el estado con prueba nueva. Un 202 todavía puede terminar en denegación del firmante.
3. El [trabajador](../../apps/worker/src/index.ts) reclama un intento con generación y plazo de 60 segundos, comprueba permisos vigentes y resuelve la ruta por operador, modalidad y sponsor. El comercio jamás suministra una URL de firma. La conexión usa mTLS, CA de confianza y huella del certificado de cliente fijada en el firmante.
4. El [firmante](../../apps/signer/src/index.ts) valida los bytes otra vez, limita el receptor por comercio, comprueba ambos saldos, comisión y nonces, y reserva su nonce en SQLite antes de firmar. Solo el firmante recibe la clave del sponsor. Mantener una única base durable por wallet dedicada. No compartir esa dirección con otros emisores. Una sola operación económica puede permanecer abierta por sponsor.
5. El trabajador verifica la firma final y compara los bytes de origen con los originales. Persiste txId y bytes finales cifrados antes de transmitir. Solo el trabajador dispone de la opción de difusión. La observación de inclusión en M04 sirve para contabilizar STX. [M05](../../apps/worker/README.md) valida la transferencia, ascendencia, confirmaciones y reorganizaciones antes de entregar contenido.

## Presupuestos

La [migración 004](../storage/migrations/004_sponsorship.sql) exige una fila habilitada en sponsor_routes para la credencial vigente, operador, comercio, dirección y modalidad. Definir max_fee en microSTX y mantener delegation_id estable durante rotaciones. El permiso de lectura o de emisión de ofertas por sí solo no autoriza pagar comisiones.

Configurar en sponsor_limits un máximo diario positivo por cada fila siguiente. La ausencia de un límite impide admitir.

| kind | subject |
|---|---|
| wallet | Principal exacto de la wallet patrocinadora |
| merchant | operatorId seguido de dos puntos y merchantId |
| delegation | operatorId seguido de dos puntos y delegation_id |

El facilitador bloquea los tres ámbitos en orden, reserva la comisión exacta propuesta para la firma y exige que no exceda el máximo de la ruta. Si sube la estimación antes de firmar, el firmante rechaza la orden. Un presupuesto contabiliza las comisiones del día UTC de reserva y todas las reservas abiertas, incluso de días anteriores. La wallet mantiene su propio límite en la fecha UTC de firma. Las transacciones abortadas que consumen una comisión también cuentan. No sumar los tres límites como si fueran tres pagos.

## Operación de referencia

El entorno de desarrollo usa las credenciales creadas por `pnpm db:up` en .secrets. Separar el rol pg-worker del rol pg-app. La API y el trabajador usan sponsorship-key para las autorizaciones cifradas. El firmante tiene su propio secreto de cifrado, directorio privado y archivo SQLite. Usar gestores de secretos y procesos separados antes de un piloto público.

| Proceso | Configuración inicial |
|---|---|
| API · `pnpm start` | Sin TOLLGUARD_TESTNET_NODE la admisión está deshabilitada. Para lecturas usar un origen HTTPS de testnet compatible con las API del nodo y de Hiro. |
| Firmante · `pnpm start:signer` | TOLLGUARD_SIGNER_CONFIG apunta al JSON del titular. Solo para inicialización explícita añadir `--initialize`. Reabrir sin esa opción tras reiniciar. |
| Trabajador · `pnpm start:worker` | TOLLGUARD_WORKER_CONFIG apunta al JSON del facilitador. Requiere habilitación explícita con TOLLGUARD_ENABLE_TESTNET_BROADCAST igual a yes. No habilitar sin autorización, revisión de la red, financiación y límites aprobados. |

El JSON del firmante contiene node, host, port, clientCA, cert, key, clientFingerprint, journal, journalKeyFile, walletKeyFile y policy. Los campos de certificados y claves son rutas privadas. La huella es SHA-256 hexadecimal en mayúsculas con separadores de dos puntos. journal es una ruta absoluta. journalKeyFile contiene 32 bytes en hexadecimal y walletKeyFile contiene una clave de testnet compatible con Stacks.js. La política lleva mode, operatorId, merchants (mapa de merchantId a lista de payees), maxFee y daily (cadenas decimales en microSTX).

El JSON del trabajador contiene node y routes. Cada ruta contiene mode, operatorId, sponsor, endpoint, ca, cert y key. Distribuir el material de cada titular únicamente al firmante que controla. El trabajador necesita sus propios certificados de cliente. El [ensayo mTLS](../../apps/signer/test/sponsorship.test.mjs) muestra cómo enlazar componentes sin claves persistentes de gasto.

## Recuperación

| Estado durable | Conducta |
|---|---|
| queued | Aún no se solicitó firma. Revocación o expiración libera la reserva sin enviar la orden. |
| signing | Consultar el mismo intento y huella. Si el resultado se perdió después de persistir la firma, recuperarlo. Si la firma es incierta o no consta el intento en el titular, mantener el bloqueo y conciliar. |
| signed | Verificar autorización, vigencia, nonce, coste y bytes guardados. Si el permiso cambió, conservar en review. |
| broadcasting | Consultar txId. Ante ausencia de evidencia mantener la reserva. No generar otra transacción ni retransmitir automáticamente. |
| submitted | Esperar evidencia de inclusión y avance de nonce verificados también por el firmante. |
| spent | Comisión contabilizada. Esta marca nunca concede acceso al recurso. |
| denied | Rechazo definitivo antes de firmar, sin gasto. El payId conserva su historial. |
| review | Requiere revisión humana. No borrar la cola ni liberar la reserva por tiempo transcurrido. |

Antes de admitir, el facilitador responde 422 PAYER_INSUFFICIENT_SBTC o 503 SPONSOR_INSUFFICIENT_STX sin crear un intento. El firmante repite las comprobaciones y puede denegar después del 202 si el saldo cambió. Para conciliar un intento incierto consultar [M09.1](../../docs/M09.1.md). Distinguirlos de límites agotados, proveedor inaccesible, comisión modificada o nonce ocupado. Nunca registrar cuerpos, firmas utilizables o secretos.

Referencias técnicas de [saldo sBTC disponible](https://docs.stacks.co/learn/sbtc/clarity-contracts/sbtc-token), [nonces de Hiro](https://docs.hiro.so/en/apis/stacks-blockchain-api/v1-to-v3-migration) y [RPC de Stacks](https://github.com/stacks-network/stacks-core/blob/main/docs/rpc-endpoints.md).
