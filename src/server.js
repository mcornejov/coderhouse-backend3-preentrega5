// Punto de entrada: carga la configuración, conecta la base de datos y abre el puerto.
// Si algo de eso falla, la aplicación no puede funcionar: se registra como `fatal` y el proceso
// termina con código 1. No se usa process.exit(): así el registro alcanza a escribirse en el
// archivo de errores antes de que el proceso termine.

/** Logger con los valores por defecto, para cuando no se pudo crear el de la aplicación. */
async function createFallbackLogger() {
  const { createLogger } = await import('./config/logger.config.js');
  return createLogger();
}

async function start() {
  let config;
  let connectDB;
  let disconnectDB;
  let logger;
  let app;

  // La configuración se valida al importarla. Se importa aquí, y no al inicio del archivo,
  // para registrar solo el mensaje cuando falta una variable, sin la traza de Node.
  try {
    ({ config, connectDB, disconnectDB } = await import('./config/index.js'));
    ({ logger } = await import('./utils/logger.js'));
    ({ default: app } = await import('./app.js'));
  } catch (error) {
    if (error?.name !== 'ConfigError') throw error;
    (await createFallbackLogger()).fatal(error.message);
    process.exitCode = 1;
    return;
  }

  try {
    await connectDB();
  } catch (error) {
    logger.fatal(
      `No fue posible conectar a MongoDB: ${error.message}. Revisa que MONGODB_URI apunte a una base de datos accesible`,
    );
    await disconnectDB();
    process.exitCode = 1;
    return;
  }

  // Express 5 llama a este callback también cuando listen falla (por ejemplo, puerto ocupado)
  app.listen(config.port, async (error) => {
    if (error) {
      logger.fatal(`No fue posible escuchar en el puerto ${config.port}: ${error.message}`);
      await disconnectDB();
      process.exitCode = 1;
      return;
    }
    logger.info(`Servidor ShipNow escuchando en el puerto ${config.port} (${config.nodeEnv})`);
  });
}

start().catch(async (error) => {
  // Cualquier otra falla de arranque (por ejemplo, un módulo que no carga) también queda registrada
  const logger = await createFallbackLogger();
  logger.fatal({ message: `No fue posible iniciar la aplicación: ${error?.message}`, stack: error?.stack });
  process.exitCode = 1;
});
