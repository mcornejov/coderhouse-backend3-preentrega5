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
// `serve` entrega los recursos estáticos de la página (hojas de estilo, scripts, íconos), todos
// en su primer nivel. Solo se le pasan las lecturas de ese nivel: la librería respondería su
// script a cualquier método y a cualquier profundidad, y su `package.json` con un 404 propio.
// La página misma responde solo a GET en su ruta; todo lo demás termina en el 404 común
const docsAssets = express.Router();
docsAssets.use(swaggerUi.serve);
const DOCS_ASSET_PATH = /^\/[\w.-]*$/;
const DOCS_ASSET_METHODS = ['GET', 'HEAD'];
const DOCS_HIDDEN_PATH = '/package.json';

app.use(DOCS_PATH, (req, res, next) => {
  const esRecurso =
    DOCS_ASSET_METHODS.includes(req.method) && DOCS_ASSET_PATH.test(req.path) && req.path !== DOCS_HIDDEN_PATH;
  if (esRecurso) docsAssets(req, res, next);
  else next();
});
app.get(DOCS_PATH, swaggerUi.setup(swaggerSpec, swaggerUiOptions));

app.use(notFoundHandler);
// El detalle técnico de un error solo se agrega a la respuesta en desarrollo
app.use(createErrorHandler({ exposeDetails: config.nodeEnv === ENVIRONMENTS.DEVELOPMENT }));

export default app;
