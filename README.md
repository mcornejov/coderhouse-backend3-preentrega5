# ShipNow API · Pre-entrega 4

**ShipNow** es una API REST para una plataforma de logística, desarrollada desde cero con Node.js,
Express y MongoDB para el curso Programación Backend III de Coderhouse.

Esta entrega incorpora **logging con Winston**: un logger centralizado con seis niveles, conectado
al middleware global de errores y a las operaciones importantes de la API, con un archivo de errores
que rota por día y un endpoint para probarlo. Reemplaza a todos los `console.log()` del proyecto.

Se construye sobre la [pre-entrega 3](https://github.com/mcornejov/coderhouse-backend3-preentrega3)
(manejo centralizado de errores), la
[pre-entrega 2](https://github.com/mcornejov/coderhouse-backend3-preentrega2) (mocks, pedidos y
entregas) y la [pre-entrega 1](https://github.com/mcornejov/coderhouse-backend3-preentrega1) (capas,
configuración de entorno y constantes).

## Contenido

- [Cómo correr el proyecto](#cómo-correr-el-proyecto)
- [Logging](#logging)
- [Cómo probar el logger](#cómo-probar-el-logger)
- [Manejo de errores](#manejo-de-errores)
- [Datos de prueba (mocks)](#datos-de-prueba-mocks)
- [Arquitectura por capas](#arquitectura-por-capas)
- [Endpoints](#endpoints)
- [Tests](#tests)

## Cómo correr el proyecto

Requisitos: Node.js 20.19 o superior y una base MongoDB (local o Atlas). Si no tienes MongoDB
instalado, puedes levantar uno en un contenedor:
`docker run -d --name shipnow-mongo -p 27017:27017 docker.io/library/mongo:8`.

```bash
git clone https://github.com/mcornejov/coderhouse-backend3-preentrega4.git
cd coderhouse-backend3-preentrega4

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

## Logging

### Herramienta y configuración

Se usa [Winston](https://github.com/winstonjs/winston), con
[winston-daily-rotate-file](https://github.com/winstonjs/winston-daily-rotate-file) para la rotación.

| Archivo | Qué hace |
|---|---|
| [`src/config/logger.config.js`](src/config/logger.config.js) | Configuración única: niveles, formato, salida por consola, salida por archivo y comportamiento según el entorno. Es el único archivo que importa Winston |
| [`src/utils/logger.js`](src/utils/logger.js) | Crea el logger de la aplicación a partir de `NODE_ENV`. El resto del proyecto importa esa instancia: `logger.info('...')`, `logger.warning('...')` |

No queda ningún `console.log()` ni `console.error()` en `src/`: un test lo verifica.

### Niveles

Del más detallado al más grave. Están definidos en [`src/constants/index.js`](src/constants/index.js).

| Nivel | Para qué se usa | Ejemplos en ShipNow |
|---|---|---|
| `debug` | Detalle que solo interesa al desarrollar | Inicio de la conexión a MongoDB, vista previa de datos de prueba |
| `http` | Una línea por petición: método, ruta, status y duración | `GET /api/orders 200 3 ms` |
| `info` | Eventos normales e importantes | Servidor iniciado, conexión establecida, pedido creado, cambio de estado, entrega asignada, usuario registrado, carga de datos de prueba |
| `warning` | Algo esperado que merece atención; la aplicación sigue funcionando | Errores 4xx (pedido no encontrado, cantidad inválida de mocks, ruta inexistente), entregas sin repartidor |
| `error` | Una operación no se pudo completar por una falla del servidor | Errores 5xx con su traza, conexión a MongoDB perdida |
| `fatal` | La aplicación no puede funcionar | Configuración inválida, MongoDB inaccesible al arrancar, puerto ocupado |

Un logger configurado en un nivel registra ese nivel y todos los más graves: con `info` se registran
`info`, `warning`, `error` y `fatal`, pero no `http` ni `debug`. Para Winston el número menor es la
prioridad mayor; por eso `LOG_LEVEL_PRIORITY` va de `fatal: 0` a `debug: 5`. Con la numeración
inversa, el nivel `info` mostraría `debug` y `http` y dejaría fuera `warning`, `error` y `fatal`.

Cada evento es una línea con fecha y hora, nivel y mensaje, igual en la consola y en el archivo
(`2026-11-30 07:26:07 [info]    Conexión a MongoDB establecida`). Un error del servidor agrega en
las líneas siguientes la traza de la falla y, si la hay, la de su causa.

### Comportamiento según el entorno

El entorno se toma de `NODE_ENV`, la misma variable que se valida al arrancar.

| | `development` | `production` | `test` |
|---|---|---|---|
| Nivel mínimo | `debug` (todo) | `info` | `fatal` |
| Consola | Sí, con colores si es una terminal | Sí, sin colores | Solo lo `fatal` |
| Archivo de errores | Sí | Sí | No |

En la consola, `error` y `fatal` salen por la salida de errores (stderr) y el resto por la estándar.
En `test` el logger casi no escribe, para que la salida de la suite quede limpia, pero una falla
`fatal` se muestra siempre: la aplicación nunca termina sin decir por qué.

### Archivos, rotación y Git

Los archivos se guardan en la carpeta `logs/`, dentro del directorio desde el que se inicia la
aplicación (la raíz del proyecto con `pnpm start`).

- **`logs/error-AAAA-MM-DD.log`**: un archivo por día, **solo con `error` y `fatal`**.
- **`logs/error.log`**: enlace al archivo del día, para leerlo siempre con el mismo nombre. En
  Windows el enlace solo se crea con permisos de administrador o con el modo de desarrollador; si no
  aparece, el contenido está en el archivo con fecha.
- **Rotación:** cada día comienza un archivo nuevo y los de más de **14 días** se eliminan solos.
  Si un archivo supera los 10 MB, continúa en `error-AAAA-MM-DD.log.1`, `.2`, etc. La librería
  lleva la cuenta de los archivos en `logs/.error-audit.json`.
- **Git:** [`.gitignore`](.gitignore) ignora `logs/*` y `*.log`. Solo se versiona `logs/.gitkeep`,
  para que la carpeta exista en el repositorio sin su contenido.

Si la carpeta no se puede escribir, el logger lo avisa con un `warning` y sigue registrando en la
consola: una falla del registro no detiene la aplicación.

### Qué se registra

| Evento | Nivel | Dónde |
|---|---|---|
| Servidor iniciado, con puerto y entorno | `info` | `src/server.js` |
| Configuración inválida, MongoDB inaccesible al arrancar, puerto ocupado | `fatal` | `src/server.js` |
| Conexión a MongoDB establecida, perdida o restablecida | `info`, `error`, `info` | `src/config/db.config.js` |
| Cada petición HTTP, también las que el cliente abandona | `http` | `src/middlewares/httpLogger.middleware.js` |
| Error esperado (4xx) | `warning` | `src/middlewares/error.middleware.js` |
| Error del servidor (5xx), con traza | `error` | `src/middlewares/error.middleware.js` |
| Pedido creado, cambio de estado de un pedido | `info` | `src/services/orders.service.js` |
| Entrega asignada | `info` | `src/services/deliveries.service.js` |
| Usuario registrado o eliminado | `info` | `src/services/users.service.js` |
| Carga de datos de prueba; entregas sin repartidor; vista previa | `info`; `warning`; `debug` | `src/services/mocks.service.js` |

Los errores se registran en un solo lugar, el middleware: los services lanzan un `AppError` sin
registrarlo (solo dejan un `warning` cuando deshacen una operación a medio camino). No se registran
contraseñas ni el cuerpo de las peticiones; de un usuario solo quedan su identificador y su rol.

## Cómo probar el logger

Con el servidor levantado con `pnpm start` y `NODE_ENV=development` (el valor de `.env.example`).
Los pasos están pensados para seguirse en orden.

**1. Endpoint de prueba**

```bash
curl http://localhost:8080/loggerTest
```

Responde `{"status":"success","message":"Logs generados correctamente"}` y en la consola del servidor
aparece un mensaje por nivel, más el registro de la propia petición:

```text
2026-11-30 07:26:08 [debug]   Prueba del logger: mensaje de nivel debug
2026-11-30 07:26:08 [http]    Prueba del logger: mensaje de nivel http
2026-11-30 07:26:08 [info]    Prueba del logger: mensaje de nivel info
2026-11-30 07:26:08 [warning] Prueba del logger: mensaje de nivel warning
2026-11-30 07:26:08 [error]   Prueba del logger: mensaje de nivel error
2026-11-30 07:26:08 [fatal]   Prueba del logger: mensaje de nivel fatal
2026-11-30 07:26:08 [http]    GET /loggerTest 200 4 ms
```

Al archivo llegan solo los dos más graves:

```bash
cat logs/error.log    # en Windows, si no existe el enlace: type logs\error-AAAA-MM-DD.log
```

```text
2026-11-30 07:26:08 [error]   Prueba del logger: mensaje de nivel error
2026-11-30 07:26:08 [fatal]   Prueba del logger: mensaje de nivel fatal
```

`/loggerTest` es una herramienta para validar la configuración, no una funcionalidad del negocio.
Está disponible en todos los entornos para poder comprobar qué niveles deja pasar cada uno.

**2. Eventos reales de la API**

```bash
curl "http://localhost:8080/api/mocks/users?qty=2"
curl -X POST "http://localhost:8080/api/mocks/seed?qty=-5"
curl -X POST http://localhost:8080/api/mocks/generateData \
  -H "Content-Type: application/json" -d '{"users": 10, "orders": 6, "deliveries": 5}'
curl http://localhost:8080/api/orders/665f4d0a8f9a1b001234abcd
curl http://localhost:8080/api/noexiste
```

En la consola del servidor, sobre una base de datos vacía:

```text
2026-11-30 07:26:18 [debug]   Datos de prueba: vista previa de 2 usuarios, sin guardar
2026-11-30 07:26:18 [http]    GET /api/mocks/users?qty=2 200 2 ms
2026-11-30 07:26:18 [warning] 400 INVALID_MOCK_AMOUNT en POST /api/mocks/seed?qty=-5: qty debe ser un número entero entre 1 y 100
2026-11-30 07:26:18 [http]    POST /api/mocks/seed?qty=-5 400 1 ms
2026-11-30 07:26:19 [warning] Datos de prueba: 2 de 5 entregas quedaron sin repartidor asignado
2026-11-30 07:26:19 [info]    Datos de prueba cargados: 10 users, 6 orders, 5 deliveries
2026-11-30 07:26:19 [http]    POST /api/mocks/generateData 201 103 ms
2026-11-30 07:26:19 [warning] 404 ORDER_NOT_FOUND en GET /api/orders/665f4d0a8f9a1b001234abcd: No se encontró el pedido solicitado
2026-11-30 07:26:19 [http]    GET /api/orders/665f4d0a8f9a1b001234abcd 404 2 ms
2026-11-30 07:26:19 [warning] 404 ROUTE_NOT_FOUND en GET /api/noexiste: La ruta solicitada no existe
2026-11-30 07:26:19 [http]    GET /api/noexiste 404 0 ms
```

Ninguno de estos eventos llega a `logs/error.log`: son advertencias, no fallas del servidor. Crear un
pedido con `POST /api/orders` deja `[info] Pedido creado: <id> (cliente <id>, total <total>)`.

**3. Producción**

Detén el servidor (Ctrl+C) y vuelve a iniciarlo en producción. En Windows, en vez de anteponer la
variable, cambia `NODE_ENV=production` en `.env`.

```bash
NODE_ENV=production pnpm start
```

En otra terminal, `curl http://localhost:8080/loggerTest`. La consola muestra desde `info`, sin las
líneas `debug` ni `http`, y a `logs/error.log` se agregan otra vez solo `error` y `fatal`:

```text
2026-11-30 07:58:21 [info]    Conexión a MongoDB establecida
2026-11-30 07:58:21 [info]    Servidor ShipNow escuchando en el puerto 8080 (production)
2026-11-30 07:58:23 [info]    Prueba del logger: mensaje de nivel info
2026-11-30 07:58:23 [warning] Prueba del logger: mensaje de nivel warning
2026-11-30 07:58:23 [error]   Prueba del logger: mensaje de nivel error
2026-11-30 07:58:23 [fatal]   Prueba del logger: mensaje de nivel fatal
```

**4. Fallas del servidor**

Con el servidor en marcha, detén MongoDB (por ejemplo, `docker stop shipnow-mongo`) y ejecuta
`curl http://localhost:8080/api/users`. La pérdida de la conexión se registra de inmediato y, tras
unos 5 segundos (lo que el driver espera a la base), el error de la petición queda con su traza.
Ambos van a la consola y a `logs/error.log`; de la traza se muestra aquí solo la primera línea:

```text
2026-11-30 07:58:27 [error]   Conexión a MongoDB perdida
2026-11-30 07:58:34 [error]   500 DATABASE_ERROR en GET /api/users: connect ECONNREFUSED 127.0.0.1:27017
MongoServerSelectionError: connect ECONNREFUSED 127.0.0.1:27017
```

Si ahora detienes el servidor y lo vuelves a iniciar, todavía sin MongoDB, la aplicación no puede
funcionar: lo registra como `fatal` en la consola y en el archivo, y termina con código de salida 1.
Lo mismo ocurre si falta una variable de entorno o si el puerto está ocupado.

```text
2026-11-30 07:29:06 [fatal]   No fue posible conectar a MongoDB: connect ECONNREFUSED 127.0.0.1:27017. Revisa que MONGODB_URI apunte a una base de datos accesible
```

## Manejo de errores

Todo error responde con la misma estructura y el status HTTP que corresponde:

```json
{ "status": "error", "error": "ORDER_NOT_FOUND", "message": "No se encontró el pedido solicitado" }
```

Los services lanzan un `AppError` creado a partir del diccionario de
[`src/errors/dictionary.js`](src/errors/dictionary.js) y el middleware global de
[`src/middlewares/error.middleware.js`](src/middlewares/error.middleware.js) es el único que arma la
respuesta. Desde esta entrega también registra cada error: el cliente recibe un mensaje claro y el
servidor conserva el detalle técnico. La tabla de códigos y la guía para provocar cada caso están en
el [README de la pre-entrega 3](https://github.com/mcornejov/coderhouse-backend3-preentrega3#manejo-de-errores).

## Datos de prueba (mocks)

El router `/api/mocks` es una herramienta de desarrollo para poblar la base; con
`NODE_ENV=production` no se monta.

| Método | Ruta | Qué hace | ¿Guarda en MongoDB? | Respuestas |
|---|---|---|---|---|
| `GET` | `/api/mocks/users?qty=N` | Devuelve N usuarios falsos (clientes y repartidores) | No | 200, 400 |
| `GET` | `/api/mocks/drivers?qty=N` | Devuelve N repartidores falsos | No | 200, 400 |
| `GET` | `/api/mocks/orders?qty=N` | Devuelve N pedidos falsos | No | 200, 400 |
| `GET` | `/api/mocks/deliveries?qty=N` | Devuelve N entregas falsas | No | 200, 400 |
| `POST` | `/api/mocks/seed?qty=N` | Inserta N usuarios falsos | **Sí** | 201, 400, 500 |
| `POST` | `/api/mocks/generateData` | Inserta usuarios, pedidos y entregas relacionados | **Sí** | 201, 400, 500 |

`qty` es un entero entre 1 y 100; en los `GET` es opcional (por defecto 50). `generateData` recibe
`{ "users", "orders", "deliveries" }`. `GET /api/mocks/mockingusers` y `/mockingorders` equivalen a
`/users` y `/orders`. El detalle de los datos generados y sus relaciones está en el
[README de la pre-entrega 2](https://github.com/mcornejov/coderhouse-backend3-preentrega2#datos-de-prueba-mocks).

## Arquitectura por capas

```text
Petición HTTP → Router → Controller → Service → Repository → Model → MongoDB
```

El router asocia rutas con métodos del controller; el controller toma los datos de la petición y
delega; el service valida y aplica las reglas de negocio; el repository es la única capa que usa los
modelos. Además: `src/config/` (entorno, conexión y logger), `src/constants/` (valores del dominio y
niveles de log), `src/errors/` (diccionario y `AppError`), `src/middlewares/` (registro de peticiones
y respuesta de errores), `src/mocks/` (generadores de datos falsos) y `src/utils/` (instancia del
logger, respuestas y validadores).

El logger no altera las capas: los services que registran eventos lo reciben por constructor, igual
que sus repositories, y siguen sin conocer Express ni decidir respuestas.
[`tests/architecture.test.js`](tests/architecture.test.js) lee el código fuente y falla si un
controller importa un repository, si un service usa `req` o `res`, si Winston se importa fuera de su
configuración o si aparece una llamada a `console`.

## Endpoints

| Método | Ruta | Descripción | Respuestas |
|---|---|---|---|
| `GET` | `/api/products` | Lista productos. Por defecto solo los disponibles; `?status=out_of_stock` o `?status=all` cambia el filtro | 200, 400 |
| `GET` | `/api/products/:pid` | Devuelve un producto | 200, 400, 404 |
| `POST` | `/api/products` | Crea un producto (`name`, `price`, `stock`, `description`) | 201, 400 |
| `PUT` | `/api/products/:pid` | Actualiza los campos enviados | 200, 400, 404 |
| `DELETE` | `/api/products/:pid` | Elimina un producto (borrado lógico) | 200, 400, 404 |
| `GET` | `/api/users` | Lista usuarios; `?role=driver` filtra por rol | 200, 400 |
| `GET` | `/api/users/:uid` | Devuelve un usuario | 200, 400, 404 |
| `POST` | `/api/users` | Registra un usuario (`firstName`, `lastName`, `email`, `password`, `role`) | 201, 400, 409 |
| `PUT` | `/api/users/:uid` | Actualiza `firstName`, `lastName` o `role` | 200, 400, 404, 409 |
| `DELETE` | `/api/users/:uid` | Elimina un usuario que no tenga pedidos ni entregas | 200, 400, 404, 409 |
| `GET` | `/api/orders` | Lista pedidos con el resumen de su cliente; `?status=created` filtra por estado | 200, 400 |
| `GET` | `/api/orders/:oid` | Devuelve un pedido | 200, 400, 404 |
| `POST` | `/api/orders` | Crea un pedido (`customer`, `items[{ name, quantity, price }]`, `deliveryAddress`, `priority` opcional). El total se calcula, redondeado a dos decimales, y el estado inicial es `created` | 201, 400, 404 |
| `PATCH` | `/api/orders/:oid/status` | Cambia el estado (`{ "status" }`). Actualiza la entrega del pedido y, si termina, libera al repartidor | 200, 400, 404, 409 |
| `GET` | `/api/deliveries` | Lista entregas con el resumen de su pedido y repartidor; `?status=pending` filtra | 200, 400 |
| `GET` | `/api/deliveries/:did` | Devuelve una entrega | 200, 400, 404 |
| `POST` | `/api/deliveries` | Asigna un repartidor disponible a un pedido `created` (`{ "order", "driver" }`) | 201, 400, 404, 409 |
| `GET` | `/loggerTest` | Genera un log de cada nivel. Herramienta de validación, no de negocio | 200 |

Las rutas de `/api/mocks` están en [Datos de prueba](#datos-de-prueba-mocks). Las respuestas correctas
tienen la forma `{ "status": "success", "payload": ... }`; la bienvenida de `GET /` y `/loggerTest`
llevan `message` en vez de `payload`. Los listados devuelven como máximo 100 elementos, sin
paginación. No hay autenticación: todos los endpoints son de acceso libre.

## Tests

```bash
pnpm test                            # o: npm test
pnpm exec mocha tests/logger.test.js # un solo archivo (con npm: npx mocha ...)
```

No hace falta tener MongoDB instalado ni un archivo `.env`: la suite levanta una base en memoria con
`mongodb-memory-server` (la primera ejecución descarga el binario de MongoDB) y define sus propias
variables de entorno. Tampoco escribe en la carpeta `logs/` del proyecto.

Del logging: [`tests/logger.test.js`](tests/logger.test.js) prueba los niveles que se registran en
cada entorno, el formato de la línea, que el archivo reciba solo `error` y `fatal` y que el logger
siga funcionando si el archivo falla. [`tests/logging.api.test.js`](tests/logging.api.test.js)
comprueba qué registran y con qué nivel los pedidos, las entregas, los mocks, el alta de usuarios y
los errores, y además levanta el servidor real (en desarrollo, en producción, sin base de datos y con
el puerto ocupado) para revisar su consola y su archivo de errores. [`tests/errors.test.js`](tests/errors.test.js)
verifica que el middleware registre los 4xx como `warning` y los 5xx como `error`, con la traza.

El resto de los archivos cubre configuración, productos, usuarios, pedidos, entregas, mocks y las
reglas de dependencia entre capas.
