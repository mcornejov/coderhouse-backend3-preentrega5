import { expect } from 'chai';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import app from '../src/app.js';
import { buildSwaggerSpec } from '../src/docs/swagger.config.js';
import { ERRORS } from '../src/errors/index.js';
import UserModel from '../src/models/user.model.js';
import DeliveryModel from '../src/models/delivery.model.js';
import { ORDER_STATUS, USER_ROLES } from '../src/constants/index.js';
import {
  captureLogs,
  clearDatabase,
  startServer,
  UNKNOWN_ID,
  validOrder,
  validProduct,
  validUser,
} from './helpers.js';

const { version } = createRequire(import.meta.url)('../package.json');
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const REQUIRED_TAGS = ['Users', 'Orders', 'Deliveries', 'Mocks', 'Logger'];

/**
 * Convierte un schema de OpenAPI 3.0 en JSON Schema para poder validar respuestas con él.
 * La única diferencia que usa esta documentación es `nullable: true`, que en JSON Schema se
 * expresa como "esto o null".
 */
function toJsonSchema(schema) {
  if (Array.isArray(schema)) return schema.map(toJsonSchema);
  if (schema === null || typeof schema !== 'object') return schema;

  const { nullable, ...resto } = schema;
  const convertido = Object.fromEntries(
    Object.entries(resto).map(([clave, valor]) => [clave, clave === 'example' ? valor : toJsonSchema(valor)]),
  );
  return nullable ? { anyOf: [convertido, { type: 'null' }] } : convertido;
}

/** Operaciones documentadas, como `GET /api/orders/{oid}`. */
const operationsOf = (spec) =>
  Object.entries(spec.paths).flatMap(([ruta, item]) =>
    HTTP_METHODS.filter((method) => item[method]).map((method) => ({
      id: `${method.toUpperCase()} ${ruta}`,
      ruta,
      method,
      operation: item[method],
      parameters: [...(item.parameters ?? []), ...(item[method].parameters ?? [])],
    })),
  );

describe('Documentación de la API (Swagger)', () => {
  let spec; // tal como la entrega la API
  let resolved; // la misma, con cada $ref reemplazado por su contenido
  let logs;

  before(async () => {
    spec = (await request(app).get('/api/docs.json')).body;
    resolved = await SwaggerParser.dereference(structuredClone(spec));
    // Varias pruebas llaman a /loggerTest: sus mensajes no deben aparecer en la salida de la suite
    logs = captureLogs();
  });

  after(() => logs.restore());

  describe('rutas de la documentación', () => {
    it('GET /api/docs/ sirve Swagger UI', async () => {
      const response = await request(app).get('/api/docs/');

      expect(response.status).to.equal(200);
      expect(response.headers['content-type']).to.match(/text\/html/);
      expect(response.text).to.include('swagger-ui').and.include('ShipNow API');
    });

    it('GET /api/docs redirige a /api/docs/', async () => {
      const response = await request(app).get('/api/docs');

      expect(response.status).to.equal(301);
      expect(response.headers.location).to.equal('/api/docs/');
    });

    it('GET /api/docs.json entrega la especificación OpenAPI en JSON', async () => {
      const response = await request(app).get('/api/docs.json');

      expect(response.status).to.equal(200);
      expect(response.headers['content-type']).to.match(/application\/json/);
      expect(response.body.openapi).to.match(/^3\.0\.\d+$/);
    });
  });

  describe('especificación', () => {
    it('es un documento OpenAPI 3 válido y todas sus referencias ($ref) existen', async () => {
      await SwaggerParser.validate(structuredClone(spec));
    });

    it('incluye la información general: nombre, versión, descripción y servidor local', () => {
      expect(spec.info.title).to.equal('ShipNow API');
      expect(spec.info.version).to.equal(version);
      expect(spec.info.description).to.include('logística').and.include('ROUTE_NOT_FOUND');
      expect(spec.servers).to.deep.equal([
        { url: `http://localhost:${process.env.PORT}`, description: 'Servidor local' },
      ]);
    });

    it('agrupa los endpoints con los tags Users, Orders, Deliveries, Mocks y Logger', () => {
      const definidos = spec.tags.map((tag) => tag.name);
      expect(definidos).to.include.members(REQUIRED_TAGS);
      for (const tag of spec.tags) expect(tag.description, tag.name).to.be.a('string').that.is.not.empty;

      for (const { id, operation } of operationsOf(spec)) {
        expect(operation.tags, id).to.have.length(1);
        expect(definidos, id).to.include(operation.tags[0]);
      }
      // Ningún tag queda vacío
      const usados = new Set(operationsOf(spec).map(({ operation }) => operation.tags[0]));
      expect([...usados]).to.have.members(definidos);
    });

    it('define schemas reutilizables para usuario, pedido, entrega, item, error y respuesta exitosa', () => {
      expect(spec.components.schemas).to.include.keys(
        'User',
        'Order',
        'Delivery',
        'OrderItem',
        'ErrorResponse',
        'SuccessResponse',
      );
      // Cada schema trae un ejemplo completo, además de los de sus propiedades
      for (const nombre of ['User', 'Order', 'Delivery', 'OrderItem', 'Product', 'ErrorResponse']) {
        expect(spec.components.schemas[nombre].example, nombre).to.be.an('object');
      }
      // "Reutilizables": los endpoints los referencian en vez de repetir la estructura
      const referencias = JSON.stringify(spec.paths).match(/#\/components\/schemas\/\w+/g);
      expect(new Set(referencias).size).to.be.at.least(15);
    });

    it('cada endpoint documenta resumen, parámetros de ruta, cuerpo, respuesta exitosa y errores', () => {
      for (const { id, ruta, method, operation, parameters } of operationsOf(resolved)) {
        expect(operation.summary, id).to.be.a('string').that.is.not.empty;

        const enLaRuta = [...ruta.matchAll(/\{(\w+)\}/g)].map((coincidencia) => coincidencia[1]);
        const declarados = parameters.filter((p) => p.in === 'path').map((p) => p.name);
        expect(declarados, id).to.have.members(enLaRuta);

        const estados = Object.keys(operation.responses).map(Number);
        const exitosa = estados.find((estado) => estado >= 200 && estado < 300);
        expect(exitosa, id).to.be.a('number');
        expect(operation.responses[exitosa].content['application/json'].schema, id).to.be.an('object');
        expect(estados, id).to.include(500);

        // Todo lo que recibe un cuerpo JSON documenta su forma y el 400 por datos inválidos
        if (['post', 'put', 'patch'].includes(method) && ruta !== '/api/mocks/seed') {
          expect(operation.requestBody.content['application/json'].schema, id).to.be.an('object');
          expect(estados, id).to.include(400);
        }
      }
    });
  });

  describe('la documentación coincide con las rutas reales', () => {
    // Punto de montaje de cada router (src/routes/index.js y src/app.js)
    const MOUNT_POINTS = {
      'users.router.js': '/api/users',
      'orders.router.js': '/api/orders',
      'deliveries.router.js': '/api/deliveries',
      'products.router.js': '/api/products',
      'mocks.router.js': '/api/mocks',
      'logger.router.js': '/loggerTest',
    };
    const ROUTES_DIRECTORY = fileURLToPath(new URL('../src/routes/', import.meta.url));

    /** Rutas declaradas en los routers, en notación OpenAPI: `GET /api/orders/{oid}`. */
    function declaredRoutes() {
      const routers = readdirSync(ROUTES_DIRECTORY).filter((nombre) => nombre.endsWith('.router.js'));
      expect(routers, 'falta el punto de montaje de un router').to.have.members(Object.keys(MOUNT_POINTS));

      const rutas = routers.flatMap((archivo) => {
        const contenido = readFileSync(`${ROUTES_DIRECTORY}${archivo}`, 'utf8');
        return [...contenido.matchAll(/router\.(get|post|put|patch|delete)\('([^']*)'/g)].map(
          ([, method, ruta]) => {
            const completa = `${MOUNT_POINTS[archivo]}${ruta === '/' ? '' : ruta}`;
            return `${method.toUpperCase()} ${completa.replace(/:(\w+)/g, '{$1}')}`;
          },
        );
      });
      return [...rutas, 'GET /']; // la bienvenida se declara en app.js
    }

    it('cada ruta de la API está documentada y no se documenta ninguna que no exista', () => {
      expect(operationsOf(spec).map(({ id }) => id)).to.have.members(declaredRoutes());
    });

    it('todas las rutas documentadas responden: ninguna termina en ROUTE_NOT_FOUND', async () => {
      for (const { id, ruta, method } of operationsOf(spec)) {
        const response = await request(app)[method](ruta.replace(/\{\w+\}/g, UNKNOWN_ID));
        expect(response.body.error, id).to.not.equal('ROUTE_NOT_FOUND');
      }
    });
  });

  describe('los errores documentados son los reales', () => {
    /** Ejemplos de error de cada respuesta 4xx o 5xx de cada operación. */
    const documentedErrors = () =>
      operationsOf(resolved).flatMap(({ id, operation }) =>
        Object.entries(operation.responses)
          .filter(([estado]) => Number(estado) >= 400)
          .map(([estado, respuesta]) => ({
            id: `${id} → ${estado}`,
            estado: Number(estado),
            ejemplos: Object.values(respuesta.content['application/json'].examples ?? {}),
          })),
      );

    it('cada respuesta de error trae ejemplos con un código del diccionario y su mismo status', () => {
      for (const { id, estado, ejemplos } of documentedErrors()) {
        expect(ejemplos, id).to.not.be.empty;
        for (const { value } of ejemplos) {
          expect(value, id).to.have.all.keys('status', 'error', 'message');
          expect(ERRORS[value.error], `${id}: ${value.error} no existe en el diccionario`).to.be.an('object');
          expect(ERRORS[value.error].statusCode, `${id}: ${value.error}`).to.equal(estado);
        }
      }
    });

    it('la documentación tiene un ejemplo por cada código del diccionario de errores', () => {
      expect(Object.keys(spec.components.examples)).to.have.members(Object.keys(ERRORS));
      for (const [codigo, { value }] of Object.entries(spec.components.examples)) {
        expect(value.error, codigo).to.equal(codigo);
      }
    });

    it('documenta datos inválidos, recurso no encontrado, error interno, cantidad inválida de mocks y estado inválido', () => {
      const codigos = new Set(
        documentedErrors().flatMap(({ ejemplos }) => ejemplos.map(({ value }) => value.error)),
      );
      expect([...codigos]).to.include.members([
        'VALIDATION_ERROR',
        'USER_NOT_FOUND',
        'ORDER_NOT_FOUND',
        'DELIVERY_NOT_FOUND',
        'INTERNAL_SERVER_ERROR',
        'INVALID_MOCK_AMOUNT',
        'INVALID_ORDER_STATUS',
        'INVALID_DELIVERY_STATUS',
      ]);
    });
  });

  describe('las respuestas reales cumplen lo documentado', () => {
    const ajv = new Ajv({ strict: false, validateFormats: false, allErrors: true });
    let ids;

    before(() => Promise.all([UserModel.init(), DeliveryModel.init()]));

    // Cada prueba parte de los mismos datos: un cliente, un repartidor, un producto y un pedido asignado
    beforeEach(async () => {
      await clearDatabase();
      const crear = async (ruta, cuerpo) => (await request(app).post(ruta).send(cuerpo)).body.payload;
      const cliente = await crear('/api/users', validUser());
      const repartidor = await crear('/api/users', validUser({ email: 'repartidor@test.com', role: USER_ROLES.DRIVER }));
      const producto = await crear('/api/products', validProduct());
      const pedido = await crear('/api/orders', validOrder(cliente._id));
      const entrega = await crear('/api/deliveries', { order: pedido._id, driver: repartidor._id });
      ids = { uid: cliente._id, oid: pedido._id, did: entrega._id, pid: producto._id, driver: repartidor._id };
    });

    /** Comprueba que el status esté documentado para la operación y que el cuerpo cumpla su schema. */
    function expectDocumented(response, method, ruta) {
      const id = `${method.toUpperCase()} ${ruta} → ${response.status}`;
      const documentada = resolved.paths[ruta][method].responses[response.status];
      expect(documentada, `${id}: status no documentado`).to.be.an('object');

      const validar = ajv.compile(toJsonSchema(documentada.content['application/json'].schema));
      expect(validar(response.body), `${id}: ${ajv.errorsText(validar.errors)}`).to.equal(true);
    }

    const llamar = (method, ruta, cuerpo) => {
      const real = ruta.replace(/\{(\w+)\}/g, (_, nombre) => ids[nombre]);
      const peticion = request(app)[method](real);
      return cuerpo === undefined ? peticion : peticion.send(cuerpo);
    };

    it('cada respuesta exitosa tiene el status y la forma documentados', async () => {
      const casos = [
        ['get', '/', undefined, 200],
        ['get', '/loggerTest', undefined, 200],
        ['get', '/api/users', undefined, 200],
        ['get', '/api/users/{uid}', undefined, 200],
        ['put', '/api/users/{uid}', { lastName: 'Torres Vega' }, 200],
        ['get', '/api/orders', undefined, 200],
        ['get', '/api/orders/{oid}', undefined, 200],
        ['patch', '/api/orders/{oid}/status', { status: ORDER_STATUS.PICKED_UP }, 200],
        ['get', '/api/deliveries', undefined, 200],
        ['get', '/api/deliveries/{did}', undefined, 200],
        ['get', '/api/products', undefined, 200],
        ['get', '/api/products/{pid}', undefined, 200],
        ['put', '/api/products/{pid}', { stock: 0 }, 200],
        ['delete', '/api/products/{pid}', undefined, 200],
        ['post', '/api/products', validProduct({ name: 'Sobre acolchado' }), 201],
        ['post', '/api/users', validUser({ email: 'otra.persona@test.com' }), 201],
        ['post', '/api/orders', undefined, 201],
        ['get', '/api/mocks/users', undefined, 200],
        ['get', '/api/mocks/drivers', undefined, 200],
        ['get', '/api/mocks/orders', undefined, 200],
        ['get', '/api/mocks/deliveries', undefined, 200],
        ['get', '/api/mocks/mockingusers', undefined, 200],
        ['get', '/api/mocks/mockingorders', undefined, 200],
        ['post', '/api/mocks/seed', undefined, 201],
        ['post', '/api/mocks/generateData', { users: 4, orders: 2, deliveries: 1 }, 201],
      ];

      for (const [method, ruta, cuerpo, esperado] of casos) {
        const sufijo = ruta === '/api/mocks/seed' ? '?qty=3' : '';
        const datos = ruta === '/api/orders' && method === 'post' ? validOrder(ids.uid) : cuerpo;
        const real = ruta.replace(/\{(\w+)\}/g, (_, nombre) => ids[nombre]) + sufijo;
        const peticion = request(app)[method](real);
        const response = await (datos === undefined ? peticion : peticion.send(datos));

        expect(response.status, `${method.toUpperCase()} ${ruta}`).to.equal(esperado);
        expectDocumented(response, method, ruta);
      }
    });

    it('la entrega asignada y el usuario eliminado también tienen la forma documentada', async () => {
      const pedido = (await llamar('post', '/api/orders', validOrder(ids.uid))).body.payload;
      const libre = (await llamar('post', '/api/users', validUser({ email: 'libre@test.com', role: USER_ROLES.DRIVER }))).body.payload;

      const asignada = await llamar('post', '/api/deliveries', { order: pedido._id, driver: libre._id });
      const sinDatos = (await llamar('post', '/api/users', validUser({ email: 'sin.datos@test.com' }))).body.payload;
      const eliminado = await request(app).delete(`/api/users/${sinDatos._id}`);

      expect(asignada.status).to.equal(201);
      expectDocumented(asignada, 'post', '/api/deliveries');
      expect(eliminado.status).to.equal(200);
      expectDocumented(eliminado, 'delete', '/api/users/{uid}');
    });

    it('los modelos no devuelven campos sin documentar', async () => {
      const casos = [
        ['User', (await llamar('get', '/api/users/{uid}')).body.payload],
        ['Order', (await llamar('get', '/api/orders/{oid}')).body.payload],
        ['Delivery', (await llamar('get', '/api/deliveries/{did}')).body.payload],
        ['Product', (await llamar('post', '/api/products', validProduct({ name: 'Caja grande' }))).body.payload],
        ['MockUser', (await llamar('get', '/api/mocks/users?qty=1')).body.payload[0]],
        ['MockOrder', (await llamar('get', '/api/mocks/orders?qty=1')).body.payload[0]],
        ['MockDelivery', (await llamar('get', '/api/mocks/deliveries?qty=1')).body.payload[0]],
      ];

      for (const [nombre, real] of casos) {
        const documentados = Object.keys(resolved.components.schemas[nombre].properties);
        expect(documentados, nombre).to.include.members(Object.keys(real));
      }
    });

    it('cada respuesta de error tiene el status y el código documentados para ese endpoint', async () => {
      const casos = [
        ['get', '/api/users?role=jefe', '/api/users', undefined, 400, 'INVALID_USER_ROLE'],
        ['post', '/api/users', '/api/users', { firstName: 'Ana' }, 400, 'VALIDATION_ERROR'],
        ['post', '/api/users', '/api/users', validUser(), 409, 'USER_ALREADY_EXISTS'],
        ['get', '/api/users/abc', '/api/users/{uid}', undefined, 400, 'INVALID_ID'],
        ['get', `/api/users/${UNKNOWN_ID}`, '/api/users/{uid}', undefined, 404, 'USER_NOT_FOUND'],
        ['put', `/api/users/${ids.uid}`, '/api/users/{uid}', { role: USER_ROLES.DRIVER }, 409, 'USER_HAS_RELATED_DATA'],
        ['delete', `/api/users/${ids.uid}`, '/api/users/{uid}', undefined, 409, 'USER_HAS_RELATED_DATA'],
        ['get', '/api/orders?status=on_the_way', '/api/orders', undefined, 400, 'INVALID_ORDER_STATUS'],
        ['post', '/api/orders', '/api/orders', validOrder(ids.uid, { items: [] }), 400, 'ORDER_ITEMS_REQUIRED'],
        ['post', '/api/orders', '/api/orders', validOrder(UNKNOWN_ID), 404, 'USER_NOT_FOUND'],
        ['get', `/api/orders/${UNKNOWN_ID}`, '/api/orders/{oid}', undefined, 404, 'ORDER_NOT_FOUND'],
        ['patch', `/api/orders/${ids.oid}/status`, '/api/orders/{oid}/status', { status: 'on_the_way' }, 400, 'INVALID_ORDER_STATUS'],
        ['patch', `/api/orders/${ids.oid}/status`, '/api/orders/{oid}/status', { status: ORDER_STATUS.DELIVERED }, 409, 'INVALID_STATUS_TRANSITION'],
        ['get', '/api/deliveries?status=perdida', '/api/deliveries', undefined, 400, 'INVALID_DELIVERY_STATUS'],
        ['get', `/api/deliveries/${UNKNOWN_ID}`, '/api/deliveries/{did}', undefined, 404, 'DELIVERY_NOT_FOUND'],
        ['post', '/api/deliveries', '/api/deliveries', {}, 400, 'VALIDATION_ERROR'],
        ['post', '/api/deliveries', '/api/deliveries', { order: ids.oid, driver: ids.driver }, 409, 'DELIVERY_ALREADY_ASSIGNED'],
        ['get', `/api/products/${UNKNOWN_ID}`, '/api/products/{pid}', undefined, 404, 'PRODUCT_NOT_FOUND'],
        ['post', '/api/products', '/api/products', { name: 'x' }, 400, 'VALIDATION_ERROR'],
        ['get', '/api/mocks/users?qty=0', '/api/mocks/users', undefined, 400, 'INVALID_MOCK_AMOUNT'],
        ['post', '/api/mocks/seed', '/api/mocks/seed', undefined, 400, 'INVALID_MOCK_AMOUNT'],
        ['post', '/api/mocks/generateData', '/api/mocks/generateData', { users: -1 }, 400, 'INVALID_MOCK_AMOUNT'],
      ];

      for (const [method, real, ruta, cuerpo, estado, codigo] of casos) {
        const peticion = request(app)[method](real);
        const response = await (cuerpo === undefined ? peticion : peticion.send(cuerpo));
        const id = `${method.toUpperCase()} ${real}`;

        expect(response.status, id).to.equal(estado);
        expect(response.body.error, id).to.equal(codigo);
        expectDocumented(response, method, ruta);

        const ejemplos = resolved.paths[ruta][method].responses[estado].content['application/json'].examples;
        const codigosDocumentados = Object.values(ejemplos).map(({ value }) => value.error);
        expect(codigosDocumentados, `${id}: ${codigo} no está entre los ejemplos de su ${estado}`).to.include(codigo);
      }
    });
  });

  describe('en producción', () => {
    it('la especificación no incluye los datos de prueba, que en ese entorno no existen', () => {
      const produccion = buildSwaggerSpec({ environment: 'production' });
      const rutas = Object.keys(produccion.paths);

      expect(rutas.filter((ruta) => ruta.startsWith('/api/mocks'))).to.be.empty;
      expect(produccion.tags.map((tag) => tag.name)).to.not.include('Mocks');
      expect(rutas).to.include.members(['/api/users', '/api/orders', '/api/deliveries', '/loggerTest']);
    });

    it('el servidor real sirve la documentación sin las rutas de mocks', async function () {
      this.timeout(20000);
      const servidor = await startServer({ NODE_ENV: 'production' });

      try {
        const pagina = await fetch(`${servidor.base}/api/docs/`);
        const produccion = await (await fetch(`${servidor.base}/api/docs.json`)).json();

        expect(pagina.status).to.equal(200);
        expect(Object.keys(produccion.paths).some((ruta) => ruta.startsWith('/api/mocks'))).to.equal(false);
        expect(Object.keys(produccion.paths)).to.include('/api/orders');
      } finally {
        await servidor.stop();
      }
    });
  });
});
