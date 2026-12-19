# Evidencia M1

## Verificación local preliminar

- [SDK, API, Express y Hono](tests.log) · `pnpm test`.
- [Clarinet y Simnet](simnet.log) · `pnpm contracts`.
- [Inventario para Andrea](../../docs/OSS.md) · `pnpm inventory`.

## Adjuntos requeridos antes de cerrar

- [ ] Tag, SHA y release pública.
- [ ] URL de origen acordada y redirección verificada, o excepción aprobada por escrito.
- [ ] Salida de `pnpm check:brand` y revisión de paquetes publicados, documentación y dashboard.
- [ ] Enlaces npm con versión y pruebas de instalación limpia.
- [ ] Direcciones e IDs de contratos y enlaces al explorador público de testnet.
- [ ] TxId de pago sBTC firmado por el pagador, enlace y evento de transferencia.
- [ ] Runs de GitHub Actions y artefactos del mismo SHA.
- [ ] Docker Compose, nginx y reglas Cloudflare junto a salidas de caché, replay y fallas.
- [ ] Video corto que muestre 402, firma del pagador, estado, 200, rechazo del reenvío y explorador.
- [ ] Inventario OSS regenerado con el lockfile final y avisos de licencia revisados.

Cada evidencia externa debe incluir fecha UTC, red, versión, comando reproducible y resultado. Eliminar credenciales, cookies, tokens y firmas reutilizables.
