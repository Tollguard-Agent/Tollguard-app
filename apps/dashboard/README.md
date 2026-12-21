# Dashboard de Tollguard

Desde la raíz ejecutar `pnpm dashboard` y abrir [el panel local](http://127.0.0.1:4173). El historial muestra las cuatro pruebas de M09 con sus confirmaciones observadas en ese momento. Los pagos y contratos enlazan al explorador de testnet. El filtro cambia la lista y los totales incluyen siempre el piloto completo.

## Consultar la compra de un agente

Ejecutar `pnpm build:dashboard` y montar el panel en el proceso Node de confianza que ya tiene el cliente comprador y su almacén abierto. Ejemplo desde la raíz del repositorio:

```js
import { dashboard } from './apps/dashboard/server.mjs'

const operationId = job.id
const panel = dashboard(() => client.inspect(operationId))
panel.listen(4173, '127.0.0.1')
// Cerrar con panel.close() al terminar la sesión.
```

En el navegador seleccionar **Consultar mi compra**. El identificador local se fija en el agente. El navegador solo recibe los campos de estado y puede descargarlos en JSON. El SDK firma el GET de estado en el origen configurado del comercio. Para una compra entregada, el almacén conserva la prueba cifrada por siete días. Un error de consulta no autoriza repetir el pago.

Usar únicamente en una máquina personal de confianza. El panel valida Host y Origin y requiere una cabecera propia. Un proceso local puede imitar esas cabeceras. No exponerlo mediante túneles, puertos públicos o equipos compartidos. No adjuntar exportaciones privadas a la evidencia pública.

## Sitio estático

Distribuir únicamente el contenido de `apps/dashboard/dist`. La compilación se limita a la lista de campos explícitos de los JSON de M09. No copiar el servidor, variables de entorno o almacenes al sitio. La consulta firmada está disponible solo con el agente local conectado. El archivo autónomo `.cache/tollguard-m1.html` permite revisar la demostración sin servidor.

### Mensajes de la consulta privada

M14.10 usa el catálogo del comprador desde Node 24. Muestra un mensaje, un paso seguro y el código local. Un fallo de consulta no implica una liquidación fallida. El panel distingue conciliación, límites de consultas, incidentes y denegación previa a la transmisión. Solo muestra esta última si el estado la confirma explícitamente. Nunca autoriza ni reanuda pagos desde el navegador.
