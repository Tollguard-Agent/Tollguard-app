# Tollguard

Tollguard se desarrolla desde cero en este monorepo para cobrar acceso a recursos HTTP con sBTC en Stacks. M1 está en desarrollo. El facilitador local guarda ofertas en PostgreSQL. El simulador en memoria se usa en pruebas. Standard y [Strict](docs/strict-http.md) admiten órdenes de patrocinio Managed y BYOS con configuración explícita. La difusión de prueba pública está desactivada por defecto. El [observador](apps/worker/README.md) verifica pagos y habilita la entrega inmediata o por reanudación.

[Fase cero · Arquitectura abierta y servicio administrado](docs/architecture/README.md) · [06 · Implementación M1](docs/architecture/06-implementation.md) · [Plan y responsables](docs/M1.md) · [Nombre y redirección](MIGRATION.md) · [Dependencias](docs/OSS.md) · [Evidencias](evidence/m1/README.md)

**Arquitectura elegida para M1** · El [Modelo A](docs/architecture/02-contracts.md) permite sustituir Settlement y conservar el historial en un Replay Guard compartido. El [ensayo M07](contracts/README.md) cubre el cambio de versión, rotación y rollback en Simnet.

| Carpeta | Responsabilidad |
|---|---|
| `contracts/` | Replay Guard G1, Settlement V1 y V2, simulación de sucesión y mediciones de coste. |
| [packages/protocol](packages/protocol/README.md) | Términos Clarity, firma HTTP y transacciones patrocinadas locales. |
| [packages/sdk](packages/sdk/README.md) | SDK comprador para Node, wallet de solo firma, claves por compra y recuperación con SQLite. |
| `packages/express/`, `packages/hono/` | [Cobro HTTP Standard](docs/standard-http.md), estado y entrega única con x402 v2. |
| [packages/storage](packages/storage/README.md) | PostgreSQL local, migraciones y aislamiento por comercio. |
| [packages/sponsorship](packages/sponsorship/README.md) | Validación de pagos, lecturas de testnet y conexión mTLS al titular. |
| `apps/api/` | Facilitador interno con ofertas Standard, admisión y consulta autenticada. |
| `apps/signer/` | Autoridad de firma aislada con control local de STX y nonce. |
| `apps/worker/` | Coordinación de intentos, difusión, recuperación y observación canónica. |
| [apps/sandbox](apps/sandbox/README.md) | Agent Pass en Stacks testnet con patrocinio administrado y [evidencias de M14](evidence/m14/README.md). |
| `apps/dashboard/` | Historial de testnet, consulta privada mediante el SDK y exportación JSON. |
| `infra/` | Diseño de entornos y pruebas de infraestructura. |

## M1 · Testnet y distribución

[Release 0.1.2](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.2) · [Matriz de cumplimiento](docs/M1.md) · [Propuesta MCP](docs/architecture/07-buyer-mcp.md)

[Guía por rol](docs/integracion.md) · [Dashboard](apps/dashboard/README.md) · [Distribución](docs/M11-release.md) · [Licencia Apache-2.0](LICENSE) · [Seguridad](SECURITY.md) · [Contribuir](CONTRIBUTING.md)

Ejecutar `pnpm dashboard` para ver las cuatro compras del piloto en testnet. La consulta privada se conecta al SDK del agente. No se requiere credencial del comprador para la demostración.

## Desarrollo

Usar Node.js 24, pnpm 10.14.0 y Clarinet 4.3.0. Desde la raíz ejecutar:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check:brand
pnpm test
pnpm contracts
pnpm test:db
pnpm inventory
pnpm start
```

`pnpm test` compila y ejecuta la suite sin base. `pnpm test:db` requiere Docker y deja la base activa. Para reiniciar el entorno usar `pnpm db:up`. Con la API activa, consultar `http://127.0.0.1:3000/health`. Las rutas de [ofertas y estado](packages/storage/README.md) exigen permisos del backend. La consulta pública del comprador se integrará mediante el adaptador del comercio.

El vector público de Devnet es exclusivo de simulación. Nunca usarlo en una red pública. Mantener secretos y material de firma fuera del repositorio, los artefactos y el navegador del dashboard.
