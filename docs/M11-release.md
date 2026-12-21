# M11 · Distribución de testnet

La [release v0.1.2](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.2) corresponde al commit `642cb9e55e766aa32e8be44357d968a4ba5aa6de`. Pasaron el [CI de main](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50728821197) y la [publicación coordinada con instalación limpia](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50729232774). La evidencia de M11 para 0.1.0 se conserva como antecedente. La versión 0.1.3 incorpora la conciliación y los mensajes de M14.10. Consulta la [release coordinada](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.3) para verificar su disponibilidad. La [guía de integración](integracion.md) explica los roles de agente, comercio, operador y sponsor.

La [guía de publicación](npm-release.md) explica los ensayos, la aprobación y el proceso de actualización de los cuatro paquetes.

## Distribución

| Paquete | Contenido |
| --- | --- |
| [@tollguard-stacks/protocol](https://www.npmjs.com/package/@tollguard-stacks/protocol/v/0.1.3) | Términos, pruebas HTTP y construcción de pagos. Dependencia en ejecución del SDK. |
| [@tollguard-stacks/sdk](https://www.npmjs.com/package/@tollguard-stacks/sdk/v/0.1.3) | Cliente comprador, consulta sin entrega, rutas x402 y backend HTTP. |
| [@tollguard-stacks/express](https://www.npmjs.com/package/@tollguard-stacks/express/v/0.1.3) | Adaptador para Express 5. |
| [@tollguard-stacks/hono](https://www.npmjs.com/package/@tollguard-stacks/hono/v/0.1.3) | Adaptador para Hono 4. |

Changesets mantiene las cuatro versiones juntas. El resto del monorepo sigue privado en npm. El nombre de desarrollo del repositorio se conserva en los metadatos hasta verificar el cambio de nombre. Los titulares aprobaron [Apache-2.0](../LICENSE) para el código, los contratos y la documentación propios. Se conserva el texto completo de la licencia en cada paquete. Las dependencias externas mantienen sus licencias y avisos. El inventario en [Markdown](OSS.md) y [CSV](OSS.csv) se genera desde el árbol instalado del lockfile. El inventario de una imagen base o de un consumidor con otras versiones puede diferir.

## Verificar la versión pública

En un directorio nuevo con Node 24 y un package.json vacío de dependencias, ejecutar

```sh
npm install --ignore-scripts @tollguard-stacks/protocol@0.1.3 @tollguard-stacks/sdk@0.1.3 @tollguard-stacks/express@0.1.3 @tollguard-stacks/hono@0.1.3 express@5 hono@4
node --input-type=module -e "for(const pkg of ['protocol','sdk','sdk/buyer','express','hono']) await import('@tollguard-stacks/'+pkg)"
```

## Reproducir el ensayo local

Usar Node 24, pnpm 10.14.0, Clarinet 4.3.0, OpenSSL y Docker. El consumidor de prueba se instala en una carpeta temporal fuera del workspace. Necesita acceso al registro público o una caché de npm compatible. Ejecutar en una copia limpia.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check:brand
pnpm test
pnpm test:db
pnpm contracts
pnpm release:check
git diff --exit-code -- docs/OSS.md docs/OSS.csv
docker build -f infra/Dockerfile -t tollguard-candidate .
docker run --rm --network=none tollguard-candidate node --input-type=module -e "for(const role of ['api','worker','signer']) await import('./apps/'+role+'/dist/index.js')"
```

El paso de distribución genera la demo, regenera el inventario, empaqueta con pnpm y rechaza dependencias internas sin resolver, nombres anteriores, archivos extra o patrones sensibles. Comprueba declaraciones con TypeScript estricto y NodeNext. Prueba un GET anónimo real en Express y otro en Hono, ambos con 402 y política de caché privada. El ensayo no transmite pagos. El [manifiesto de referencia](../evidence/m1/m11/manifest.json) enumera archivos y huellas. El artefacto recién construido queda en `.cache/release/<versión>/`.

Para probar los tarballs desde otra carpeta con un proyecto npm vacío, definir TG como ruta absoluta al directorio que contiene los cuatro archivos:

```sh
npm install --ignore-scripts "$TG"/*.tgz express@5 hono@4
```

La [imagen](../infra/Dockerfile) compila sin red después de instalar con lockfile. Incluye migraciones y dependencias de producción. Inicia la API por defecto. Para los procesos separados elegir los comandos `node apps/worker/dist/main.js`, `node apps/worker/dist/observe-main.js` y `node apps/signer/dist/main.js`. Aprovisionar los secretos de cada rol fuera de la imagen. Una importación de módulos aislada no certifica un despliegue productivo.

## Controles para el cierre contractual

- [ ] Verificar la redirección del repositorio anterior, nombre canónico y enlaces en paquetes y documentación.
- [x] Publicar las cuatro versiones 0.1.2 e instalar desde el registro público.
- [ ] Revisar el diff, licencias y avisos finales, probar el canal de reporte privado y revisar manualmente logs, capturas y video. No incluir wallets, certificados, firmas ni almacenes.
- [ ] Confirmar [M1](../.github/workflows/m1.yml) en el SHA final. Repetir las pruebas externas afectadas por cambios desde M09 y M10. Comprobar que los artefactos corresponden a la misma revisión.
- [ ] Ejecutar [M1 candidate](../.github/workflows/m1-candidate.yml) manualmente desde main. Verificar SHA256SUMS desde la raíz del artefacto. Ambos workflows tienen solo lectura del repositorio, sin permisos de publicación ni credenciales de firma.
- [ ] Registrar la aceptación del scope npm alternativo y adjuntar el video final.

La evidencia local figura en [M11](../evidence/m1/m11/README.md). Los controles pendientes impiden marcar como terminado el entregable 8.
