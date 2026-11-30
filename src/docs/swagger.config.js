import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import swaggerJSDoc from 'swagger-jsdoc';
import { config } from '../config/env.config.js';

// Configuración de la documentación (OpenAPI 3). Los endpoints se describen en los archivos
// YAML de esta carpeta, uno por módulo, y `schemas.yaml` reúne las piezas reutilizables.
// Aquí no hay rutas ni lógica: app.js solo monta lo que este módulo exporta.

const require = createRequire(import.meta.url);
const { version } = require('../../package.json');

/** Ruta donde se sirve Swagger UI. */
export const DOCS_PATH = '/api/docs';
/** Ruta donde se sirve la especificación OpenAPI en JSON. */
export const DOCS_JSON_PATH = '/api/docs.json';

const DOCS_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));

/**
 * Patrón con que swagger-jsdoc busca los YAML. Es una ruta absoluta, para no depender del
 * directorio desde el que se inicie la aplicación; usa "/" también en Windows y escapa los
 * caracteres que el patrón interpretaría (una carpeta llamada "entrega [final]", por ejemplo).
 */
function yamlFilesPattern() {
  const directorio = DOCS_DIRECTORY.split(path.sep).join('/');
  return `${directorio.replace(/[\\?*()[\]{}]/g, '\\$&')}/*.yaml`;
}

// Convención de nombres: todo lo que es propio de los datos de prueba lleva "Mock" en su nombre
const MOCKS_TAG = 'Mocks';
const MOCKS_PATH_PREFIX = '/api/mocks';
const isMockComponent = (nombre) => /mock/i.test(nombre);

const DESCRIPTION = `
API REST de **ShipNow**, una plataforma de logística: usuarios (clientes y repartidores), pedidos,
entregas y productos. Su propósito es gestionar el ciclo de un pedido, desde que el cliente lo crea
hasta que un repartidor lo entrega.

**Respuestas.** Las respuestas exitosas tienen la forma \`{ "status": "success", "payload": ... }\`
(la bienvenida y \`/loggerTest\` llevan \`message\` en lugar de \`payload\`) y toda respuesta de
error, \`{ "status": "error", "error": "CODIGO", "message": "..." }\`, con el status HTTP que
corresponde. Cada endpoint documenta sus errores con el código real que devuelve.

**Errores comunes a todos los endpoints.** Además de los propios de cada uno:

| Status | Código | Cuándo |
|---|---|---|
| 404 | \`ROUTE_NOT_FOUND\` | La ruta no existe, o existe pero no admite ese método |
| 400 | \`INVALID_JSON\` | La petición trae un cuerpo que no es JSON válido |
| 400 | \`BAD_REQUEST\` | La petición no se puede leer (URL mal codificada, cuerpo ilegible) |
| 413 | \`PAYLOAD_TOO_LARGE\` | El cuerpo supera los 100 KB |
| 415 | \`UNSUPPORTED_MEDIA_TYPE\` | El cuerpo viene en una codificación no soportada |
| 500 | \`INTERNAL_SERVER_ERROR\`, \`DATABASE_ERROR\` | Falla del servidor o de la base de datos |

La API no tiene autenticación: todos los endpoints son de acceso libre.
`.trim();

const HOW_TO_TRY_WITH_MOCKS = `
**Para probar.** Los identificadores que piden los endpoints se pueden obtener cargando datos de
prueba con \`POST /api/mocks/seed\` o \`POST /api/mocks/generateData\` y listando después
usuarios y pedidos.
`.trim();

const TAGS = [
  { name: 'Users', description: 'Usuarios: clientes, repartidores, comercios y administradores' },
  { name: 'Orders', description: 'Pedidos y su ciclo de estados' },
  { name: 'Deliveries', description: 'Entregas: asignación de un repartidor a un pedido' },
  { name: 'Products', description: 'Catálogo de productos' },
  {
    name: MOCKS_TAG,
    description:
      'Datos de prueba: vistas previas que no se guardan y cargas en MongoDB. Herramienta de desarrollo: no existe con NODE_ENV=production',
  },
  { name: 'Logger', description: 'Herramienta para validar la configuración del registro (logs)' },
  { name: 'General', description: 'Estado de la API' },
];

/** Quita de la especificación todo lo que pertenece a los datos de prueba. */
function withoutMocks(spec) {
  const keep = (grupo = {}) =>
    Object.fromEntries(Object.entries(grupo).filter(([nombre]) => !isMockComponent(nombre)));

  return {
    ...spec,
    tags: spec.tags.filter((tag) => tag.name !== MOCKS_TAG),
    paths: Object.fromEntries(
      Object.entries(spec.paths).filter(([ruta]) => !ruta.startsWith(MOCKS_PATH_PREFIX)),
    ),
    components: Object.fromEntries(
      Object.entries(spec.components).map(([tipo, grupo]) => [tipo, keep(grupo)]),
    ),
  };
}

/**
 * Arma la especificación OpenAPI a partir de la información general y de los archivos YAML.
 * La documentación debe mostrar la API que existe: donde el router de datos de prueba no se
 * monta (producción), sus rutas, sus schemas y la sugerencia de usarlo tampoco aparecen.
 *
 * @param {{ includeMocks?: boolean }} [options]
 * @returns {object} especificación OpenAPI 3
 * @throws {Error} si un YAML tiene un error de sintaxis o no se encuentra ningún endpoint
 */
export function buildSwaggerSpec({ includeMocks = true } = {}) {
  const definition = {
    openapi: '3.0.3',
    info: {
      title: 'ShipNow API',
      version,
      description: includeMocks ? `${DESCRIPTION}\n\n${HOW_TO_TRY_WITH_MOCKS}` : DESCRIPTION,
    },
    servers: [
      // La URL relativa hace que "Try it out" funcione desde cualquier dirección o puerto con
      // que se haya abierto la documentación (localhost, 127.0.0.1, un puerto de Docker)
      { url: '/', description: 'Este servidor: la misma dirección de esta página' },
      { url: `http://localhost:${config.port}`, description: 'Servidor local' },
    ],
    // El orden de esta lista es el orden en que Swagger UI muestra los grupos
    tags: TAGS,
  };

  // failOnErrors: un YAML mal escrito detiene el arranque en vez de dejar un módulo sin documentar
  const spec = swaggerJSDoc({ definition, apis: [yamlFilesPattern()], failOnErrors: true });

  if (Object.keys(spec.paths ?? {}).length === 0) {
    throw new Error(`La documentación no encontró ningún endpoint en ${DOCS_DIRECTORY}`);
  }
  return includeMocks ? spec : withoutMocks(spec);
}

/** Opciones de presentación de Swagger UI. */
export const swaggerUiOptions = Object.freeze({
  customSiteTitle: 'ShipNow API · Documentación',
});
