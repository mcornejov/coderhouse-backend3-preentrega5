import { usersService } from '../services/users.service.js';
import { sendSuccess } from '../utils/responses.js';

/**
 * Puerta de entrada HTTP de usuarios: toma los datos de la petición, delega en el service
 * y arma la respuesta. Los errores llegan solos al middleware de errores (Express 5).
 */
export class UsersController {
  #service;

  /** @param {object} service objeto con la interfaz de UsersService */
  constructor(service) {
    this.#service = service;
  }

  list = async (req, res) => {
    sendSuccess(res, await this.#service.list({ role: req.query.role }));
  };

  getById = async (req, res) => {
    sendSuccess(res, await this.#service.getById(req.params.uid));
  };

  create = async (req, res) => {
    sendSuccess(res, await this.#service.create(req.body), 201);
  };

  update = async (req, res) => {
    sendSuccess(res, await this.#service.update(req.params.uid, req.body));
  };

  remove = async (req, res) => {
    sendSuccess(res, await this.#service.remove(req.params.uid));
  };
}

export const usersController = new UsersController(usersService);
