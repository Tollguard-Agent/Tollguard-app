# De StacksAgent a Tollguard

Tollguard se construye desde cero en `Tollguard-Agent/Tollguard-app`. El equipo definirá la primera versión del SDK, la API y los contratos Clarity sin importar código previo. El desarrollo puede avanzar mientras se resuelve la redirección de M1.

## Redirección contractual · Lucas

1. El [repositorio histórico](https://github.com/zzzbedream/stacksagent-pay/tree/f62caede21884a8eb3211b6b21ca591f64b586ef) ya está identificado. Tratar `zzzbedream/stacksagent-pay` como candidato principal a la redirección hacia `zzzbedream/tollguard`. Confirmar con Lucas antes de ocupar el destino.
2. Si se confirma la ruta histórica, renombrar ese repositorio en GitHub, preservar su historial y preparar una PR para incorporar el árbol nuevo sin arrastrar dependencias del anterior. Revisar archivos residuales, integraciones y permisos antes de publicar. Mantener el repositorio de trabajo separado hasta acordar el traslado.
3. Verificar la URL acordada con `curl -IL` y comprobar que `git ls-remote` resuelve el mismo SHA en ambas rutas. Adjuntar resultados a la release. Mantener libre el nombre anterior.

## Marca y distribución · Cristian

- Usar Tollguard y el scope `@tollguard-stacks` desde la primera versión. Actualizar origin, enlaces e integraciones cuando Lucas confirme el destino.
- Ejecutar `pnpm check:brand` en local y CI. El control revisa archivos de texto del repositorio, incluidos los nuevos sin seguimiento. Este documento es la única excepción.
- Verificar por separado los tarballs, los metadatos npm, la documentación publicada y el dashboard.

[Guía de GitHub para renombrar repositorios](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository)
