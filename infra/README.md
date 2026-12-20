# Infraestructura propuesta para M1

El [ensayo M10](../evidence/m1/m10/README.md) usó un túnel temporal de Cloudflare ya retirado. Separar el sitio público del tráfico de pruebas de la API.

| Componente | Alcance | Comprobación |
|---|---|---|
| GitHub | PR, CI sin secretos de firma, artefactos por SHA y release etiquetada | Ejecutar M1 en la rama de integración y enlazar el run |
| AWS Amplify Gen 3 | Preview de dashboard y documentación en el proyecto `tollguard-dev`, región seleccionada `us-east-2` | Comprobar disponibilidad y plan antes de crear recursos. Promover únicamente tras validar preview |
| Cloudflare | Lucas habilita dominio y subdominio de pruebas. Aplicar bypass de caché en rutas de pago, estado y recursos protegidos | Conservar reglas exportadas, cabeceras y contador del origen |
| nginx + Docker | Proxy local frente a Express y Hono, caché activada en ruta de control | Guardar compose, configuración, versiones, solicitudes, estados y logs |

## Matriz de validación

1. Probar el mismo recurso por origen directo, nginx y Cloudflare, tanto en Express como en Hono. Una ruta pública de control debe producir un HIT para verificar que la caché funciona.
2. Solicitar sin pago (402), con pago válido (200), con la misma prueba (409) y desde otro cliente sin credenciales (402). Comprobar ausencia de contenido pagado en los errores y una sola entrega en origen.
3. Registrar `Cache-Control`, `Vary`, `Age`, `CF-Cache-Status`, identificador de petición y contador de entregas. No depender de Vary por sí solo. Fallar si hay un HIT en una ruta protegida. Ocultar firmas y tokens.
4. Repetir en paralelo desde dos instancias y tras reiniciar el servicio. Inyectar timeout del nodo, desconexión tras el broadcast, caída del almacenamiento y fallo del sponsor. Ante incertidumbre, consultar el txId antes de reenviar. Nunca entregar sin verificación.
5. Guardar resultados por adaptador, proxy, escenario, fecha y SHA. Registrar la limpieza de recursos de prueba.
