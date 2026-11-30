# ShipNow API · Pre-entrega 5

**ShipNow** es una API REST para una plataforma de logística, desarrollada desde cero con Node.js,
Express y MongoDB para el curso Programación Backend III de Coderhouse.

Esta entrega incorpora la **documentación con Swagger / OpenAPI**: una página interactiva en
`/api/docs` desde la que se puede consultar y probar cada endpoint, con schemas reutilizables y los
errores reales que devuelve la API.

Se construye sobre la [pre-entrega 4](https://github.com/mcornejov/coderhouse-backend3-preentrega4)
(logging con Winston), la [pre-entrega 3](https://github.com/mcornejov/coderhouse-backend3-preentrega3)
(manejo centralizado de errores), la
[pre-entrega 2](https://github.com/mcornejov/coderhouse-backend3-preentrega2) (mocks, pedidos y
entregas) y la [pre-entrega 1](https://github.com/mcornejov/coderhouse-backend3-preentrega1) (capas,
configuración de entorno y constantes).

## Contenido

- [Cómo correr el proyecto](#cómo-correr-el-proyecto)
- [Documentación con Swagger](#documentación-con-swagger)
- [Cómo probar los endpoints desde Swagger](#cómo-probar-los-endpoints-desde-swagger)
- [Logging](#logging)
- [Manejo de errores](#manejo-de-errores)
- [Arquitectura por capas](#arquitectura-por-capas)
- [Tests](#tests)

## Cómo correr el proyecto

Requisitos: Node.js 20.19 o superior y una base MongoDB (local o Atlas). Si no tienes MongoDB
instalado, puedes levantar uno en un contenedor:
`docker run -d --name shipnow-mongo -p 27017:27017 docker.io/library/mongo:8`.

```bash
git clone https://github.com/mcornejov/coderhouse-backend3-preentrega5.git
cd coderhouse-backend3-preentrega5

pnpm install          # también funciona con: npm install
cp .env.example .env  # y ajusta los valores si hace falta
pnpm start            # o: npm start
```

El servidor queda en `http://localhost:8080` (o el puerto definido en `PORT`). `pnpm dev` lo reinicia
al guardar cambios y `pnpm test` ejecuta los tests.

### Variables de entorno

Las tres son obligatorias. [`.env.example`](.env.example) trae valores de uso local, sin credenciales.

| Variable | Descripción | Ejemplo |
|---|---|---|
| `PORT` | Puerto del servidor HTTP (entero entre 1 y 65535) | `8080` |
| `MONGODB_URI` | Cadena de conexión a MongoDB (`mongodb://` o `mongodb+srv://`) | `mongodb://127.0.0.1:27017/shipnow` |
| `NODE_ENV` | `development`, `test` o `production` | `development` |

[`src/config/env.config.js`](src/config/env.config.js) es el único archivo que lee `process.env`: carga
`.env`, valida las variables y exporta un objeto `config` congelado. Si falta una variable o tiene un
valor inválido, la aplicación informa qué corregir, no arranca y termina con código de salida 1.

## Documentación con Swagger

### Cómo acceder

Con el servidor levantado (`pnpm start`):

| Ruta | Qué entrega |
|---|---|
| <http://localhost:8080/api/docs> | **Swagger UI**: la documentación interactiva, con el botón *Try it out* para ejecutar cada endpoint |
| <http://localhost:8080/api/docs.json> | La misma especificación OpenAPI 3 en JSON, para importarla en otras herramientas |

Conviene abrirla con `localhost` y no con `127.0.0.1`: las pruebas de *Try it out* se envían al
servidor que declara la documentación, `http://localhost:<PORT>`.

### Qué está documentado

Los 27 endpoints de la API, agrupados por módulo (tag):

| Tag | Endpoints |
|---|---|
| **Users** | `GET /api/users` · `POST /api/users` · `GET`, `PUT` y `DELETE /api/users/{uid}` |
| **Orders** | `GET /api/orders` · `POST /api/orders` · `GET /api/orders/{oid}` · `PATCH /api/orders/{oid}/status` |
| **Deliveries** | `GET /api/deliveries` · `POST /api/deliveries` · `GET /api/deliveries/{did}` |
| **Products** | `GET /api/products` · `POST /api/products` · `GET`, `PUT` y `DELETE /api/products/{pid}` |
| **Mocks** | `GET /api/mocks/users`, `/drivers`, `/orders`, `/deliveries`, `/mockingusers` y `/mockingorders` · `POST /api/mocks/seed` · `POST /api/mocks/generateData` |
| **Logger** | `GET /loggerTest`, descrito como herramienta de validación y no como funcionalidad de negocio |
| **General** | `GET /` (bienvenida) |

Cada endpoint indica método, ruta, descripción, parámetros de ruta y de consulta, cuerpo esperado,
respuesta exitosa y cada respuesta de error con el código que la API devuelve de verdad. La
descripción general agrega los errores comunes a todos (ruta inexistente, JSON inválido, cuerpo
demasiado grande). La API no tiene autenticación, así que no se documenta ningún error 401.

### Schemas reutilizables

Están en `components` y los endpoints los referencian con `$ref` en vez de repetirlos:

| Para | Schemas |
|---|---|
| Usuario | `User`, `UserInput`, `UserUpdate`, `UserSummary` |
| Pedido e item | `Order`, `OrderItem`, `OrderInput`, `OrderStatusUpdate`, `OrderSummary` |
| Entrega | `Delivery`, `DeliveryInput` |
| Producto | `Product`, `ProductInput`, `ProductUpdate` |
| Datos de prueba | `MockUser`, `MockOrder`, `MockDelivery`, `MockAmounts`, `MockLoadSummary` |
| Respuesta exitosa | `SuccessResponse` (`{ status, payload }`) y `MessageResponse` (`{ status, message }`) |
| Respuesta de error | `ErrorResponse` (`{ status, error, message }`) |

También son reutilizables los parámetros de ruta (`UserId`, `OrderId`, …), los valores permitidos
(`UserRole`, `OrderStatus`, `DeliveryStatus`, `Priority`) y un ejemplo por cada uno de los 26 códigos
del diccionario de errores.

### Cómo está organizada

La configuración de Swagger está separada de las rutas: los routers no contienen documentación y
[`src/app.js`](src/app.js) solo monta lo que el módulo de documentación exporta.

| Archivo | Contenido |
|---|---|
| [`src/docs/swagger.config.js`](src/docs/swagger.config.js) | Información general (nombre, versión, descripción y propósito, servidor local), tags y armado de la especificación con `swagger-jsdoc` |
| [`src/docs/schemas.yaml`](src/docs/schemas.yaml) | Schemas, parámetros, respuestas y ejemplos de error reutilizables |
| `src/docs/users.yaml`, `orders.yaml`, `deliveries.yaml`, `products.yaml`, `mocks.yaml`, `logger.yaml`, `general.yaml` | Los endpoints de cada módulo |

La interfaz se sirve con `swagger-ui-express`. La versión que muestra es la de `package.json` y el
servidor local usa el puerto de `PORT`.

### La documentación refleja la API real

Una documentación desactualizada confunde más de lo que ayuda, así que
[`tests/docs.api.test.js`](tests/docs.api.test.js) la compara con la API en cada ejecución:

- La especificación es OpenAPI 3 válida y todas sus referencias existen.
- Las rutas documentadas son exactamente las que declaran los routers: ni falta ni sobra ninguna.
- Cada ejemplo de error usa un código del diccionario ([`src/errors/dictionary.js`](src/errors/dictionary.js))
  y está bajo el mismo status HTTP con que ese error se responde.
- Las respuestas reales, exitosas y de error, se validan contra el schema documentado para su
  endpoint y su status, y los modelos no devuelven campos sin documentar.

Con `NODE_ENV=production` el router de datos de prueba no se monta; por eso, en ese entorno el tag
**Mocks** y sus rutas tampoco aparecen en la documentación.

## Cómo probar los endpoints desde Swagger

En <http://localhost:8080/api/docs>, cada endpoint se despliega con un clic; *Try it out* habilita
sus campos y *Execute* envía la petición y muestra el status y la respuesta. Un recorrido que pasa
por los módulos principales, sobre una base de datos vacía:

1. **Mocks → `POST /api/mocks/seed`** con `qty` = `10`. Responde `201` con
   `{ "insertados": 10, "coleccion": "users" }`: 7 clientes y 3 repartidores.
2. **Users → `GET /api/users`** con `role` = `user` y luego con `role` = `driver`. Copia el `_id` de
   un cliente y el de un repartidor.
3. **Orders → `POST /api/orders`**: reemplaza `customer` en el cuerpo de ejemplo por el `_id` del
   cliente. Responde `201` con el pedido en estado `created` y su `total` calculado. Copia su `_id`.
4. **Deliveries → `POST /api/deliveries`** con el `_id` del pedido en `order` y el del repartidor en
   `driver`. Responde `201`: la entrega queda `assigned` y el pedido también.
5. **Orders → `PATCH /api/orders/{oid}/status`** con `{ "status": "picked_up" }`. Responde `200`.

Para ver los errores documentados, sobre los mismos datos:

| Prueba | Respuesta |
|---|---|
| `PATCH /api/orders/{oid}/status` con `{ "status": "on_the_way" }` | `400 INVALID_ORDER_STATUS` |
| El mismo endpoint con `{ "status": "delivered" }` (el pedido está `picked_up`) | `409 INVALID_STATUS_TRANSITION` |
| `POST /api/deliveries` otra vez con el mismo pedido | `409 DELIVERY_ALREADY_ASSIGNED` |
| `GET /api/orders/{oid}` con `665f4d0a8f9a1b001234abcd` | `404 ORDER_NOT_FOUND` |
| `GET /api/orders/{oid}` con `abc` | `400 INVALID_ID` |
| `POST /api/mocks/seed` con `qty` = `-5` | `400 INVALID_MOCK_AMOUNT` |
| `DELETE /api/users/{uid}` con el `_id` del cliente | `409 USER_HAS_RELATED_DATA` |

**Logger → `GET /loggerTest`** responde `200` y deja un mensaje por nivel en la consola del servidor.

## Logging

El proyecto registra sus eventos con Winston ([`src/config/logger.config.js`](src/config/logger.config.js)),
con el formato `2026-11-30 07:26:07 [info]    mensaje`:

| Nivel | Qué registra |
|---|---|
| `debug` | Detalle de desarrollo (vistas previas de datos de prueba) |
| `http` | Una línea por petición: método, ruta, status y duración |
| `info` | Arranque, conexión a MongoDB, pedidos, entregas, usuarios y cargas de datos de prueba |
| `warning` | Errores esperados (4xx) |
| `error` | Errores del servidor (5xx) con su traza; conexión a MongoDB perdida |
| `fatal` | Fallas que impiden arrancar: configuración inválida, MongoDB inaccesible, puerto ocupado |

En desarrollo se registra desde `debug` y en producción desde `info`. Los niveles `error` y `fatal`
se guardan además en `logs/error-AAAA-MM-DD.log` (un archivo por día, 14 días), con el enlace
`logs/error.log` al del día; la carpeta `logs/` está ignorada en Git. Abrir la documentación también
deja sus líneas `http` en desarrollo. El detalle está en el
[README de la pre-entrega 4](https://github.com/mcornejov/coderhouse-backend3-preentrega4#logging).

## Manejo de errores

Todo error responde con la misma estructura y el status HTTP que corresponde:

```json
{ "status": "error", "error": "ORDER_NOT_FOUND", "message": "No se encontró el pedido solicitado" }
```

Los services lanzan un `AppError` creado a partir del diccionario de
[`src/errors/dictionary.js`](src/errors/dictionary.js) y el middleware global es el único que arma
la respuesta y registra el error. Con `NODE_ENV=development` la respuesta agrega `details`. La
documentación de Swagger toma sus ejemplos de error de ese mismo diccionario.

## Arquitectura por capas

```text
Petición HTTP → Router → Controller → Service → Repository → Model → MongoDB
```

El router asocia rutas con métodos del controller; el controller toma los datos de la petición y
delega; el service valida y aplica las reglas de negocio; el repository es la única capa que usa los
modelos. Además: `src/config/` (entorno, conexión y logger), `src/constants/`, `src/docs/`
(documentación), `src/errors/`, `src/middlewares/`, `src/mocks/` y `src/utils/`.

[`tests/architecture.test.js`](tests/architecture.test.js) lee el código fuente y falla si un
controller importa un repository, si un service usa `req` o `res`, si la documentación se mezcla
con los routers o si aparece una llamada a `console`.

## Tests

```bash
pnpm test                              # o: npm test
pnpm exec mocha tests/docs.api.test.js # un solo archivo (con npm: npx mocha ...)
```

No hace falta tener MongoDB instalado ni un archivo `.env`: la suite levanta una base en memoria con
`mongodb-memory-server` (la primera ejecución descarga el binario de MongoDB) y define sus propias
variables de entorno. Tampoco escribe en la carpeta `logs/` del proyecto.

[`tests/docs.api.test.js`](tests/docs.api.test.js) cubre la documentación: que `/api/docs` y
`/api/docs.json` respondan, y las comprobaciones de la sección
[La documentación refleja la API real](#la-documentación-refleja-la-api-real). El resto de los
archivos cubre configuración, logging, errores, productos, usuarios, pedidos, entregas, mocks y las
reglas de dependencia entre capas.
