import mongoose from 'mongoose';
import { DELIVERY_PRIORITY, ORDER_LIMITS, ORDER_STATUS } from '../constants/index.js';

const orderItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: ORDER_LIMITS.ITEM_NAME_MAX_LENGTH },
    quantity: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

// El modelo solo describe la forma del documento: no calcula el total ni decide el estado.
const orderSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    items: {
      type: [orderItemSchema],
      required: true,
      validate: { validator: (items) => items.length > 0, message: 'El pedido necesita al menos un item' },
    },
    deliveryAddress: {
      type: String,
      required: true,
      trim: true,
      maxlength: ORDER_LIMITS.ADDRESS_MAX_LENGTH,
    },
    total: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.CREATED,
    },
    priority: {
      type: String,
      enum: Object.values(DELIVERY_PRIORITY),
      default: DELIVERY_PRIORITY.NORMAL,
    },
  },
  { timestamps: true },
);

orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ customer: 1 });

const OrderModel = mongoose.model('Order', orderSchema);

export default OrderModel;
