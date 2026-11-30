import dotenv from 'dotenv';
import { ENVIRONMENTS } from '../constants/index.js';

// Único archivo del proyecto que lee process.env. El resto importa el objeto `config`.

// Carga el archivo .env si existe. Las variables ya definidas en el entorno tienen prioridad,
// así que en un contenedor o en un servidor no hace falta el archivo.
dotenv.config({ quiet: true });

const PORT_MIN = 1;
const PORT_MAX = 65535;
const MONGODB_URI_PATTERN = /^mongodb(\+srv)?:\/\/\S+$/;

/** Error de configuración: la aplicación no puede iniciar con el entorno recibido. */
export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Valida las variables de entorno y devuelve la configuración de la aplicación.
 * Recibe el entorno por parámetro para poder probarla sin tocar el proceso real.
 *
 * Reúne todos los problemas antes de fallar: quien configura el proyecto ve en un solo
 * mensaje todo lo que tiene que corregir.
 *
 * @param {Record<string, string|undefined>} env
 * @returns {Readonly<{ port: number, mongoUri: string, nodeEnv: string }>}
 * @throws {ConfigError} si falta alguna variable obligatoria o tiene un valor inválido
 */
export function loadConfig(env) {
  const problemas = [];
  const leer = (nombre) => (typeof env[nombre] === 'string' ? env[nombre].trim() : '');

  const port = leer('PORT');
  const mongoUri = leer('MONGODB_URI');
  const nodeEnv = leer('NODE_ENV');

  if (!port) {
    problemas.push('Falta PORT: puerto donde escucha el servidor (por ejemplo, 8080).');
  } else if (!/^\d+$/.test(port) || Number(port) < PORT_MIN || Number(port) > PORT_MAX) {
    problemas.push(`PORT debe ser un número entero entre ${PORT_MIN} y ${PORT_MAX}.`);
  }

  if (!mongoUri) {
    problemas.push('Falta MONGODB_URI: cadena de conexión a MongoDB.');
  } else if (!MONGODB_URI_PATTERN.test(mongoUri)) {
    problemas.push('MONGODB_URI debe comenzar con mongodb:// o mongodb+srv://.');
  }

  const entornos = Object.values(ENVIRONMENTS);
  if (!nodeEnv) {
    problemas.push(`Falta NODE_ENV: entorno de ejecución (${entornos.join(', ')}).`);
  } else if (!entornos.includes(nodeEnv)) {
    problemas.push(`NODE_ENV debe ser uno de: ${entornos.join(', ')}.`);
  }

  if (problemas.length > 0) {
    throw new ConfigError(
      [
        'Configuración de entorno inválida. La aplicación no puede iniciar:',
        ...problemas.map((problema) => `  - ${problema}`),
        'Revisa el archivo .env (puedes partir de .env.example).',
      ].join('\n'),
    );
  }

  return Object.freeze({ port: Number(port), mongoUri, nodeEnv });
}

// Se evalúa al importar el módulo: si la configuración es inválida, el error se lanza
// antes de que el servidor llegue a escuchar peticiones.
export const config = loadConfig(process.env);
