# Seguridad de Tollguard

M1 es una candidata experimental para Stacks testnet. No usar claves, activos ni servicios de producción. Las correcciones se preparan sobre la rama principal.

## Reporte privado

Usar la pestaña Security del repositorio y la opción de reporte privado si está habilitada. Si no aparece, solicitar al mantenedor un canal privado por un medio ya verificado antes de enviar detalles técnicos. No abrir un issue público con la reproducción. Antes de la release, verificar que el canal esté habilitado y atendido.

Indicar versión o commit, componente, impacto, pasos mínimos con datos sintéticos, resultado esperado y observado. Omitir claves, archivos SQLite, tokens, firmas, certificados, cookies, adjuntos con secretos y trazas HTTP completas. Sustituir identificadores privados por valores ficticios.

## Respuesta del operador

- Ante exposición de una credencial, revocarla y rotarla. Contener la ruta y preservar solo evidencia depurada. No reutilizar una wallet comprometida.
- Ante duda de transmisión, conciliar el txId y nonce del intento original. No reenviar ni conceder otra ejecución de un recurso incierto.
- Si una caché devuelve contenido protegido, suspender la ruta, purgar la caché afectada y repetir las pruebas con un segundo cliente antes de reabrir.
- Coordinar la corrección, revisar las versiones afectadas y publicar un aviso cuando sea seguro.

[Controles y riesgos](docs/architecture/04-security.md) · [Restauración](docs/M10-independencia.md)
