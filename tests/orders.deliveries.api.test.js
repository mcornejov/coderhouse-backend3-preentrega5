import { expect } from 'chai';
import request from 'supertest';
import app from '../src/app.js';
import OrderModel from '../src/models/order.model.js';
import DeliveryModel from '../src/models/delivery.model.js';
import { DELIVERY_STATUS, ORDER_STATUS } from '../src/constants/index.js';
import { clearDatabase, expectError, UNKNOWN_ID } from './helpers.js';

describe('API de pedidos y entregas (consulta)', () => {
  beforeEach(async () => {
    await clearDatabase();
    await request(app).post('/api/mocks/generateData').send({ users: 10, orders: 5, deliveries: 5 });
  });

  describe('GET /api/orders', () => {
    it('lista los pedidos con el resumen de su cliente', async () => {
      const response = await request(app).get('/api/orders');

      expect(response.status).to.equal(200);
      expect(response.body.status).to.equal('success');
      expect(response.body.payload).to.have.length(5);
      for (const pedido of response.body.payload) {
        expect(pedido).to.include.keys('_id', 'customer', 'items', 'deliveryAddress', 'total', 'status', 'priority');
        expect(pedido).to.not.have.property('__v');
        expect(pedido.customer).to.not.have.property('password');
      }
    });

    it('filtra por estado y rechaza un estado desconocido', async () => {
      const asignados = await request(app).get(`/api/orders?status=${ORDER_STATUS.ASSIGNED}`);
      const creados = await request(app).get(`/api/orders?status=${ORDER_STATUS.CREATED}`);

      expect(asignados.body.payload).to.have.length(3);
      expect(creados.body.payload).to.have.length(2);
      expectError(await request(app).get('/api/orders?status=en-camino'), 400, 'INVALID_ORDER_STATUS');
    });
  });

  describe('GET /api/orders/:oid', () => {
    it('devuelve el pedido solicitado con el resumen de su cliente', async () => {
      const pedido = await OrderModel.findOne();
      const response = await request(app).get(`/api/orders/${pedido._id}`);

      expect(response.status).to.equal(200);
      expect(response.body.payload._id).to.equal(String(pedido._id));
      expect(response.body.payload.total).to.equal(pedido.total);
      expect(response.body.payload.customer).to.have.all.keys('_id', 'firstName', 'lastName', 'email');
      expect(response.body.payload.customer._id).to.equal(String(pedido.customer));
    });

    it('responde 404 ORDER_NOT_FOUND o 400 INVALID_ID según el caso', async () => {
      expectError(await request(app).get(`/api/orders/${UNKNOWN_ID}`), 404, 'ORDER_NOT_FOUND');
      expectError(await request(app).get('/api/orders/abc'), 400, 'INVALID_ID');
    });
  });

  describe('GET /api/deliveries', () => {
    it('lista las entregas con el resumen de su pedido y de su repartidor', async () => {
      const response = await request(app).get('/api/deliveries');

      expect(response.status).to.equal(200);
      expect(response.body.payload).to.have.length(5);
      for (const entrega of response.body.payload) {
        expect(entrega).to.include.keys('_id', 'order', 'driver', 'status', 'priority');
        // Del pedido viaja solo el resumen, no sus items
        expect(entrega.order).to.have.all.keys(
          '_id',
          'customer',
          'deliveryAddress',
          'total',
          'status',
          'priority',
        );
        if (entrega.driver !== null) {
          expect(entrega.driver).to.have.all.keys('_id', 'firstName', 'lastName', 'email');
        }
      }
    });

    it('filtra por estado y rechaza un estado desconocido', async () => {
      const pendientes = await request(app).get(`/api/deliveries?status=${DELIVERY_STATUS.PENDING}`);
      const asignadas = await request(app).get(`/api/deliveries?status=${DELIVERY_STATUS.ASSIGNED}`);

      // 10 usuarios → 3 repartidores: de las 5 entregas, 3 asignadas y 2 pendientes
      expect(pendientes.body.payload).to.have.length(2);
      expect(pendientes.body.payload.every((entrega) => entrega.driver === null)).to.equal(true);
      expect(asignadas.body.payload).to.have.length(3);
      expectError(await request(app).get('/api/deliveries?status=perdida'), 400, 'INVALID_DELIVERY_STATUS');
    });
  });

  describe('GET /api/deliveries/:did', () => {
    it('devuelve la entrega solicitada', async () => {
      const entrega = await DeliveryModel.findOne();
      const response = await request(app).get(`/api/deliveries/${entrega._id}`);

      expect(response.status).to.equal(200);
      expect(response.body.payload._id).to.equal(String(entrega._id));
      expect(response.body.payload.order._id).to.equal(String(entrega.order));
    });

    it('responde 404 DELIVERY_NOT_FOUND o 400 INVALID_ID según el caso', async () => {
      expectError(await request(app).get(`/api/deliveries/${UNKNOWN_ID}`), 404, 'DELIVERY_NOT_FOUND');
      expectError(await request(app).get('/api/deliveries/abc'), 400, 'INVALID_ID');
    });
  });
});
