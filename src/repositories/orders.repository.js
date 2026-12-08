import OrderModel from '../models/order.model.js';
import { LIST_MAX_RESULTS } from '../constants/index.js';
import { isObjectId } from './objectId.js';

const PUBLIC_PROJECTION = '-__v';
const DEFAULT_SORT = { createdAt: -1, _id: -1 };
// Datos del cliente que acompañan a cada pedido; nunca su contraseña
const CUSTOMER_SUMMARY = { path: 'customer', select: 'firstName lastName email' };

/**
 * Acceso a datos de pedidos. Es la única capa de pedidos que conoce Mongoose.
 */
export class OrdersRepository {
  #model;

  /** @param {import('mongoose').Model} model modelo de Mongoose de pedidos */
  constructor(model) {
    this.#model = model;
  }

  /** Nombre de la colección de MongoDB donde se guardan los documentos. */
  get collectionName() {
    return this.#model.collection.name;
  }

  /**
   * @param {unknown} id
   * @returns {boolean} true si el valor puede ser un identificador de pedido
   */
  isValidId(id) {
    return isObjectId(id);
  }

  /**
   * Lista pedidos, del más nuevo al más antiguo, con el resumen de su cliente.
   * @param {{ status?: string }} [criterios] sin `status` devuelve los de cualquier estado
   * @returns {Promise<object[]>}
   */
  async getAll({ status } = {}) {
    const filtro = status === undefined ? {} : { status };

    return this.#model
      .find(filtro)
      .select(PUBLIC_PROJECTION)
      .populate(CUSTOMER_SUMMARY)
      .sort(DEFAULT_SORT)
      .limit(LIST_MAX_RESULTS)
      .lean();
  }

  /**
   * @param {string} id
   * @returns {Promise<object|null>} el pedido con el resumen de su cliente, o null
   */
  async getById(id) {
    return this.#model.findById(id).select(PUBLIC_PROJECTION).populate(CUSTOMER_SUMMARY).lean();
  }

  /**
   * @param {object} datos datos ya validados por el service
   * @returns {Promise<object>} el pedido creado, con el resumen de su cliente
   */
  async create(datos) {
    const documento = await this.#model.create(datos);
    return this.getById(documento._id);
  }

  /**
   * Cambia el estado de un pedido solo si sigue en el estado esperado, en una sola operación:
   * si otra petición lo cambió antes, no se modifica nada.
   * @param {string|object} id
   * @param {string} from estado en que debe estar el pedido
   * @param {string} to estado nuevo
   * @returns {Promise<object|null>} el pedido actualizado, o null si no estaba en `from`
   */
  async updateStatus(id, from, to) {
    return this.#model
      .findOneAndUpdate({ _id: id, status: from }, { $set: { status: to } }, { returnDocument: 'after' })
      .select(PUBLIC_PROJECTION)
      .populate(CUSTOMER_SUMMARY)
      .lean();
  }

  /**
   * @param {string|object} id
   * @returns {Promise<void>}
   */
  async deleteById(id) {
    await this.#model.deleteOne({ _id: id });
  }

  /**
   * @param {string|object} customerId
   * @returns {Promise<boolean>} true si el usuario tiene al menos un pedido
   */
  async existsByCustomer(customerId) {
    return (await this.#model.exists({ customer: customerId })) !== null;
  }

  /**
   * Inserta varios pedidos de una vez.
   * @param {object[]} pedidos datos ya validados
   * @returns {Promise<object[]>} los pedidos creados, en el mismo orden, sin poblar
   */
  async insertMany(pedidos) {
    const documentos = await this.#model.insertMany(pedidos);
    return documentos.map((documento) => {
      const { __v, ...pedido } = documento.toObject();
      return pedido;
    });
  }

  /**
   * Cambia el estado de varios pedidos. Solo cambia los que siguen en el estado esperado.
   * @param {Array<string|object>} ids
   * @param {{ from: string, to: string }} estados estado en que deben estar y estado en que quedan
   * @returns {Promise<number>} cantidad de pedidos modificados
   */
  async setStatus(ids, { from, to }) {
    const resultado = await this.#model.updateMany(
      { _id: { $in: ids }, status: from },
      { $set: { status: to } },
    );
    return resultado.modifiedCount;
  }
}

export const ordersRepository = new OrdersRepository(OrderModel);
