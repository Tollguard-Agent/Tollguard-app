# M10 · Entregable 9 de M1

Ejecución del 20 de diciembre de 2026. Cada log incluye la revisión base y huellas SHA-256 de los archivos de prueba y configuración locales. La revisión base por sí sola no incluye estos cambios. Se usaron firmas efímeras, PostgreSQL local, servicios reales del monorepo y un nodo Stacks simulado. Las respuestas HTTP de nginx y Cloudflare se midieron en sus respectivos proxies. No hubo pagos nuevos en testnet.

| Salida | Casos | Comprobación |
| --- | ---: | --- |
| [Origen](origin.log) | 8 | Dos lecturas del control generan trazas distintas |
| [nginx 1.30.9](nginx.log) | 8 | 8 MISS y 8 HIT de control, 120 BYPASS protegidos |
| [Cloudflare](cloudflare.log) | 8 | 8 MISS y 8 HIT de control, 120 DYNAMIC protegidos con CF-Ray |
| [Replay y fallas](resilience.log) | 17 | Concurrencia, firmas, transmisión, observación, entrega y restauración |

## Cómo leer las trazas

Cada combinación de Express o Hono, Standard o Strict y Managed o BYOS inicia una compra nueva. El SDK firma para el origen lógico de prueba `https://merchant.example`. El transporte usa el destino de cada ensayo. El control CSS aleatorio se solicita dos veces. Para los proxies se exige que ambas respuestas compartan la traza del origen y que la segunda sea HIT. En las rutas protegidas cada traza debe ser nueva, con `private, no-store`, Vary previo y dimensiones de pago.

Se verifica descubrimiento 402, oferta 402, admisión 202, estado autenticado 200, entrega 200 y cuatro replays concurrentes 409 con pruebas frescas. Después de la entrega se comprueban otro cliente, GET condicional, query y estado privado sin prueba. El marcador de contenido y el recibo solo pueden aparecer en la entrega. La última línea JSON de cada caso exige una firma por parte, una transmisión simulada y una ejecución. La prueba de tamaño usa una cabecera sintética inválida de 12 KiB (400) y otra de un byte más (431). Los tamaños de firmas válidas se registran por separado.

Las carreras locales de 32 solicitudes entre Express y Hono producen un éxito y 31 conflictos. La prueba de 100 solicitudes entre dos réplicas del facilitador produce una ejecución y 99 conflictos. Los fallos incluyen respuesta de firma perdida, reinicio del firmante, difusión incierta, nodo caído, reorganización y reserva perdida.

La restauración copia únicamente las filas necesarias de una operación sintética antes de la entrega. El servicio recibe 503 mientras PostgreSQL niega la conexión. Se recupera la fila de entrega desde la fuente sobreviviente y se verifica su vínculo con la transacción antes de habilitar la réplica. La misma compra devuelve 409. El log registra la ventana de pérdida simulada y el tiempo de recuperación en milisegundos. Este ensayo depende de evidencia externa disponible y no demuestra una recuperación completa ante pérdida de ambas copias.

## Reproducción

Con Node 24, pnpm, Docker Desktop, OpenSSL y los puertos locales 18931 y 18932 libres, ejecutar desde la raíz:

```sh
pnpm test:m10
```

El comando prepara PostgreSQL, compila, ejecuta las pruebas locales y retira el [proxy Docker](../../../infra/nginx/compose.yaml) al finalizar. La [configuración nginx](../../../infra/nginx/nginx.conf) permite caché únicamente en el control. PostgreSQL de desarrollo permanece activo. La base aislada se elimina en el bloque de limpieza del ensayo.

Para repetir el CDN se requiere autorización y un túnel activo exclusivo de pruebas con [estas rutas](../../../infra/cloudflare/m10.yml). No apuntar un dominio productivo. Ejecutar por separado, sin otra suite ocupando el puerto del comercio.

```sh
pnpm test:m10 cloudflare
```

En esta ejecución el DNS local conservaba NXDOMAIN. Se resolvió únicamente dev-app.tollguard.dev con 1.1.1.1 dentro del proceso de prueba, manteniendo HTTPS y validación del certificado. Se usó el comportamiento observado de la zona, sin instalar reglas de caché personalizadas. Al terminar, la consulta DNS de gestión confirmó cero registros para el nombre y cloudflared confirmó la eliminación del túnel temporal. Se eliminaron el certificado y las credenciales locales del túnel.

Los logs registran estados y tamaños sin incluir firmas, tokens ni cuerpos. Una ejecución fallida no sustituye la última salida aprobada del grupo. Verificar la fecha antes de adjuntar las evidencias a una release.

## Independencia y migración

La [ejecución complementaria](independence.log) incluye 13 pruebas, con casos compartidos con las suites anteriores. No sumar los recuentos como casos únicos. Se instaló una copia limpia del código sin metadatos Git mediante `pnpm install --offline --ignore-scripts --frozen-lockfile` con dependencias disponibles en la caché local y se compiló con `pnpm build`. Se reutilizó PostgreSQL de pruebas y se generaron bases temporales para los destinos. El campo base es nulo por la ausencia de Git. Las huellas identifican los archivos comprobados. Ver [procedimiento y límites](../../../docs/M10-independencia.md).
