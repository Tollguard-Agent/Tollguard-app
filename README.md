# Tollguard

Tollguard se desarrolla desde cero en este monorepo para cobrar acceso a recursos HTTP con sBTC en Stacks. M1 está en desarrollo. La base local usa recibos simulados y memoria por proceso. No acepta fondos ni verifica firmas.

[Fase cero · Arquitectura abierta y servicio administrado](docs/architecture/README.md) · [Plan y responsables](docs/M1.md) · [Nombre y redirección](MIGRATION.md) · [Dependencias](docs/OSS.md) · [Evidencias](evidence/m1/README.md)

**Arquitectura elegida para M1** · El [Modelo A](docs/architecture/02-contracts.md) permite sustituir Settlement y conservar el historial en un Replay Guard compartido. Su implementación está pendiente.

| Carpeta | Responsabilidad |
|---|---|
| `contracts/` | Contratos Clarity y configuración de Clarinet. Prototipo de replay-guard en Simnet. |
| `packages/sdk/` | Reglas comunes de pago, prechequeos, estados y simulador local. |
| `packages/express/`, `packages/hono/` | Middleware de caché. Aún requieren un verificador de pagos. |
| `apps/api/` | API de lectura en Node.js. El proceso arranca sin pagos. |
| `apps/dashboard/` | Alcance previsto para la demo y la consulta de estados. |
| `infra/` | Diseño de entornos y pruebas de infraestructura. |

## Desarrollo

Usar Node.js 24, pnpm 10.14.0 y Clarinet 3.7.0. Desde la raíz ejecutar:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check:brand
pnpm test
pnpm contracts
pnpm inventory
pnpm start
```

`pnpm test` compila antes de ejecutar. Con la API activa, consultar `http://127.0.0.1:3000/health` o `GET /v1/payments/:payId`. Un ID desconocido devuelve 404. La prueba de integración inyecta un registro local para verificar la consulta con datos. La API no expone una ruta para aceptar recibos arbitrarios.

El vector público de Devnet es exclusivo de simulación. Nunca usarlo en una red pública. Mantener secretos y material de firma fuera del repositorio, los artefactos y el navegador del dashboard.
