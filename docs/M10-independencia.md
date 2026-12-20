# M10 · Independencia y cambio de operador

La [prueba de corte](../apps/signer/test/m10-cutover.mjs) cambia el proveedor de operación manteniendo el identificador del dominio de pago, el comercio y el origen HTTPS. Cada proveedor usa su propia base, credencial, clave de patrocinio, instancia de firma y diario. En Strict se conserva G1 y se cambia del emisor V1 al emisor V2. El cambio de proveedor y el cambio de dominio de pago son operaciones distintas.

## Cómo repetirlo

Usar Node 24, pnpm 10.14, Docker Compose, OpenSSL y Clarinet 4.3.0. Ejecutar `pnpm test:m10:independence` desde la raíz. Aplica las migraciones locales, compila y genera [la evidencia](../evidence/m1/m10/independence.log). En despliegues existentes aplicar [008](../packages/storage/migrations/008_retired_purchases.sql) antes de actualizar la API. Sin esa tabla la emisión no funciona.

| Control | Qué se verifica |
| --- | --- |
| S01, S02, P12 y T20 | El proceso Node que aloja SDK, comercios, API, worker y firmantes solo permite TCP hacia loopback. Cuatro conexiones de control se rechazan antes de DNS. Se ejecutan Standard y Strict con Managed y BYOS en Express y Hono, con consulta, reanudación y replay. |
| S07 | Sin portal ni telemetría, los topes de comercio, delegación y firmante siguen vigentes. El consumidor de eventos de oferta se retrasa hasta después de la entrega. Solo puede completar el evento una vez. No acredita facturación comercial. |
| S09 | Se cierra la emisión de un comercio en origen, se bloquea el corte prematuro y se drena el pago. Un segundo comercio conserva su ruta. En Simnet una sola instancia de G1 acepta tres pagos y rechaza el reenvío del primero con u409. |
| S08 y T10 | El [ensayo de restauración](../evidence/m1/m10/README.md) mantiene el acceso cerrado hasta reconstruir la entrega perdida. |

## Secuencia de corte ensayada

1. Desactivar la política del comercio que sale. Mantener habilitadas la consulta y la finalización de la compra original. Comprobar que no se emitan ofertas nuevas.
2. Esperar a que la operación esté confirmada, contabilizada y entregada. Detener la emisión de la credencial anterior y su ruta de patrocinio. El segundo comercio no cambia.
3. Exportar en memoria el historial de prueba limitado al comercio. Comparar la huella SHA-256 con la del corte original, el compromiso con la oferta, la transacción y las referencias de compra. Rechazar el manifiesto alterado. La huella requiere un canal confiable y no autentica al exportador.
4. Antes de habilitar la nueva política, importar las referencias de exclusión en la base vacía. La tabla histórica no concede entregas. La prueba verifica un 409 al volver a cotizar la misma compra con una firma fresca y un 404 para estado, pago y reanudación históricos en destino. El origen conserva la consulta.
5. Abrir la ruta nueva, verificar una compra nueva y finalizar la compra del segundo comercio. Nunca reactivar una instantánea antigua tras iniciar escrituras en destino.

## Alcance

Se ensaya un registro terminal por comercio con datos sintéticos. La exportación e importación del ensayo no son una herramienta general de migración. Antes de un corte productivo faltan reconciliación masiva, bloqueo coordinado de escrituras, tratamiento por estado de ofertas no ejecutadas o inciertas, entrega segura del manifiesto y ensayo con los artefactos publicados. Los pagos históricos se consultan en origen. No se trasladan permisos de Clarity ni claves privadas.

El bloqueo de red se limita a los sockets TCP de Node. Docker, Clarinet y el sistema operativo quedan fuera. La cadena del observador es simulada. Simnet ejecuta aparte las llamadas firmadas contra un token de prueba y con contexto de sponsor simulado. No se usaron fondos ni contratos públicos.
