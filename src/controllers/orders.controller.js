import { ordersService } from '../services/orders.service.js';
import { sendSuccess } from '../utils/responses.js';

/**
 * Puerta de entrada HTTP de pedidos: toma los datos de la petición, delega en el service
 * y arma la respuesta. Los errores llegan solos al middleware de errores (Express 5).
 */
export class OrdersController {
  #service;

  /** @param {object} service objeto con la interfaz de OrdersService */
  constructor(service) {
    this.#service = service;
  }

  list = async (req, res) => {
    sendSuccess(res, await this.#service.list({ status: req.query.status }));
  };

  getById = async (req, res) => {
    sendSuccess(res, await this.#service.getById(req.params.oid));
  };

  create = async (req, res) => {
    sendSuccess(res, await this.#service.create(req.body), 201);
  };

  changeStatus = async (req, res) => {
    sendSuccess(res, await this.#service.changeStatus(req.params.oid, req.body));
  };
}

export const ordersController = new OrdersController(ordersService);
