# PostgreSQL local de Tollguard

Desde la raíz del monorepo, con Node 24, pnpm y Docker Compose activos, ejecutar `pnpm db:up` y `pnpm build`. La instancia de desarrollo se limita a `127.0.0.1:55432`. El contenedor usa PostgreSQL 17, la base `tollguard_test` y el volumen persistente `tollguard-local_postgres-data`. No reutiliza servidores que escuchen en 5432.

| Comando | Efecto |
|---|---|
| `pnpm db:up` | Crea credenciales aleatorias locales en .secrets, arranca PostgreSQL y aplica migraciones nuevas bajo bloqueo. Rechaza cambios a migraciones aplicadas. |
| `pnpm db:psql` | Abre una consola administrativa dentro del contenedor únicamente para desarrollo. Usar `\dt` para listar tablas y `\q` para salir. |
| `pnpm test:db` | Prepara el entorno, compila, crea dos réplicas HTTP y prueba la base real. Elimina las filas del operador aleatorio de la prueba al finalizar. |
| `pnpm start` | Arranca el facilitador en loopback tras verificar acceso a PostgreSQL. Sin credenciales comerciales precargadas. |
| `pnpm db:stop` | Detiene el servicio conservando volumen y credenciales. |

Mantener la carpeta .secrets junto al volumen. No subirla, copiarla al dashboard ni borrarla al reiniciar. El rol de aplicación `tollguard_app` usa .secrets/pg-app. El rol de administración queda reservado para migraciones y preparación de pruebas. Usar un contexto de Docker local de confianza.

## Frontera del facilitador

La API interna recibe una credencial Bearer de servidor de 32 bytes en hexadecimal. Las pruebas generan las credenciales en memoria y guardan únicamente su resumen SHA-256 en PostgreSQL. El SDK comprador sigue sin necesitar una API key. Las políticas Standard y [Strict](../../docs/strict-http.md) se configuran previamente. Para Strict usar la ruta firmada /buyer/offers. Las rutas usan el prefijo `/internal/v1/{operatorId}/{merchantId}`.

- `POST /buyer/offers` es la ruta usada por [Express y Hono](../../docs/standard-http.md). Recibe url y resource con la prueba quote en los headers. La emisión verifica firma e identidad y confirma el nonce en `quote_nonces` antes de consultar la cadena. Ver [M09.1](../../docs/M09.1.md) para la migración 007 y configuración de servicios. La API reconstruye requestHash y deliveryHash.
- `POST /buyer/payments/{payId}` recibe url, resourceHash y waitMs junto con la prueba pay. Tras admitir y liberar la transacción, espera la confirmación hasta el límite indicado. Devuelve 202 o una reserva privada de entrega. El comercio consume la reserva en el servidor y devuelve solo el recibo y el recurso. Reanudar mediante la [ruta de entrega de M05](../../apps/worker/README.md).
- `POST /offers` exige JSON con purchaseId, resource, requestHash, payer y deliveryHash. El backend del comercio debe verificar la prueba del comprador y reconstruir la solicitud antes de llamar. Precio, receptor, sponsor y profundidad salen de la política almacenada. Cambiar los términos de una referencia produce 409. Una oferta vencida devuelve 410.
- `GET /payments/{payId}` devuelve la vigencia de la oferta y los estados iniciales. Los permisos se comprueban por solicitud. Una credencial revocada o de otro comercio recibe 404. La [proyección M05](../../apps/worker/README.md) expone la liquidación, vigencia y entrega.

- `GET /buyer/payments/{payId}` exige la credencial del backend y los campos firmados por el comprador para el GET público `/v1/payments/{payId}`. El adaptador del comercio debe reenviar los campos sin alterarlos. Registrar el origen HTTPS canónico en public_origin de la versión de política antes de emitir. Si falta, la consulta del comprador falla de forma segura. La tabla status_nonces conserva pruebas consumidas entre réplicas. La limpieza operativa solo podrá retirar filas con retain_until vencido.

Para ver una integración ejecutable consultar [la prueba con dos réplicas](test/storage.test.mjs). Cada transacción limita el contexto del comercio a la conexión actual. Las [políticas por fila](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) protegen ante consultas sin filtro con el rol de aplicación. El servidor que fija el contexto y sus credenciales forman parte del perímetro de confianza.

La emisión persiste términos y evento en la misma transacción. La generación de la reserva impide que un trabajador atrasado cierre el evento reasignado. Estos eventos son exclusivamente de emisión. Reintentar firmas, transferencias o entregas inciertas requiere conciliación. La [admisión de patrocinio](../sponsorship/README.md) usa sponsor_attempts, una cola económica independiente de offer_events. Solo el trabajador tiene permisos de transición. La reserva única en deliveries referencia la revisión de payment_history que la autorizó.

## Despliegue futuro

[Amplify Gen 3](https://docs.aws.amazon.com/amplify/latest/userguide/backend-database.html) ofrece PostgreSQL administrado. Su [conexión directa](https://docs.aws.amazon.com/amplify/latest/userguide/security_iam_backend.html) omite las políticas por fila y [la administración de roles difiere](https://docs.aws.amazon.com/amplify/latest/userguide/backend-postgres.html). Antes de elegir el alojamiento del facilitador, repetir las pruebas de aislamiento con la identidad real del servicio. El script de arranque Docker es exclusivamente local.
