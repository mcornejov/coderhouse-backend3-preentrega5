import { RESPONSE_STATUS } from '../constants/index.js';

/**
 * Envía una respuesta exitosa con el formato común de la API.
 * @param {import('express').Response} res
 * @param {unknown} payload
 * @param {number} [statusCode]
 */
export const sendSuccess = (res, payload, statusCode = 200) =>
  res.status(statusCode).json({ status: RESPONSE_STATUS.SUCCESS, payload });

/**
 * Envía una respuesta exitosa que solo lleva un mensaje (no hay datos que devolver).
 * @param {import('express').Response} res
 * @param {string} message
 */
export const sendMessage = (res, message) =>
  res.status(200).json({ status: RESPONSE_STATUS.SUCCESS, message });
