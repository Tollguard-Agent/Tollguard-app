# M07 · Modelo A en Simnet

[Replay Guard G1](contracts/replay-guard.clar) conserva los consumos de [Settlement V1](contracts/settlement-v1.clar) y [Settlement V2](contracts/settlement-v2.clar). Cambiar de escritor conserva la historia y permite ejecutar una oferta pendiente en su contrato original. V2 es una segunda implementación de ensayo con la misma ABI y otra versión firmada. El emisor selecciona el destino cuando crea la oferta.

**Solo Simnet.** Las direcciones del consejo, guardián y despliegue corresponden a claves públicas de prueba conocidas. G1 exige el desplegador local. Antes de preparar un despliegue se deben sustituir la configuración de prueba y el dominio, verificar los custodios y revisar los hashes. Nunca financiar estas direcciones ni publicar los contratos auxiliares.

## Reproducción

Desde la raíz con Clarinet 3.7.0, Node 24 y las dependencias del monorepo instaladas, ejecutar `pnpm contracts`. El comando comprueba los contratos originales con `clarinet check -d`, compila el protocolo, ejecuta [la matriz](../scripts/simnet.mjs) y coteja la serialización TypeScript–Clarity. Para abrir el proyecto original usar `cd contracts` y `clarinet console -d`. Conservar el [plan local](deployments/default.simnet-plan.yaml) que carga un token de prueba en el principal esperado por el protocolo.

El [manifiesto](simnet.json) fija fuentes, red simulada, actores, emisores, generaciones y hashes. El control falla si cambian. Tras revisar los cambios y compilar el protocolo, regenerarlo deliberadamente con `node scripts/simnet.mjs --write-manifest` y revisar el diff. Los hashes de las copias de prueba son distintos de los originales.

## Liquidación

1. El pagador llama a `settle(q, signature)` con la [tupla del SDK](../packages/protocol/src/index.ts) y la firma RSV del emisor sobre Q. El contrato exige cuenta directa, sponsor efectivo, red, activo, destino, versión, G1, monto y términos válidos. Q es SHA-256 de la serialización de consenso. El emisor se identifica por el hash de su clave pública comprimida.
2. G1 usa `contract-caller` como escritor. Verifica el dominio, la generación, el emisor, el estado y los límites de altura. Inserta una sola vez K = (operador, comercio, payId), con Q, escritor, generación y altura. El pagador y el sponsor no forman parte de K.
3. Settlement llama al token con el pagador como origen y Q como memo. Un error del guard, del token o una respuesta `(ok false)` del token aborta la operación. El observador de M08 deberá correlacionar consumo, transferencia y estado canónico antes de autorizar la entrega.
4. Consultar `get-consumption(key)`, `get-status`, `get-writer(writer, generation)`, `issuer-blocked(issuer)` y `check-writer(writer, generation, issuer, expiry)`. Las lecturas históricas siguen disponibles tras una pausa o un sellado.

El servidor controla la caducidad UTC de admisión. La ejecución usa altura de Stacks con inicio inclusivo A y límite exclusivo E. Se exige E ≤ retiro R y altura < R. El límite de 24 bloques desde emisión y el margen de patrocinio se aplican fuera del contrato. El guard confía en escritores revisados. Un contrato arbitrario aprobado por el consejo podría registrar un consumo sin efectuar la transferencia.

## Administración y recuperación

Las operaciones administrativas salvo pausa necesitan dos aprobaciones directas de tres miembros. Son dos llamadas de Clarity independientes con los mismos argumentos y revisión, cada una firmada por un miembro distinto. La primera devuelve `(ok false)` y la segunda `(ok true)`. Consultar el estado final. El voto vence al alcanzar 24 bloques. Cada cambio ejecutado o pausa invalida los votos pendientes al incrementar la revisión.

| Operación | Efecto |
|---|---|
| `schedule(rev, writer, generation, issuer, activation, retirement)` | Habilitación única por escritor y generación. Al alcanzar el quórum deben faltar al menos 12 bloques para la activación. |
| `retire(rev, writer, generation, height)` | Adelanta el retiro. Con altura cero revoca inmediatamente al completar el quórum. Una generación registrada nunca se vuelve a programar. |
| `pause()` | El guardián detiene consumos inmediatamente. Conserva historial y vencimientos. |
| `resume(rev)` | El consejo reabre el guard mientras continúe sin sellar. |
| `revoke-issuer(rev, issuer)` | Bloqueo permanente del emisor en todas sus generaciones. |
| `seal(rev, target)` | Solo en pausa. Cierra las escrituras y fija un único sucesor de forma irreversible. Reservado para la sucesión aislada. |

**Rotación programada.** Registrar el nuevo escritor o clave con generación nueva. Esperar activación y confirmaciones administrativas. Cambiar la emisión, mantener la ruta antigua y fijar su retiro después de cubrir todos los E pendientes. El consejo puede acortar la ventana en emergencia. El guard desconoce las ofertas privadas pendientes, por lo que el operador debe comprobar sus vencimientos.

**Rollback.** Detener nuevas ofertas V2. Si V1 sigue habilitada, usarla para las compras nuevas. Si se retiró, autorizar una generación diferente y obtener nuevas firmas. No modificar ofertas en curso ni borrar K. Ante un compromiso, pausar y revocar antes de reanudar. Leer el historial para conciliar los pagos incluidos antes de la intervención.

**Sucesión excepcional.** La matriz crea una copia temporal G2 con [lectura previa obligatoria](fixtures/predecessor.clar). G2 exige que G1 lo identifique como sucesor y comparte el dominio. Verifica también los emisores bloqueados en G1. La [inyección de fallo](fixtures/history.clar) prueba que una lectura fallida no habilita otra escritura. El ensayo abarca un solo salto. Tras sellar G1 toda recuperación debe avanzar sobre G2.

## Costes y alcance

[Resultados reproducibles](../evidence/m1/m07-simnet.log) con Clarity 3 y epoch 3.1. Los límites se leen de Clarinet. El umbral local de regresión se fijó en menos de 5 % por dimensión y llamada medida, sujeto a revisión antes de testnet.

| Operación | Runtime | Lecturas | Bytes leídos | Escrituras | Bytes escritos |
|---|---:|---:|---:|---:|---:|
| Pago V1 sobre G1 | 370932 | 21 | 10706 | 3 | 285 |
| Pago V2 sobre G1 | 377529 | 21 | 10706 | 3 | 285 |
| Pago V2 sobre G2 con consulta histórica | 416610 | 39 | 31989 | 3 | 290 |

La consola local no expone un sponsor configurable. Se prueba que ambos originales rechazan la ausencia de [tx-sponsor?](https://docs.stacks.co/reference/clarity/keywords). Para los ensayos de éxito, una copia temporal sustituye únicamente esa lectura por un principal fijo. El [token simulado](fixtures/sbtc-token.clar) usa transferencias fungibles reales de la VM y fallos inducidos. Los costes corresponden a este entorno y no permiten calcular la comisión final en STX.

Se firman transacciones completas fuera de línea con Stacks.js y se rechaza una postcondición alterada en el verificador. Los txIds registrados son locales. Falta ejecutar una transacción patrocinada nativa con el token real y comprobar una reversión por postcondición en un nodo. La [integración local de M08](../docs/strict-http.md) cubre SDK, patrocinador, observador y entrega.
