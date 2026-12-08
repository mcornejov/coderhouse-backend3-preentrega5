import { ordersRepository } from '../repositories/orders.repository.js';
import { usersRepository } from '../repositories/users.repository.js';
import { deliveriesRepository } from '../repositories/deliveries.repository.js';
import {
  DEFAULT_ORDER_STATUS,
  DELIVERY_FINAL_STATUSES,
  DELIVERY_PRIORITY,
  DELIVERY_STATUS_FOR_ORDER,
  ORDER_LIMITS,
  ORDER_STATUS,
  ORDER_TRANSITIONS,
  USER_ROLES,
} from '../constants/index.js';
import { AppError, ERRORS } from '../errors/index.js';
import { calculateOrderTotal } from '../utils/orders.js';
import { logger as appLogger } from '../utils/logger.js';
import {
  hasLetterOrDigit,
  isNonNegativeNumber,
  isPlainObject,
  isTextBetween,
  pickDefined,
} from '../utils/validators.js';

const STATUSES = Object.values(ORDER_STATUS);
const PRIORITIES = Object.values(DELIVERY_PRIORITY);
const ITEM_FIELDS = Object.freeze(['name', 'quantity', 'price']);
// Error con que se responde al intentar modificar un pedido que ya terminó
const FINAL_STATUS_ERRORS = Object.freeze({
  [ORDER_STATUS.DELIVERED]: ERRORS.ORDER_ALREADY_DELIVERED,
  [ORDER_STATUS.CANCELLED]: ERRORS.ORDER_ALREADY_CANCELLED,
});

/**
 * Reglas de negocio de pedidos. No conoce Express ni Mongoose: comunica los problemas
 * lanzando un AppError con la entrada del diccionario que corresponde.
 */
export class OrdersService {
  #repository;
  #users;
  #deliveries;
  #logger;

  /**
   * @param {object} repository objeto con la interfaz de OrdersRepository
   * @param {{ usersRepository: object, deliveriesRepository: object, logger?: object }} dependencias
   *   `logger`: destino del registro de eventos; por defecto, el logger de la aplicación
   */
  constructor(
    repository,
    { usersRepository: users, deliveriesRepository: deliveries, logger = appLogger },
  ) {
    this.#repository = repository;
    this.#users = users;
    this.#deliveries = deliveries;
    this.#logger = logger;
  }

  /**
   * @param {{ status?: string }} [query] estado por el que filtrar; sin él devuelve todos
   * @returns {Promise<object[]>}
   * @throws {AppError} INVALID_ORDER_STATUS si el estado no existe
   */
  async list(query = {}) {
    const { status } = query;
    if (status === undefined) return this.#repository.getAll();
    this.#assertKnownStatus(status);
    return this.#repository.getAll({ status });
  }

  /**
   * @param {string} id
   * @returns {Promise<object>}
   * @throws {AppError} INVALID_ID u ORDER_NOT_FOUND
   */
  async getById(id) {
    if (!this.#repository.isValidId(id)) throw new AppError(ERRORS.INVALID_ID);
    const pedido = await this.#repository.getById(id);
    if (!pedido) throw new AppError(ERRORS.ORDER_NOT_FOUND);
    return pedido;
  }

  /**
   * Crea un pedido para un cliente existente. El total se calcula a partir de los items y el
   * pedido nace en estado `created`; ninguno de los dos se recibe del cliente.
   *
   * @param {unknown} body `{ customer, items, deliveryAddress, priority? }`
   * @returns {Promise<object>} el pedido creado
   * @throws {AppError} VALIDATION_ERROR, ORDER_ITEMS_REQUIRED, USER_NOT_FOUND o INVALID_USER_ROLE
   */
  async create(body) {
    if (!isPlainObject(body)) {
      throw new AppError(ERRORS.VALIDATION_ERROR, 'El cuerpo de la petición debe ser un objeto JSON');
    }
    const { customer, items, deliveryAddress, priority } = body;

    if (!Array.isArray(items) || items.length === 0) throw new AppError(ERRORS.ORDER_ITEMS_REQUIRED);
    this.#assertValidOrderData({ customer, items, deliveryAddress, priority });

    const cliente = await this.#users.getById(customer);
    if (!cliente) {
      throw new AppError(
        ERRORS.USER_NOT_FOUND,
        'No se encontró el usuario indicado para crear el pedido',
      );
    }
    if (cliente.role !== USER_ROLES.USER) {
      throw new AppError(
        ERRORS.INVALID_USER_ROLE,
        `Solo un usuario con rol ${USER_ROLES.USER} puede ser el cliente de un pedido`,
      );
    }

    const itemsLimpios = items.map((item) => pickDefined(item, ITEM_FIELDS));
    const pedido = await this.#repository.create({
      customer,
      items: itemsLimpios,
      deliveryAddress: deliveryAddress.trim(),
      priority: priority ?? DELIVERY_PRIORITY.NORMAL,
      total: calculateOrderTotal(itemsLimpios),
      status: DEFAULT_ORDER_STATUS,
    });

    // Si el cliente fue eliminado o cambió de rol mientras se guardaba el pedido, el pedido no
    // debe quedar
    const vigente = await this.#users.getById(customer);
    if (vigente?.role !== USER_ROLES.USER) {
      await this.#repository.deleteById(pedido._id);
      this.#logger.warning(
        `Pedido ${pedido._id} descartado: su cliente ${customer} fue eliminado o cambió de rol mientras se creaba`,
      );
      if (!vigente) {
        throw new AppError(
          ERRORS.USER_NOT_FOUND,
          'No se encontró el usuario indicado para crear el pedido',
        );
      }
      throw new AppError(
        ERRORS.INVALID_USER_ROLE,
        `Solo un usuario con rol ${USER_ROLES.USER} puede ser el cliente de un pedido`,
      );
    }

    this.#logger.info(`Pedido creado: ${pedido._id} (cliente ${customer}, total ${pedido.total})`);
    return pedido;
  }

  /**
   * Cambia el estado de un pedido respetando ORDER_TRANSITIONS. Mantiene coherente la entrega
   * del pedido y, cuando el pedido termina, deja libre a su repartidor.
   *
   * @param {string} id
   * @param {unknown} body `{ status }`
   * @returns {Promise<object>} el pedido actualizado
   * @throws {AppError} INVALID_ID, INVALID_ORDER_STATUS, ORDER_NOT_FOUND, ORDER_ALREADY_DELIVERED,
   *   ORDER_ALREADY_CANCELLED o INVALID_STATUS_TRANSITION
   */
  async changeStatus(id, body) {
    if (!this.#repository.isValidId(id)) throw new AppError(ERRORS.INVALID_ID);
    const nuevo = isPlainObject(body) ? body.status : undefined;
    this.#assertKnownStatus(nuevo);

    const pedido = await this.#repository.getById(id);
    if (!pedido) throw new AppError(ERRORS.ORDER_NOT_FOUND);

    const actual = pedido.status;
    if (FINAL_STATUS_ERRORS[actual]) throw new AppError(FINAL_STATUS_ERRORS[actual]);

    const permitidos = ORDER_TRANSITIONS[actual];
    if (!permitidos.includes(nuevo)) {
      throw new AppError(
        ERRORS.INVALID_STATUS_TRANSITION,
        `Un pedido en estado ${actual} solo puede pasar a: ${permitidos.join(', ')}`,
      );
    }

    // El cambio solo se aplica si el pedido sigue en el estado que se leyó
    const actualizado = await this.#repository.updateStatus(id, actual, nuevo);
    if (!actualizado) {
      // Entre la lectura y el cambio, otra petición lo cambió de estado
      const vigente = await this.#repository.getById(id);
      if (FINAL_STATUS_ERRORS[vigente?.status]) throw new AppError(FINAL_STATUS_ERRORS[vigente.status]);
      throw new AppError(
        ERRORS.INVALID_STATUS_TRANSITION,
        'El pedido cambió de estado mientras se procesaba la petición',
      );
    }

    try {
      await this.#syncDelivery(id, nuevo);
    } catch (error) {
      // Si la entrega no se pudo actualizar, el pedido vuelve a su estado anterior para que
      // la operación se pueda reintentar
      await this.#repository.updateStatus(id, nuevo, actual);
      this.#logger.warning(
        `Pedido ${id}: no se pudo actualizar su entrega y el estado volvió a ${actual}`,
      );
      throw error;
    }

    this.#logger.info(`Pedido ${id}: estado ${actual} → ${nuevo}`);
    return actualizado;
  }

  /** Lleva la entrega del pedido al estado que corresponde y libera al repartidor si terminó. */
  async #syncDelivery(orderId, orderStatus) {
    const deliveryStatus = DELIVERY_STATUS_FOR_ORDER[orderStatus];
    if (!deliveryStatus) return;

    const entrega = await this.#deliveries.setStatusByOrder(orderId, deliveryStatus);
    if (entrega?.driver && DELIVERY_FINAL_STATUSES.includes(deliveryStatus)) {
      await this.#users.setAvailability([entrega.driver], true);
    }
  }

  #assertKnownStatus(status) {
    if (!STATUSES.includes(status)) {
      throw new AppError(
        ERRORS.INVALID_ORDER_STATUS,
        `El estado indicado no es válido para un pedido. Estados válidos: ${STATUSES.join(', ')}`,
      );
    }
  }

  #assertValidOrderData({ customer, items, deliveryAddress, priority }) {
    const problemas = [];
    const {
      ADDRESS_MIN_LENGTH,
      ADDRESS_MAX_LENGTH,
      ITEM_NAME_MAX_LENGTH,
      MAX_ITEMS,
      MAX_ITEM_QUANTITY,
      MAX_ITEM_PRICE,
    } = ORDER_LIMITS;

    if (!this.#users.isValidId(customer)) {
      problemas.push('customer debe ser el identificador de un usuario');
    }
    if (
      !isTextBetween(deliveryAddress, ADDRESS_MIN_LENGTH, ADDRESS_MAX_LENGTH) ||
      !hasLetterOrDigit(deliveryAddress)
    ) {
      problemas.push(
        `deliveryAddress debe ser un texto de ${ADDRESS_MIN_LENGTH} a ${ADDRESS_MAX_LENGTH} caracteres`,
      );
    }
    if (priority !== undefined && !PRIORITIES.includes(priority)) {
      problemas.push(`priority debe ser uno de: ${PRIORITIES.join(', ')}`);
    }
    if (items.length > MAX_ITEMS) {
      problemas.push(`items admite como máximo ${MAX_ITEMS} elementos`);
    }

    const itemsValidos = items.every(
      (item) =>
        isPlainObject(item) &&
        isTextBetween(item.name, 1, ITEM_NAME_MAX_LENGTH) &&
        Number.isSafeInteger(item.quantity) &&
        item.quantity >= 1 &&
        item.quantity <= MAX_ITEM_QUANTITY &&
        isNonNegativeNumber(item.price) &&
        item.price <= MAX_ITEM_PRICE,
    );
    if (!itemsValidos) {
      problemas.push(
        `cada item debe tener name (texto), quantity (entero de 1 a ${MAX_ITEM_QUANTITY}) y price (número de 0 a ${MAX_ITEM_PRICE})`,
      );
    }

    if (problemas.length > 0) {
      throw new AppError(ERRORS.VALIDATION_ERROR, `Datos inválidos: ${problemas.join('; ')}`, {
        details: problemas,
      });
    }
  }
}

export const ordersService = new OrdersService(ordersRepository, {
  usersRepository,
  deliveriesRepository,
});
