import { expect } from 'chai';
import request from 'supertest';
import app from '../src/app.js';
import DeliveryModel from '../src/models/delivery.model.js';
import OrderModel from '../src/models/order.model.js';
import UserModel from '../src/models/user.model.js';
import { deliveriesRepository } from '../src/repositories/deliveries.repository.js';
import { ordersRepository } from '../src/repositories/orders.repository.js';
import { usersRepository } from '../src/repositories/users.repository.js';
import { DELIVERY_STATUS, ORDER_STATUS, USER_ROLES } from '../src/constants/index.js';
import { clearDatabase, expectError, UNKNOWN_ID, validOrder, validUser } from './helpers.js';

async function crearUsuario(cambios) {
  const response = await request(app).post('/api/users').send(validUser(cambios));
  expect(response.status).to.equal(201);
  return response.body.payload;
}

async function crearPedido(customerId, cambios) {
  const response = await request(app).post('/api/orders').send(validOrder(customerId, cambios));
  expect(response.status).to.equal(201);
  return response.body.payload;
}

const cambiarEstado = (orderId, status) =>
  request(app).patch(`/api/orders/${orderId}/status`).send({ status });

async function avanzar(orderId, ...estados) {
  for (const estado of estados) {
    expect((await cambiarEstado(orderId, estado)).status, estado).to.equal(200);
  }
}

describe('API de pedidos (creación y estados)', () => {
  let cliente;
  let repartidor;

  before(() => Promise.all([UserModel.init(), DeliveryModel.init()]));
  beforeEach(async () => {
    await clearDatabase();
    cliente = await crearUsuario();
    repartidor = await crearUsuario({ email: 'repartidor@test.com', role: USER_ROLES.DRIVER });
  });

  const asignar = (orderId, driverId = repartidor._id) =>
    request(app).post('/api/deliveries').send({ order: orderId, driver: driverId });

  /**
   * Ejecuta `accion` con un método de un repository envuelto, para que otra petición ocurra en
   * un punto exacto de la operación: `antes` de la llamada real o `despues` de ella.
   */
  async function conOtraPeticion(repository, metodo, { antes, despues }, accion) {
    const original = repository[metodo];
    let pendiente = true;
    repository[metodo] = async (...argumentos) => {
      const esPrimera = pendiente;
      pendiente = false;
      if (esPrimera) await antes?.();
      const resultado = await original.apply(repository, argumentos);
      if (esPrimera) await despues?.();
      return resultado;
    };
    try {
      return await accion();
    } finally {
      repository[metodo] = original;
    }
  }

  describe('POST /api/orders', () => {
    it('crea el pedido en estado created y calcula el total a partir de los items', async () => {
      const response = await request(app)
        .post('/api/orders')
        .send(validOrder(cliente._id, { total: 1, status: ORDER_STATUS.DELIVERED }));

      expect(response.status).to.equal(201);
      expect(response.body.status).to.equal('success');
      expect(response.body.payload).to.include({
        total: 3990,
        status: ORDER_STATUS.CREATED,
        priority: 'normal',
        deliveryAddress: 'Av. Providencia 1234, Santiago',
      });
      expect(response.body.payload.customer).to.include({ _id: cliente._id, email: cliente.email });
      expect(response.body.payload.items).to.have.length(2);
    });

    it('redondea el total a dos decimales', async () => {
      const pedido = await crearPedido(cliente._id, {
        items: [{ name: 'Etiqueta', quantity: 3, price: 0.1 }],
      });
      expect(pedido.total).to.equal(0.3);
    });

    it('responde 404 USER_NOT_FOUND si el cliente no existe', async () => {
      const response = await request(app).post('/api/orders').send(validOrder(UNKNOWN_ID));

      expectError(response, 404, 'USER_NOT_FOUND');
      expect(await request(app).get('/api/orders').then((r) => r.body.payload)).to.be.empty;
    });

    it('responde 400 ORDER_ITEMS_REQUIRED si faltan los items o vienen vacíos', async () => {
      for (const items of [undefined, [], 'caja', null]) {
        const response = await request(app).post('/api/orders').send(validOrder(cliente._id, { items }));
        expectError(response, 400, 'ORDER_ITEMS_REQUIRED');
      }
    });

    it('responde 400 VALIDATION_ERROR si falta la dirección o algún dato es inválido', async () => {
      const invalidos = [
        { deliveryAddress: undefined },
        { deliveryAddress: 'abc' },
        { priority: 'urgente' },
        { items: [{ name: 'Caja', quantity: 0, price: 100 }] },
        { items: [{ name: 'Caja', quantity: 1.5, price: 100 }] },
        { items: [{ name: 'Caja', quantity: 1, price: -1 }] },
        { items: [{ name: 'Caja', quantity: '2', price: 100 }] },
        { items: ['caja'] },
        { items: [{ name: 'Caja', quantity: 1, price: 1.7e308 }] },
        { items: [{ name: 'Caja', quantity: 9007199254740991, price: 1 }] },
        // Solo caracteres de ancho cero: no es una dirección
        { deliveryAddress: '\u200B'.repeat(8) },
        { customer: 'abc' },
        { customer: undefined },
      ];
      for (const cambios of invalidos) {
        const response = await request(app).post('/api/orders').send(validOrder(cliente._id, cambios));
        expectError(response, 400, 'VALIDATION_ERROR');
      }
    });

    it('responde 400 VALIDATION_ERROR si el cuerpo no es un objeto', async () => {
      expectError(await request(app).post('/api/orders').send([validOrder(cliente._id)]), 400, 'VALIDATION_ERROR');
      expectError(await request(app).post('/api/orders'), 400, 'VALIDATION_ERROR');
    });

    it('responde 400 INVALID_USER_ROLE si el cliente indicado es un repartidor', async () => {
      const response = await request(app).post('/api/orders').send(validOrder(repartidor._id));
      expectError(response, 400, 'INVALID_USER_ROLE');
    });

    it('acepta hasta 50 items y responde 400 VALIDATION_ERROR con uno más', async () => {
      const items = (cantidad) => Array.from({ length: cantidad }, () => ({ name: 'Caja', quantity: 1, price: 10 }));
      const crear = (cantidad) =>
        request(app).post('/api/orders').send(validOrder(cliente._id, { items: items(cantidad) }));

      const enElTope = await crear(50);
      expect(enElTope.status).to.equal(201);
      expect(enElTope.body.payload.items).to.have.length(50);
      expectError(await crear(51), 400, 'VALIDATION_ERROR');
      expect(await OrderModel.countDocuments()).to.equal(1);
    });

    it('si el cliente se elimina mientras se crea el pedido, responde 404 USER_NOT_FOUND y el pedido no queda', async () => {
      const eliminarCliente = async () =>
        expect((await request(app).delete(`/api/users/${cliente._id}`)).status).to.equal(200);

      const response = await conOtraPeticion(ordersRepository, 'create', { antes: eliminarCliente }, () =>
        request(app).post('/api/orders').send(validOrder(cliente._id)),
      );

      expectError(response, 404, 'USER_NOT_FOUND');
      expect(await OrderModel.countDocuments()).to.equal(0);
    });

    it('si el cliente cambia de rol mientras se crea el pedido, responde 400 INVALID_USER_ROLE y el pedido no queda', async () => {
      const cambiarRol = async () =>
        expect(
          (await request(app).put(`/api/users/${cliente._id}`).send({ role: USER_ROLES.DRIVER })).status,
        ).to.equal(200);

      const response = await conOtraPeticion(ordersRepository, 'create', { antes: cambiarRol }, () =>
        request(app).post('/api/orders').send(validOrder(cliente._id)),
      );

      expectError(response, 400, 'INVALID_USER_ROLE');
      expect(await OrderModel.countDocuments()).to.equal(0);
    });
  });

  describe('PATCH /api/orders/:oid/status', () => {
    it('recorre el ciclo completo, mantiene la entrega al día y libera al repartidor', async () => {
      const pedido = await crearPedido(cliente._id);
      expect((await asignar(pedido._id)).status).to.equal(201);
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(false);

      await avanzar(pedido._id, ORDER_STATUS.PICKED_UP, ORDER_STATUS.IN_TRANSIT);
      expect((await DeliveryModel.findOne({ order: pedido._id })).status).to.equal(
        DELIVERY_STATUS.IN_TRANSIT,
      );

      const response = await cambiarEstado(pedido._id, ORDER_STATUS.DELIVERED);
      expect(response.status).to.equal(200);
      expect(response.body.payload).to.include({ _id: pedido._id, status: ORDER_STATUS.DELIVERED });
      expect((await DeliveryModel.findOne({ order: pedido._id })).status).to.equal(
        DELIVERY_STATUS.DELIVERED,
      );
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(true);
    });

    it('desde cada estado con repartidor, todo paso fuera del recorrido responde 409 y no cambia nada', async () => {
      // Recorrido válido, escrito aquí y no leído de las constantes: es lo que el test vigila
      const PASOS_VALIDOS = {
        [ORDER_STATUS.ASSIGNED]: [ORDER_STATUS.PICKED_UP, ORDER_STATUS.CANCELLED],
        [ORDER_STATUS.PICKED_UP]: [ORDER_STATUS.IN_TRANSIT],
        [ORDER_STATUS.IN_TRANSIT]: [ORDER_STATUS.DELIVERED],
      };
      const CAMINO = {
        [ORDER_STATUS.ASSIGNED]: [],
        [ORDER_STATUS.PICKED_UP]: [ORDER_STATUS.PICKED_UP],
        [ORDER_STATUS.IN_TRANSIT]: [ORDER_STATUS.PICKED_UP, ORDER_STATUS.IN_TRANSIT],
      };

      for (const [estado, validos] of Object.entries(PASOS_VALIDOS)) {
        const conductor = await crearUsuario({ email: `repartidor.${estado}@test.com`, role: USER_ROLES.DRIVER });
        const pedido = await crearPedido(cliente._id);
        expect((await asignar(pedido._id, conductor._id)).status).to.equal(201);
        await avanzar(pedido._id, ...CAMINO[estado]);

        const noPermitidos = Object.values(ORDER_STATUS).filter((destino) => !validos.includes(destino));
        for (const destino of noPermitidos) {
          const response = await cambiarEstado(pedido._id, destino);
          expectError(response, 409, 'INVALID_STATUS_TRANSITION');
        }
        expect((await OrderModel.findById(pedido._id)).status, estado).to.equal(estado);
        expect((await UserModel.findById(conductor._id)).isAvailable, estado).to.equal(false);
      }
    });

    it('responde 400 INVALID_ORDER_STATUS si el estado no existe o no viene', async () => {
      const pedido = await crearPedido(cliente._id);

      expectError(await cambiarEstado(pedido._id, 'on_the_way'), 400, 'INVALID_ORDER_STATUS');
      expectError(await cambiarEstado(pedido._id, undefined), 400, 'INVALID_ORDER_STATUS');
      expectError(await cambiarEstado(pedido._id, 5), 400, 'INVALID_ORDER_STATUS');
      expectError(
        await request(app).patch(`/api/orders/${pedido._id}/status`).send([]),
        400,
        'INVALID_ORDER_STATUS',
      );
    });

    it('responde 404 ORDER_NOT_FOUND o 400 INVALID_ID según el identificador', async () => {
      expectError(await cambiarEstado(UNKNOWN_ID, ORDER_STATUS.CANCELLED), 404, 'ORDER_NOT_FOUND');
      expectError(await cambiarEstado('abc', ORDER_STATUS.CANCELLED), 400, 'INVALID_ID');
    });

    it('responde 409 ORDER_ALREADY_DELIVERED al cancelar un pedido ya entregado', async () => {
      const pedido = await crearPedido(cliente._id);
      await asignar(pedido._id);
      await avanzar(pedido._id, ORDER_STATUS.PICKED_UP, ORDER_STATUS.IN_TRANSIT, ORDER_STATUS.DELIVERED);

      expectError(await cambiarEstado(pedido._id, ORDER_STATUS.CANCELLED), 409, 'ORDER_ALREADY_DELIVERED');
    });

    it('responde 409 ORDER_ALREADY_CANCELLED al modificar un pedido cancelado', async () => {
      const pedido = await crearPedido(cliente._id);
      await avanzar(pedido._id, ORDER_STATUS.CANCELLED);

      expectError(await cambiarEstado(pedido._id, ORDER_STATUS.CANCELLED), 409, 'ORDER_ALREADY_CANCELLED');
      expectError(await asignar(pedido._id), 409, 'ORDER_ALREADY_CANCELLED');
    });

    it('responde 409 INVALID_STATUS_TRANSITION si se salta un paso del ciclo', async () => {
      const pedido = await crearPedido(cliente._id);

      expectError(await cambiarEstado(pedido._id, ORDER_STATUS.DELIVERED), 409, 'INVALID_STATUS_TRANSITION');
      // `assigned` solo se alcanza asignando un repartidor
      expectError(await cambiarEstado(pedido._id, ORDER_STATUS.ASSIGNED), 409, 'INVALID_STATUS_TRANSITION');
      expect((await request(app).get(`/api/orders/${pedido._id}`)).body.payload.status).to.equal(
        ORDER_STATUS.CREATED,
      );
    });

    it('si falla la actualización de la entrega, el pedido vuelve a su estado y se puede reintentar', async () => {
      const pedido = await crearPedido(cliente._id);
      await asignar(pedido._id);
      const original = deliveriesRepository.setStatusByOrder;
      deliveriesRepository.setStatusByOrder = async () => {
        throw new Error('conexión perdida');
      };

      let fallida;
      try {
        fallida = await cambiarEstado(pedido._id, ORDER_STATUS.CANCELLED);
      } finally {
        deliveriesRepository.setStatusByOrder = original;
      }

      expectError(fallida, 500, 'INTERNAL_SERVER_ERROR');
      expect(fallida.body.message).to.not.include('conexión perdida');
      expect((await request(app).get(`/api/orders/${pedido._id}`)).body.payload.status).to.equal(
        ORDER_STATUS.ASSIGNED,
      );
      await avanzar(pedido._id, ORDER_STATUS.CANCELLED);
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(true);
    });

    it('cancelar un pedido asignado cancela su entrega y libera al repartidor', async () => {
      const pedido = await crearPedido(cliente._id);
      await asignar(pedido._id);
      await avanzar(pedido._id, ORDER_STATUS.CANCELLED);

      expect((await DeliveryModel.findOne({ order: pedido._id })).status).to.equal(
        DELIVERY_STATUS.CANCELLED,
      );
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(true);
    });

    it('de dos cancelaciones simultáneas, la que llega tarde responde 409 ORDER_ALREADY_CANCELLED', async () => {
      const pedido = await crearPedido(cliente._id);
      const cancelar = () => cambiarEstado(pedido._id, ORDER_STATUS.CANCELLED);

      // La otra cancelación se completa entre la lectura y la escritura de esta
      let primera;
      const segunda = await conOtraPeticion(
        ordersRepository,
        'updateStatus',
        { antes: async () => { primera = await cancelar(); } },
        cancelar,
      );

      expect(primera.status).to.equal(200);
      expectError(segunda, 409, 'ORDER_ALREADY_CANCELLED');
    });
  });

  describe('POST /api/deliveries', () => {
    it('asigna el repartidor: crea la entrega, lo deja no disponible y el pedido pasa a assigned', async () => {
      const pedido = await crearPedido(cliente._id, { priority: 'high' });
      const response = await asignar(pedido._id);

      expect(response.status).to.equal(201);
      expect(response.body.payload).to.include({ status: DELIVERY_STATUS.ASSIGNED, priority: 'high' });
      expect(response.body.payload.order._id).to.equal(pedido._id);
      expect(response.body.payload.driver._id).to.equal(repartidor._id);
      expect((await request(app).get(`/api/orders/${pedido._id}`)).body.payload.status).to.equal(
        ORDER_STATUS.ASSIGNED,
      );
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(false);
    });

    it('responde 409 DRIVER_NOT_AVAILABLE si el repartidor ya tiene una entrega en curso', async () => {
      const primero = await crearPedido(cliente._id);
      const segundo = await crearPedido(cliente._id);
      await asignar(primero._id);

      expectError(await asignar(segundo._id), 409, 'DRIVER_NOT_AVAILABLE');
      expect((await request(app).get(`/api/orders/${segundo._id}`)).body.payload.status).to.equal(
        ORDER_STATUS.CREATED,
      );
      expect(await DeliveryModel.countDocuments()).to.equal(1);
    });

    it('responde 409 DELIVERY_ALREADY_ASSIGNED si el pedido ya tiene repartidor', async () => {
      const otro = await crearUsuario({ email: 'otro.repartidor@test.com', role: USER_ROLES.DRIVER });
      const pedido = await crearPedido(cliente._id);
      await asignar(pedido._id);

      expectError(await asignar(pedido._id, otro._id), 409, 'DELIVERY_ALREADY_ASSIGNED');
      expect((await UserModel.findById(otro._id)).isAvailable).to.equal(true);
    });

    it('dos asignaciones simultáneas del mismo repartidor: solo una lo obtiene', async () => {
      const primero = await crearPedido(cliente._id);
      const segundo = await crearPedido(cliente._id);

      const respuestas = await Promise.all([asignar(primero._id), asignar(segundo._id)]);
      const estados = respuestas.map((r) => r.status).sort();

      expect(estados).to.deep.equal([201, 409]);
      expectError(respuestas.find((r) => r.status === 409), 409, 'DRIVER_NOT_AVAILABLE');
      expect(await DeliveryModel.countDocuments()).to.equal(1);
    });

    it('dos repartidores simultáneos para el mismo pedido: solo uno queda asignado', async () => {
      const otro = await crearUsuario({ email: 'otro.repartidor@test.com', role: USER_ROLES.DRIVER });
      const pedido = await crearPedido(cliente._id);

      const respuestas = await Promise.all([asignar(pedido._id), asignar(pedido._id, otro._id)]);

      expect(respuestas.map((r) => r.status).sort()).to.deep.equal([201, 409]);
      expectError(respuestas.find((r) => r.status === 409), 409, 'DELIVERY_ALREADY_ASSIGNED');
      expect(await DeliveryModel.countDocuments()).to.equal(1);
      expect(await UserModel.countDocuments({ role: USER_ROLES.DRIVER, isAvailable: false })).to.equal(1);
    });

    it('responde 404 si el pedido o el repartidor no existen', async () => {
      const pedido = await crearPedido(cliente._id);

      expectError(await asignar(UNKNOWN_ID), 404, 'ORDER_NOT_FOUND');
      expectError(await asignar(pedido._id, UNKNOWN_ID), 404, 'USER_NOT_FOUND');
    });

    it('responde 400 INVALID_USER_ROLE si el usuario indicado no es repartidor', async () => {
      const pedido = await crearPedido(cliente._id);
      expectError(await asignar(pedido._id, cliente._id), 400, 'INVALID_USER_ROLE');
    });

    it('responde 400 VALIDATION_ERROR si faltan datos o los identificadores son inválidos', async () => {
      const pedido = await crearPedido(cliente._id);

      expectError(await request(app).post('/api/deliveries').send({}), 400, 'VALIDATION_ERROR');
      expectError(await asignar(pedido._id, 'abc'), 400, 'VALIDATION_ERROR');
      expectError(await asignar({ $ne: null }), 400, 'VALIDATION_ERROR');
    });

    it('si el pedido se cancela mientras se asigna, la asignación se deshace y el repartidor queda libre', async () => {
      const pedido = await crearPedido(cliente._id);
      // La cancelación ocurre justo después de guardarse la entrega y antes de asignar el pedido
      const original = deliveriesRepository.create;
      deliveriesRepository.create = async (datos) => {
        const entrega = await original.call(deliveriesRepository, datos);
        await avanzar(pedido._id, ORDER_STATUS.CANCELLED);
        return entrega;
      };

      let response;
      try {
        response = await asignar(pedido._id);
      } finally {
        deliveriesRepository.create = original;
      }

      expectError(response, 409, 'ORDER_ALREADY_CANCELLED');
      expect(await DeliveryModel.countDocuments({ driver: repartidor._id, status: DELIVERY_STATUS.ASSIGNED })).to.equal(0);
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(true);
    });

    it('si el pedido se cancela mientras se asigna y el repartidor toma otro pedido, deshacer la asignación no lo libera', async () => {
      const cancelado = await crearPedido(cliente._id);
      const otro = await crearPedido(cliente._id);
      // Justo después de guardarse la entrega: el pedido se cancela (eso libera al repartidor)
      // y el repartidor, ya libre, toma otro pedido
      const original = deliveriesRepository.create;
      let primera = true;
      let segunda;
      deliveriesRepository.create = async (datos) => {
        const entrega = await original.call(deliveriesRepository, datos);
        if (primera) {
          primera = false;
          await avanzar(cancelado._id, ORDER_STATUS.CANCELLED);
          segunda = await asignar(otro._id);
        }
        return entrega;
      };

      let response;
      try {
        response = await asignar(cancelado._id);
      } finally {
        deliveriesRepository.create = original;
      }

      expectError(response, 409, 'ORDER_ALREADY_CANCELLED');
      expect(segunda.status).to.equal(201);
      // El repartidor sigue ocupado con el otro pedido y no puede tomar un tercero
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(false);
      expectError(await asignar((await crearPedido(cliente._id))._id), 409, 'DRIVER_NOT_AVAILABLE');
      expect(await DeliveryModel.countDocuments({ driver: repartidor._id, status: DELIVERY_STATUS.ASSIGNED })).to.equal(1);
    });

    it('si el repartidor se elimina justo antes de reservarlo, responde 404 USER_NOT_FOUND', async () => {
      const pedido = await crearPedido(cliente._id);
      const original = usersRepository.reserveById;
      usersRepository.reserveById = async (...argumentos) => {
        usersRepository.reserveById = original;
        expect((await request(app).delete(`/api/users/${repartidor._id}`)).status).to.equal(200);
        return original.apply(usersRepository, argumentos);
      };

      let response;
      try {
        response = await asignar(pedido._id);
      } finally {
        usersRepository.reserveById = original;
      }

      expectError(response, 404, 'USER_NOT_FOUND');
      expect(await DeliveryModel.countDocuments()).to.equal(0);
    });

    it('si falla el paso del pedido a assigned, la asignación se deshace y se puede reintentar', async () => {
      const pedido = await crearPedido(cliente._id);
      const original = ordersRepository.updateStatus;
      ordersRepository.updateStatus = async () => {
        throw new Error('conexión perdida');
      };

      let fallida;
      try {
        fallida = await asignar(pedido._id);
      } finally {
        ordersRepository.updateStatus = original;
      }

      expectError(fallida, 500, 'INTERNAL_SERVER_ERROR');
      expect(await DeliveryModel.countDocuments()).to.equal(0);
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(true);
      expect((await asignar(pedido._id)).status).to.equal(201);
    });

    it('si el pedido de una entrega pendiente se cancela mientras se asigna, responde 409 ORDER_ALREADY_CANCELLED', async () => {
      const pedido = await crearPedido(cliente._id);
      const pendiente = await DeliveryModel.create({ order: pedido._id });
      const original = deliveriesRepository.assignDriver;
      deliveriesRepository.assignDriver = async (...argumentos) => {
        deliveriesRepository.assignDriver = original;
        await avanzar(pedido._id, ORDER_STATUS.CANCELLED);
        return original.apply(deliveriesRepository, argumentos);
      };

      let response;
      try {
        response = await asignar(pedido._id);
      } finally {
        deliveriesRepository.assignDriver = original;
      }

      expectError(response, 409, 'ORDER_ALREADY_CANCELLED');
      expect((await DeliveryModel.findById(pendiente._id)).driver).to.equal(null);
      expect((await UserModel.findById(repartidor._id)).isAvailable).to.equal(true);
    });

    it('si el pedido de una entrega pendiente se cancela después de asignarle el repartidor, la entrega queda cancelada y sin él', async () => {
      const pedido = await crearPedido(cliente._id);
      const pendiente = await DeliveryModel.create({ order: pedido._id });
      // La cancelación llega cuando la entrega ya tiene repartidor y el pedido aún no pasa a assigned
      const original = ordersRepository.updateStatus;
      ordersRepository.updateStatus = async (...argumentos) => {
        ordersRepository.updateStatus = original;
        await avanzar(pedido._id, ORDER_STATUS.CANCELLED);
        return original.apply(ordersRepository, argumentos);
      };

      let response;
      try {
        response = await asignar(pedido._id);
      } finally {
        ordersRepository.updateStatus = original;
      }

      expectError(response, 409, 'ORDER_ALREADY_CANCELLED');
      const entrega = await DeliveryModel.findById(pendiente._id);
      expect(entrega.status).to.equal(DELIVERY_STATUS.CANCELLED);
      expect(entrega.driver).to.equal(null);
      // Lo liberó la cancelación; puede tomar otro pedido y queda ocupado solo con ese
      expect((await asignar((await crearPedido(cliente._id))._id)).status).to.equal(201);
      expect(await DeliveryModel.countDocuments({ driver: repartidor._id })).to.equal(1);
    });

    it('completa una entrega pendiente creada por la carga de datos de prueba', async () => {
      await clearDatabase();
      // Sin repartidores en la carga, la entrega queda pendiente y el pedido en created
      await request(app).post('/api/users').send(validUser());
      const carga = await request(app).post('/api/mocks/generateData').send({ orders: 1, deliveries: 1 });
      expect(carga.status).to.equal(201);
      const pendiente = await DeliveryModel.findOne();
      expect(pendiente.status).to.equal(DELIVERY_STATUS.PENDING);
      const nuevo = await crearUsuario({ email: 'nuevo.repartidor@test.com', role: USER_ROLES.DRIVER });

      const response = await asignar(String(pendiente.order), nuevo._id);

      expect(response.status).to.equal(201);
      expect(response.body.payload._id).to.equal(String(pendiente._id));
      expect(response.body.payload.status).to.equal(DELIVERY_STATUS.ASSIGNED);
      expect(await DeliveryModel.countDocuments()).to.equal(1);
    });
  });

  describe('usuarios con pedidos o entregas', () => {
    it('responde 409 USER_HAS_RELATED_DATA al eliminar un cliente con pedidos', async () => {
      await crearPedido(cliente._id);

      expectError(await request(app).delete(`/api/users/${cliente._id}`), 409, 'USER_HAS_RELATED_DATA');
      expect((await request(app).get(`/api/users/${cliente._id}`)).status).to.equal(200);
    });

    it('responde 409 USER_HAS_RELATED_DATA al eliminar o cambiar de rol a un repartidor con entregas', async () => {
      const pedido = await crearPedido(cliente._id);
      await asignar(pedido._id);

      expectError(await request(app).delete(`/api/users/${repartidor._id}`), 409, 'USER_HAS_RELATED_DATA');
      expectError(
        await request(app).put(`/api/users/${repartidor._id}`).send({ role: USER_ROLES.USER }),
        409,
        'USER_HAS_RELATED_DATA',
      );
    });

    it('responde 409 USER_HAS_RELATED_DATA al eliminar o cambiar de rol a un repartidor reservado', async () => {
      // Estado intermedio de una asignación: el repartidor ya está reservado y la entrega aún no existe
      await UserModel.updateOne({ _id: repartidor._id }, { isAvailable: false });

      expectError(await request(app).delete(`/api/users/${repartidor._id}`), 409, 'USER_HAS_RELATED_DATA');
      expectError(
        await request(app).put(`/api/users/${repartidor._id}`).send({ role: USER_ROLES.USER }),
        409,
        'USER_HAS_RELATED_DATA',
      );
      expect((await request(app).get(`/api/users/${repartidor._id}`)).body.payload.role).to.equal(
        USER_ROLES.DRIVER,
      );
    });

    it('permite cambiar el nombre de un usuario con pedidos y eliminar a uno sin datos asociados', async () => {
      await crearPedido(cliente._id);

      const cambio = await request(app).put(`/api/users/${cliente._id}`).send({ firstName: 'Ana' });
      expect(cambio.status).to.equal(200);
      expect((await request(app).delete(`/api/users/${repartidor._id}`)).status).to.equal(200);
    });
  });
});
