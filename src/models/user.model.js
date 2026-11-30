import mongoose from 'mongoose';
import { DEFAULT_USER_ROLE, USER_LIMITS, USER_ROLES } from '../constants/index.js';

// El modelo solo describe la forma del documento. El hash de la contraseña y la
// verificación de email duplicado se resuelven en el service.
const userSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true, trim: true, maxlength: USER_LIMITS.NAME_MAX_LENGTH },
    lastName: { type: String, required: true, trim: true, maxlength: USER_LIMITS.NAME_MAX_LENGTH },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: USER_LIMITS.EMAIL_MAX_LENGTH,
    },
    // Hash de la contraseña. No se incluye en las consultas salvo que se pida de forma explícita.
    password: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: Object.values(USER_ROLES),
      default: DEFAULT_USER_ROLE,
    },
    // Solo tiene sentido para repartidores: indica si puede tomar una entrega nueva
    isAvailable: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const UserModel = mongoose.model('User', userSchema);

export default UserModel;
