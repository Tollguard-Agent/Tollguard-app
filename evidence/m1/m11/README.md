# M11 · Verificación local

Candidata 0.1.0 del 20 de diciembre de 2026. Base de trabajo f368817 con cambios locales de M11. No corresponde a un tag publicado.

| Verificación | Resultado |
| --- | --- |
| Node 24.22.1 y pnpm 10.14.0 | 51 pruebas unitarias y 59 de integración aprobadas sin omisiones |
| Clarinet 4.3.0 | 125 comprobaciones Simnet y coincidencia de los vectores Clarity y TypeScript |
| Distribución | Dos empaquetados consecutivos con el mismo manifiesto. Instalación npm en directorio temporal con scripts deshabilitados, TypeScript estricto y respuestas HTTP 402 en ambos adaptadores |
| Dashboard | Chromium a 390 y 1230 píxeles, filtro de modo, descarga JSON y demo sin conexión. Consulta autenticada del SDK contra los dos middleware en el ensayo de cambio de operador |
| Imagen local | Importación de API, worker y firmante con red deshabilitada, Node 24.24.0 y UID 1000 |
| Inventario | 91 versiones de paquetes npm directas y transitivas, sin clasificaciones pendientes del generador |

[Resultados de pruebas](checks.log) · [Archivos y SHA-256](manifest.json) · [Reproducción y pendientes](../../../docs/M11-release.md)

El historial público usa cuatro pagos previos. No se efectuaron transferencias nuevas. Las huellas reflejan tarballs locales, no acreditan identidad en el registro. Las verificaciones de red pública, CI remoto y entrega de M12 se registrarán por separado.

## Candidata en CI · 24 de diciembre de 2026

Commit [f856c8c](https://github.com/Tollguard-Agent/Tollguard-app/commit/f856c8c16471bf2067ce9f18e17f9144089a2385) de main, con los paquetes en 0.1.3.

| Verificación | Resultado |
| --- | --- |
| [M1](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51688667544) | 136 pruebas unitarias y 60 de integración aprobadas. En Linux se omite la de permisos de Windows, que pasó en el job windows-journal |
| [M1 candidate](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51689437978) | Ejecución manual desde main. Mismas pruebas unitarias y distribución validada. Las 15 huellas de SHA256SUMS coinciden con el artefacto |
| Imagen Docker | Construcción de infra/Dockerfile e importación de API, worker y firmante con red deshabilitada |
| Paquetes | Los cuatro tarballs del artefacto son idénticos byte a byte a los publicados en npm |

[Salida de Docker](docker.log) del segundo run, sin los códigos de color. `docker run` no escribe nada si las importaciones terminan bien. La última línea abre el paso siguiente del job. El artefacto vence el 24 de marzo de 2027.
