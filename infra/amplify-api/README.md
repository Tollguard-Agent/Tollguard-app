# PostgreSQL de Tollguard en Amplify

La aplicación `tollguard-api` se compila desde este directorio en `us-east-2`.
Cada rama de preview tiene su propia base. La página de mantenimiento evita anunciar disponibilidad antes de habilitar el facilitador.

La primera migración reserva el esquema privado y comprueba los permisos.
No copiar las migraciones locales sin adaptarlas. AWS impide crear los roles
`tollguard_app` y `tollguard_worker`. La conexión administrativa de la CLI
no debe utilizarse para atender solicitudes ni distribuirse a Cloudflare.

Antes de habilitar pagos, probar en preview el aislamiento por comercio y
por proceso, los reintentos concurrentes, el consumo único y la recuperación.
Mantener los firmantes separados y la transmisión desactivada hasta entonces.

Amplify busca las migraciones de Git en `/migrations` en la raíz del repositorio, independientemente de la raíz web. Comprobar AppliedMigrationNames y consultar el esquema después de cada despliegue.
