import { Router } from 'express';
import { ordersController } from '../controllers/orders.controller.js';

const router = Router();

router.get('/', ordersController.list);
router.get('/:oid', ordersController.getById);
router.post('/', ordersController.create);
router.patch('/:oid/status', ordersController.changeStatus);

export default router;
