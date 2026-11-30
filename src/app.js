import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { config } from './config/index.js';
import { buildApiRouter } from './routes/index.js';
import loggerRouter from './routes/logger.router.js';
import {
  buildSwaggerSpec,
  DOCS_JSON_PATH,
  DOCS_PATH,
  swaggerUiOptions,
} from './docs/swagger.config.js';
import { createHttpLogger } from './middlewares/httpLogger.middleware.js';
import { notFoundHandler } from './middlewares/notFound.middleware.js';
import { createErrorHandler } from './middlewares/error.middleware.js';
import { sendMessage } from './utils/responses.js';
import { ENVIRONMENTS, JSON_BODY_LIMIT } from './constants/index.js';

// La aplicación se arma aquí y se exporta sin escuchar en ningún puerto:
// el arranque está en server.js y las pruebas pueden importarla directamente.
const app = express();

app.disable('x-powered-by');
// Va primero para registrar también las peticiones que fallan antes de llegar a una ruta
app.use(createHttpLogger());
app.use(express.json({ limit: JSON_BODY_LIMIT }));

app.get('/', (req, res) => {
  sendMessage(res, 'Bienvenido a ShipNow API');
});

// Los datos de prueba son una herramienta de desarrollo: en producción sus rutas no se montan
// y la documentación tampoco las muestra
const mocksEnabled = config.nodeEnv !== ENVIRONMENTS.PRODUCTION;

app.use('/api', buildApiRouter({ mocksEnabled }));
// La prueba del logger está en todos los entornos: permite comprobar qué niveles deja pasar cada uno
app.use('/loggerTest', loggerRouter);

// Documentación: la especificación en JSON y la página interactiva (Swagger UI)
const swaggerSpec = buildSwaggerSpec({ includeMocks: mocksEnabled });

app.get(DOCS_JSON_PATH, (req, res) => {
  res.json(swaggerSpec);
});
// La librería trae además una página de ejemplo ajena a esta API: se lleva a la documentación real
app.get(`${DOCS_PATH}/index.html`, (req, res) => {
  res.redirect(DOCS_PATH);
});
// `serve` entrega los recursos estáticos de la página; la página misma responde solo a GET en su
// ruta, de modo que cualquier otra cosa bajo /api/docs termina en el 404 común
app.use(DOCS_PATH, swaggerUi.serve);
app.get(DOCS_PATH, swaggerUi.setup(swaggerSpec, swaggerUiOptions));

app.use(notFoundHandler);
// El detalle técnico de un error solo se agrega a la respuesta en desarrollo
app.use(createErrorHandler({ exposeDetails: config.nodeEnv === ENVIRONMENTS.DEVELOPMENT }));

export default app;
