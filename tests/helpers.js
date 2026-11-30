import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { expect } from 'chai';
import { logger } from '../src/utils/logger.js';
import { LOG_LEVEL } from '../src/constants/index.js';

/** Vacía todas las colecciones de la base de pruebas (en memoria). */
export async function clearDatabase() {
  const colecciones = Object.values(mongoose.connection.collections);
  await Promise.all(colecciones.map((coleccion) => coleccion.deleteMany({})));
}

/** Identificador con formato válido que no corresponde a ningún documento. */
export const UNKNOWN_ID = '665f4d0a8f9a1b001234abcd';

export const validProduct = (cambios = {}) => ({
  name: 'Caja mediana',
  description: 'Caja de cartón de 40 x 30 x 30 cm',
  price: 1500,
  stock: 10,
  ...cambios,
});

export const validUser = (cambios = {}) => ({
  firstName: 'Camila',
  lastName: 'Torres',
  email: 'camila.torres@test.com',
  password: 'clave-segura-123',
  ...cambios,
});

export const validOrder = (customer, cambios = {}) => ({
  customer,
  items: [
    { name: 'Caja mediana', quantity: 2, price: 1500 },
    { name: 'Sobre acolchado', quantity: 1, price: 990 },
  ],
  deliveryAddress: 'Av. Providencia 1234, Santiago',
  ...cambios,
});

/**
 * Comprueba que una respuesta tenga el formato único de error de la API.
 * @param {import('supertest').Response} response
 * @param {number} statusCode
 * @param {string} code código del diccionario de errores
 */
export function expectError(response, statusCode, code) {
  expect(response.status).to.equal(statusCode);
  expect(response.body).to.have.all.keys('status', 'error', 'message');
  expect(response.body.status).to.equal('error');
  expect(response.body.error).to.equal(code);
  expect(response.body.message).to.be.a('string').that.is.not.empty;
}

/** Niveles de log, del más detallado al más grave. */
export const LOG_LEVELS = Object.freeze(['debug', 'http', 'info', 'warning', 'error', 'fatal']);

/** Forma de una línea de log: `2026-08-01 10:12:03 [info]    mensaje`. */
export const LOG_LINE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[(debug|http|info|warning|error|fatal)\] +\S/;

/** @returns {string|undefined} nivel de una línea de log, o undefined si no tiene esa forma */
export const levelOf = (linea) => linea.match(LOG_LINE)?.[1];

/**
 * Intercepta el logger de la aplicación durante una prueba y guarda cada registro.
 * @returns {{ registros: Array<{ level: string, message: string, meta?: object }>, restore: () => void }}
 */
export function captureLogs() {
  const registros = [];
  const niveles = Object.values(LOG_LEVEL);
  for (const level of niveles) {
    logger[level] = (entrada) => {
      // El logger admite un texto o un objeto `{ message, stack }`
      const { message, ...meta } = typeof entrada === 'string' ? { message: entrada } : entrada;
      registros.push({ level, message, meta });
    };
  }
  // Los métodos originales viven en el prototipo: al borrar los interceptores vuelven a quedar a la vista
  return { registros, restore: () => niveles.forEach((level) => delete logger[level]) };
}

/** Espera hasta que la condición se cumpla o venza el plazo; devuelve si se cumplió. */
export async function waitFor(condicion, plazoMs = 2000) {
  const limite = Date.now() + plazoMs;
  while (!condicion()) {
    if (Date.now() > limite) return false;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}

/** Pide al sistema un puerto libre. */
export function getFreePort() {
  return new Promise((resolve, reject) => {
    const sonda = net.createServer();
    sonda.once('error', reject);
    sonda.listen(0, () => {
      const { port } = sonda.address();
      sonda.close(() => resolve(port));
    });
  });
}

const SERVER_PATH = fileURLToPath(new URL('../src/server.js', import.meta.url));

/**
 * Levanta el servidor real (src/server.js) en otro proceso, desde una carpeta temporal: así no
 * lee el archivo .env del proyecto y sus archivos de log quedan fuera del repositorio.
 *
 * @param {Record<string, string>} env variables que se agregan o reemplazan (por ejemplo, NODE_ENV)
 * @returns {Promise<{ base: string, logsDir: string, stdout: () => string, stderr: () => string,
 *   exited: Promise<number|null>, stop: () => Promise<void> }>} se resuelve cuando el servidor
 *   escucha o cuando el proceso termina
 */
export async function startServer(env = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'shipnow-server-'));
  const port = await getFreePort();
  const proceso = spawn(process.execPath, [SERVER_PATH], {
    cwd,
    env: { ...process.env, PORT: String(port), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  proceso.stdout.on('data', (chunk) => { stdout += chunk; });
  proceso.stderr.on('data', (chunk) => { stderr += chunk; });
  const exited = new Promise((resolve) => proceso.once('exit', resolve));

  await Promise.race([exited, waitFor(() => stdout.includes('escuchando'), 15000)]);

  return {
    base: `http://127.0.0.1:${port}`,
    logsDir: path.join(cwd, 'logs'),
    stdout: () => stdout,
    stderr: () => stderr,
    exited,
    async stop() {
      proceso.kill();
      await exited;
      fs.rmSync(cwd, { recursive: true, force: true });
    },
  };
}
