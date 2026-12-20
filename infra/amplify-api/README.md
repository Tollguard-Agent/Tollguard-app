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

## Acceso de lectura en preview

Amplify administra los roles de PostgreSQL. Cada identidad de servicio usa un
JWT de usuario autenticado con un único `sub` registrado por el operador
en `tollguard_private.workloads`. Esa asignación vence, puede revocarse y
está ligada a un solo operador, comercio y hash de credencial. No confiar en
el correo, metadatos del usuario ni parámetros enviados por el solicitante.
Una cuenta creada mediante registro público no recibe ninguna asignación.

| Capacidad | Vista de la Data API | Salida |
| --- | --- | --- |
| api | tg_api_status | Estado observado, identificador, confirmaciones e incidente. Una observación obsoleta pasa a conciliación. |
| observer | tg_observer_due | Hasta 32 identificadores pendientes de observación |
| recovery | tg_recovery_due | Hasta 32 intentos pendientes, con sponsor y modalidad, sin arrendamiento vigente |

Las vistas aplican los permisos del invocador y una barrera de seguridad.
Las políticas por fila validan el sujeto, la vigencia de la asignación y
el permiso de lectura del comercio en cada sentencia. Las tablas conservan
el esquema privado sin USAGE para los roles de la Data API. Solo se conceden
a authenticated las columnas necesarias para resolver las vistas. El rol
service_role omite RLS y queda fuera del flujo de los Workers.

La migración de tablas adapta las estructuras y restricciones de 001 a 008
de packages/storage. Mantener ambas rutas al evolucionar el modelo. Las vistas
no autorizan entrega, firma, creación de ofertas ni cambios de estado. Faltan
operaciones transaccionales de escritura, identidad de ejecución y conexión de
los servicios. La revocación de un comercio puede dejar observaciones pendientes
que requieren conciliación controlada antes de retirar sus permisos.

## Prueba de regresión

Con PostgreSQL local en marcha mediante `pnpm db:up`, ejecutar
`bash infra/amplify-api/test-roles.sh`. La prueba crea roles y sujetos
sintéticos en una transacción local que se revierte. Se ejecuta en el CI M1.
En AWS comprobar además el acceso con JWT reales de preview ya que el
administrador de Amplify no permite SET ROLE. Verificar explícitamente la
ausencia de registros de prueba antes de utilizar la rama para otro ensayo.
