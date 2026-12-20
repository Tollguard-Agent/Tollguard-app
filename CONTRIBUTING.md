# Contribuir a Tollguard

Usar una rama de trabajo y un PR con alcance, riesgos, pasos para verificar y pruebas de regresión. Las contribuciones propias se presentan bajo Apache-2.0. Declarar código de terceros y preservar sus avisos. No incluir secretos, wallets reales, bases de datos ni copias del tráfico. Para vulnerabilidades consultar [SECURITY.md](SECURITY.md).

Instalar con Node 24, pnpm 10.14.0 y el lockfile. Usar Clarinet 4.3.0, Docker y OpenSSL. Ejecutar los controles de [M11](docs/M11-release.md). Si cambia la interfaz pública, ejecutar `pnpm changeset add` y describir el impacto en compradores y comercios. El responsable de la release ejecuta `pnpm changeset version` una vez y revisa versiones, lockfile y changelogs antes de empaquetar. Evitar cambios independientes de versión dentro del grupo fijo.
