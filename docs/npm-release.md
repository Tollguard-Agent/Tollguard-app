# Publicación coordinada de Tollguard

Los cuatro paquetes comparten una versión estable, una etiqueta `vX.Y.Z` y una GitHub Release. El orden es `@tollguard-stacks/protocol`, `@tollguard-stacks/sdk`, `@tollguard-stacks/express` y `@tollguard-stacks/hono`. Las aplicaciones y bibliotecas privadas quedan fuera. Consulta la [distribución de referencia](M11-release.md) y la [última release publicada](https://github.com/Tollguard-Agent/Tollguard-app/releases/latest). Los ejemplos de 0.1.0 documentan el primer ensayo y no deben reutilizarse para publicar.

## Ensayo sin publicar

Con Node 24 y pnpm 10.14.0, desde la raíz de una copia limpia, ejecutar

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm release:preview
```

El ensayo ejecuta `release:check`, comprueba el inventario, instala los tarballs en un consumidor temporal y ejecuta `npm publish --dry-run --ignore-scripts` por paquete. Revisar `.cache/release/0.1.0/` con los cuatro archivos, `manifest.json` y `RELEASE.md`. Cambiar la versión de la ruta para futuras candidatas. Resolver cualquier changeset pendiente antes de preparar una release.

En GitHub, una vez integrado en `main` y con M1 verde para el mismo commit, ejecutar **Coordinated npm release** con la versión sin prefijo y `confirmation` en `preview`. Revisar el artefacto en Actions. El ensayo carece de permiso OIDC y no crea una etiqueta. El flujo [M1 candidate](../.github/workflows/m1-candidate.yml) sigue disponible para reunir también la demo, el dashboard y las evidencias de M1.

## Primera publicación autenticada

El alcance público aprobado por el equipo es `@tollguard-stacks`. El [entregable 8](M1.md) conserva la referencia contractual original. Los módulos privados del workspace mantienen sus nombres internos.

Después de descargar el artefacto de ensayo del mismo SHA en `.cache/release/0.1.0/`, ejecutar localmente con la cuenta de la organización y Node 24.

```sh
pnpm release:first-check
```

El control exige una sesión de propietario con segundo factor para escrituras, comprueba los cuatro nombres en el registro y verifica el manifiesto, las huellas y los metadatos. Ejecuta exclusivamente ensayos de publicación. Un 404 no reserva el nombre ni garantiza que npm vaya a aceptar la escritura. No cargar credenciales en GitHub ni guardar códigos de un solo uso.

Para la primera publicación, esperar aprobación explícita. Usar cada tarball revisado en el orden indicado al inicio, con acceso público, etiqueta `latest`, scripts deshabilitados y el segundo factor interactivo. Comprobar la integridad en el registro después de cada envío. Si falla un paso, detenerse y conciliar las versiones existentes antes de continuar. Tras las cuatro confirmaciones, ejecutar `node scripts/npm-release.mjs verify 0.1.0`. Mantener desactivada la publicación automática hasta configurar los cuatro vínculos de confianza. Para crear la release coordinada con paquetes ya publicados, el flujo exige la misma integridad y omite los envíos idénticos.

## Configuración de los responsables

1. Confirmar el control de `@tollguard-stacks` y el nombre canónico del repositorio. Si cambia, actualizar los cuatro `repository.url`, los enlaces, la comprobación de repositorio en el script y los cuatro publicadores de npm. Usar un repositorio público para la procedencia pública.
2. Mantener [Package versions](../.github/workflows/versions.yml) en modo de solo lectura. Un mantenedor abre el PR de versiones y otro revisa el cambio. Confirmar M1 en el commit final de `main`.
3. Crear el entorno `npm-production` con revisores obligatorios, sin autoaprobación y limitado a `main`. Mantener la variable de **repositorio** `NPM_RELEASE_ENABLED` ausente o en `false` durante la preparación. El entorno por sí solo no activa el envío.
4. En cada paquete, configurar **Trusted Publisher → GitHub Actions** con los valores siguientes. Autorizar publicación directa. El workflow no usa `npm dist-tag` ni tokens npm persistentes. Ver [guía oficial de npm](https://docs.npmjs.com/trusted-publishers/).

| Campo | Valor |
| --- | --- |
| Organization or user | `Tollguard-Agent` |
| Repository | `Tollguard-app` |
| Workflow filename | `npm-release.yml` |
| Environment | `npm-production` |

El [comando npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust/) requiere que el paquete ya exista en el registro. Según la [guía de npm](https://docs.npmjs.com/trusted-publishers/), cada nueva configuración expira si no se valida mediante una publicación en dos días. Activarla cuando esté lista la siguiente publicación autorizada. Coordinar con los propietarios una primera publicación autenticada y aprobada por separado si npm la requiere. Usar los mismos tarballs revisados en el orden indicado y conservar las huellas. Una versión publicada no puede reemplazarse para añadir procedencia retroactivamente. Configurar después OIDC y comprobar los permisos de los cuatro paquetes. No introducir credenciales personales en Actions.

## Publicación futura con autorización explícita

Completar primero las [puertas de M1](M11-release.md). El flujo [npm-release.yml](../.github/workflows/npm-release.yml) requiere un runner de GitHub, Node 24 y npm 11.5.1 o posterior.

1. Habilitar temporalmente `NPM_RELEASE_ENABLED=true`. Iniciar manualmente desde `main` con `version` igual a `X.Y.Z` y `confirmation` igual a `publish-vX.Y.Z`. Una integración, un push o una etiqueta por sí solos nunca publican. Si el job `publish` aparece omitido, no se efectuó la publicación.
2. Antes de aprobar el entorno, contrastar el SHA, las notas y las cuatro huellas con el ensayo. La ejecución genera su propio artefacto. Se publica ese mismo artefacto con `--provenance` y OIDC, sin reconstruirlo en el job privilegiado.
3. Verificar en npm el contenido y la procedencia de cada paquete. El último job comprueba `dist.integrity` y `latest`, instala las cuatro versiones desde npm en limpio e importa sus módulos. Solo entonces crea la release con el SHA validado, enlaces, notas, manifiesto y tarballs. Guardar los enlaces y cerrar la variable de activación.

## Fallos y recuperación

npm procesa las publicaciones por separado. Si falla una, algunas versiones pueden estar visibles. Conservar el artefacto y reejecutar los jobs fallidos del mismo run tras resolver el problema. El script omite una versión existente únicamente si coincide su integridad SHA-512 y es `latest`. Un conflicto o una versión superior detiene el envío. No borrar paquetes ni retroceder etiquetas. Si se necesitan otros bytes, preparar otra versión. Si ya se creó la etiqueta y falló la carga de adjuntos, revisar el SHA y completar la release existente.

## Actualizaciones posteriores

Ejecutar `pnpm changeset` en la rama del cambio, seleccionar los paquetes afectados y describir en inglés el impacto y la migración. Usar `patch` para correcciones, `minor` para funciones compatibles y `major` para incompatibilidades. Incluir el archivo generado en el PR. El grupo fijo adopta el mayor incremento solicitado.

Al integrar el changeset en `main`, GitHub Actions ejecuta Changesets y adjunta `versions.patch` si hay cambios. Desde el mismo SHA, crear una rama limpia y revisar el parche. Aplicar con `git apply --check versions.patch` y luego `git apply --index versions.patch`. También se puede regenerar el cambio con `pnpm release:version` en esa rama. Revisar las cuatro versiones, las referencias internas, el lockfile y las notas antes de abrir el PR. Tras integrarlo, repetir el ensayo y la aprobación manual.
