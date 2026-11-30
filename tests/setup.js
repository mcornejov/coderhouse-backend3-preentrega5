// Preparación común de la suite. Mocha carga este archivo antes que los tests, así que las
// variables quedan definidas antes de que algún test importe la configuración de la app.
// La base es un MongoDB en memoria: los tests nunca tocan la base de desarrollo.
import { MongoMemoryServer } from 'mongodb-memory-server';

const mongod = await MongoMemoryServer.create();

process.env.NODE_ENV = 'test';
process.env.PORT = '8081';
process.env.MONGODB_URI = mongod.getUri('shipnow_test');

export const mochaHooks = {
  async beforeAll() {
    const { connectDB } = await import('../src/config/index.js');
    await connectDB();
  },

  async afterAll() {
    const { disconnectDB } = await import('../src/config/index.js');
    await disconnectDB();
    await mongod.stop();
  },
};
