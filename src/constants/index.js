// Valores fijos del dominio de ShipNow. Todo rol, estado o límite que el código necesite comparar
// se importa desde aquí; ningún archivo escribe estos textos a mano.
// Los objetos están congelados: un cambio accidental en tiempo de ejecución lanza un error.

/** Entornos de ejecución admitidos en NODE_ENV. */
export const ENVIRONMENTS = Object.freeze({
  DEVELOPMENT: 'development',
  TEST: 'test',
  PRODUCTION: 'production',
});

/** Roles de usuario. */
export const USER_ROLES = Object.freeze({
  ADMIN: 'admin',
  USER: 'user',
  DRIVER: 'driver',
  STORE: 'store',
});

/** Rol que recibe un usuario cuando no se indica otro. */
export const DEFAULT_USER_ROLE = USER_ROLES.USER;

/** Estados de un producto. El estado se deriva del stock: no se recibe desde el cliente. */
export const PRODUCT_STATUS = Object.freeze({
  AVAILABLE: 'available',
  OUT_OF_STOCK: 'out_of_stock',
});

/** Estados de un pedido, en el orden en que avanza. */
export const ORDER_STATUS = Object.freeze({
  CREATED: 'created',
  ASSIGNED: 'assigned',
  PICKED_UP: 'picked_up',
  IN_TRANSIT: 'in_transit',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

/** Estados de una entrega. PENDING: todavía no tiene repartidor. */
export const DELIVERY_STATUS = Object.freeze({
  PENDING: 'pending',
  ASSIGNED: 'assigned',
  IN_TRANSIT: 'in_transit',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

/** Prioridad de un pedido y de su entrega. */
export const DELIVERY_PRIORITY = Object.freeze({
  LOW: 'low',
  NORMAL: 'normal',
  HIGH: 'high',
});

/** Estado con que nace un pedido. */
export const DEFAULT_ORDER_STATUS = ORDER_STATUS.CREATED;

/**
 * Estados a los que puede pasar un pedido desde cada estado, cuando se cambia a mano.
 * El paso de `created` a `assigned` no está aquí: ocurre al asignarle un repartidor.
 */
export const ORDER_TRANSITIONS = Object.freeze({
  [ORDER_STATUS.CREATED]: Object.freeze([ORDER_STATUS.CANCELLED]),
  [ORDER_STATUS.ASSIGNED]: Object.freeze([ORDER_STATUS.PICKED_UP, ORDER_STATUS.CANCELLED]),
  [ORDER_STATUS.PICKED_UP]: Object.freeze([ORDER_STATUS.IN_TRANSIT]),
  [ORDER_STATUS.IN_TRANSIT]: Object.freeze([ORDER_STATUS.DELIVERED]),
  [ORDER_STATUS.DELIVERED]: Object.freeze([]),
  [ORDER_STATUS.CANCELLED]: Object.freeze([]),
});

/** Estado que toma la entrega de un pedido cuando el pedido llega a cada estado. */
export const DELIVERY_STATUS_FOR_ORDER = Object.freeze({
  [ORDER_STATUS.IN_TRANSIT]: DELIVERY_STATUS.IN_TRANSIT,
  [ORDER_STATUS.DELIVERED]: DELIVERY_STATUS.DELIVERED,
  [ORDER_STATUS.CANCELLED]: DELIVERY_STATUS.CANCELLED,
});

/** Estados de entrega que dejan libre a su repartidor. */
export const DELIVERY_FINAL_STATUSES = Object.freeze([
  DELIVERY_STATUS.DELIVERED,
  DELIVERY_STATUS.CANCELLED,
]);

/** Límites de los datos de un pedido. */
export const ORDER_LIMITS = Object.freeze({
  ITEM_NAME_MAX_LENGTH: 100,
  ADDRESS_MIN_LENGTH: 5,
  ADDRESS_MAX_LENGTH: 200,
  MAX_ITEMS: 50,
  MAX_ITEM_QUANTITY: 1000,
  MAX_ITEM_PRICE: 100_000_000,
});

/** Reglas del módulo de datos de prueba (mocks). */
export const MOCK_LIMITS = Object.freeze({
  // Cantidad que se genera cuando la petición no indica ?qty=
  DEFAULT_QUANTITY: 50,
  // Máximo por tipo de dato en una sola petición
  MAX_QUANTITY: 100,
  // Proporción de repartidores entre los usuarios generados
  DRIVER_RATIO: 0.3,
});

/** Contraseña (antes del hash) de todos los usuarios de prueba. */
export const MOCK_USER_PASSWORD = 'coder123';

/** Valor del filtro ?status= que pide los productos de todos los estados. */
export const PRODUCT_STATUS_FILTER_ALL = 'all';

/** Límites de los datos de un producto. */
export const PRODUCT_LIMITS = Object.freeze({
  NAME_MIN_LENGTH: 2,
  NAME_MAX_LENGTH: 100,
  DESCRIPTION_MAX_LENGTH: 500,
});

/** Límites de los datos de un usuario. */
export const USER_LIMITS = Object.freeze({
  NAME_MAX_LENGTH: 100,
  EMAIL_MAX_LENGTH: 254,
  PASSWORD_MIN_LENGTH: 8,
  // bcrypt solo considera los primeros 72 bytes de la contraseña
  PASSWORD_MAX_BYTES: 72,
});

/** Costo del hash de contraseñas (rondas de bcrypt). */
export const PASSWORD_SALT_ROUNDS = 10;

/** Cantidad máxima de documentos que devuelve un listado. */
export const LIST_MAX_RESULTS = 100;

/** Tamaño máximo del cuerpo JSON de una petición. */
export const JSON_BODY_LIMIT = '100kb';

/** Niveles de log de la aplicación, del más grave al más detallado. */
export const LOG_LEVEL = Object.freeze({
  FATAL: 'fatal',
  ERROR: 'error',
  WARNING: 'warning',
  INFO: 'info',
  HTTP: 'http',
  DEBUG: 'debug',
});

/**
 * Prioridad de cada nivel para Winston: el número menor es el más grave. Un logger configurado
 * en un nivel registra ese nivel y todos los de número menor (con `info`: info, warning, error
 * y fatal, pero no http ni debug).
 */
export const LOG_LEVEL_PRIORITY = Object.freeze({
  [LOG_LEVEL.FATAL]: 0,
  [LOG_LEVEL.ERROR]: 1,
  [LOG_LEVEL.WARNING]: 2,
  [LOG_LEVEL.INFO]: 3,
  [LOG_LEVEL.HTTP]: 4,
  [LOG_LEVEL.DEBUG]: 5,
});

/** Valor del campo `status` en las respuestas de la API. */
export const RESPONSE_STATUS = Object.freeze({
  SUCCESS: 'success',
  ERROR: 'error',
});
