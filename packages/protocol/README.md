# @tollguard/protocol · M01

Paquete de protocolo para verificar la viabilidad del perfil v1 de [Tollguard](https://github.com/zzzbedream/Tollguard-app/blob/main/docs/architecture/01-protocol.md). Los únicos accesos externos previstos son las lecturas opcionales de la fuente del token. Las pruebas generan claves efímeras, usan identidades ficticias y nunca difunden transacciones.

| Entrada | Garantía local | Requisito de integración |
|---|---|---|
| `quoteTuple`, `commitment` | Serialización Clarity y Q sobre términos tipados de testnet. Los IDs y resúmenes son hex minúsculo de 32 bytes. | El servidor deriva recurso y solicitud de la ruta y busca la configuración autorizada del comercio. |
| `paymentOption`, `checkOffer` | Comparación con una oferta autorizada completa y vigente. Strict verifica firma recuperable RSV sobre Q y el hash de la clave pública comprimida. | Reconstruir los términos desde fuentes de confianza. Fijar emisor y despliegue por manifiesto. El identificador de red del ejemplo es experimental. |
| `unsignedPayment`, `verifyPaymentBytes` | Llamada patrocinada de origen individual con postcondición exacta. Al verificar, reconstruir todos los bytes, comprobar firmas y política del sponsor. | Wallet de firma sin transmisión. Guardar autorización original y comprobar su continuidad. Usar datos persistidos del intento. El txId no acredita inclusión. |
| `signGet`, `verifyGet` | Perfil Ed25519 de RFC 9421, URI y campos firmados, prueba por petición de 60 s y tolerancia de 5 s. El nonce se reclama tras verificar. | Recibir únicamente GET sin cuerpo, rechazar campos duplicados antes de normalizar, derivar URL pública de configuración, contrastar compra y comercio y reservar nonce en almacenamiento compartido. |

## Reproducción desde la raíz

- `pnpm test` compila y prueba firma de origen, sponsor, términos y transporte. El proxy Node de loopback representa el salto tras terminar TLS. Las etiquetas Managed y BYOS se ejercitan con firmantes locales independientes. Los servicios y presupuestos de M04 están pendientes.
- `pnpm contracts` compara bytes y Q de [dos vectores fijos](https://github.com/zzzbedream/Tollguard-app/blob/main/packages/protocol/test/fixture.mjs) entre Stacks.js y Clarinet. El destino Strict es de prueba. La ejecución de Settlement corresponde a M07.
- `pnpm check:testnet` requiere curl y red. Consulta el identificador de red y la [fuente pública del token](https://api.testnet.hiro.so/v2/contracts/source/SN3VMHXEN64ZZF71JQ5VESXDWTR301XTTXGF4J8F1/sbtc-token). Valida hash y tipo del memo. Ante cambios, detener la prueba y revisar contra la [referencia de Stacks](https://docs.stacks.co/learn/network-fundamentals/mainnet-and-testnets.md) antes de actualizar el manifiesto.

La transferencia usa el activo líquido `sbtc-token`. La función `get-balance` de la fuente verificada suma también `sbtc-token-locked`. Para M04 consultar el saldo transferible específico y probar una wallet con saldo total suficiente y saldo líquido insuficiente.

Los resultados se registran en [evidencia local](https://github.com/zzzbedream/Tollguard-app/blob/main/evidence/m1/README.md). Quedan pendientes la interoperabilidad con clientes independientes, las pruebas con nginx y Cloudflare y los pagos públicos.
