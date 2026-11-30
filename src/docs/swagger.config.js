import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import swaggerJSDoc from 'swagger-jsdoc';
import { config } from '../config/env.config.js';
import { ENVIRONMENTS } from '../constants/index.js';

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
// swagger-jsdoc busca los archivos con un patrón relativo al directorio de trabajo y con "/"
// como separador, también en Windows
const YAML_FILES = `${path.relative(process.cwd(), DOCS_DIRECTORY).split(path.sep).join('/') || '.'}/*.yaml`;

const MOCKS_TAG = 'Mocks';
const MOCKS_PREFIX = '/api/mocks';

const DESCRIPTION = `
API REST de **ShipNow**, una plataforma de logística: usuarios (clientes y repartidores), pedidos,
entregas y productos. Su propósito es gestionar el ciclo de un pedido, desde que el cliente lo crea
hasta que un repartidor lo entrega.

**Respuestas.** Toda respuesta exitosa tiene la forma \`{ "status": "success", "payload": ... }\` y
toda respuesta de error, \`{ "status": "error", "error": "CODIGO", "message": "..." }\`, con el
status HTTP que corresponde. Cada endpoint documenta sus errores con el código real que devuelve.

**Errores comunes a todos los endpoints.** Además de los propios de cada uno:

| Status | Código | Cuándo |
|---|---|---|
| 404 | \`ROUTE_NOT_FOUND\` | La ruta no existe |
| 400 | \`INVALID_JSON\` | El cuerpo no es JSON válido |
| 400 | \`BAD_REQUEST\` | La petición no se puede leer (URL mal codificada, cuerpo ilegible) |
| 413 | \`PAYLOAD_TOO_LARGE\` | El cuerpo supera los 100 KB |
| 415 | \`UNSUPPORTED_MEDIA_TYPE\` | El cuerpo viene en una codificación no soportada |
| 500 | \`INTERNAL_SERVER_ERROR\`, \`DATABASE_ERROR\` | Falla del servidor o de la base de datos |

**Para probar.** La API no tiene autenticación. Los identificadores que piden los endpoints se
pueden obtener cargando datos de prueba con \`POST /api/mocks/seed\` o
\`POST /api/mocks/generateData\` y listando después usuarios y pedidos.
`.trim();

const definition = {
  openapi: '3.0.3',
  info: {
    title: 'ShipNow API',
    version,
    description: DESCRIPTION,
  },
  servers: [{ url: `http://localhost:${config.port}`, description: 'Servidor local' }],
  // El orden de esta lista es el orden en que Swagger UI muestra los grupos
  tags: [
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
  ],
};

/**
 * Arma la especificación OpenAPI a partir de la definición general y de los archivos YAML.
 * La documentación debe mostrar la API que existe: en producción el router de datos de prueba
 * no se monta, así que sus rutas tampoco aparecen.
 *
 * @param {{ environment?: string }} [options]
 * @returns {object} especificación OpenAPI 3
 */
export function buildSwaggerSpec({ environment = config.nodeEnv } = {}) {
  // failOnErrors: un YAML mal escrito detiene el arranque en vez de dejar un módulo sin documentar
  const spec = swaggerJSDoc({ definition, apis: [YAML_FILES], failOnErrors: true });
  if (environment !== ENVIRONMENTS.PRODUCTION) return spec;

  return {
    ...spec,
    tags: spec.tags.filter((tag) => tag.name !== MOCKS_TAG),
    paths: Object.fromEntries(
      Object.entries(spec.paths).filter(([ruta]) => !ruta.startsWith(MOCKS_PREFIX)),
    ),
  };
}

export const swaggerSpec = buildSwaggerSpec();

/** Opciones de presentación de Swagger UI. */
export const swaggerUiOptions = Object.freeze({
  customSiteTitle: 'ShipNow API · Documentación',
});
