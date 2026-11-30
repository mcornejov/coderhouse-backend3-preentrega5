import { Router } from 'express';
import { usersController } from '../controllers/users.controller.js';

const router = Router();

router.get('/', usersController.list);
router.get('/:uid', usersController.getById);
router.post('/', usersController.create);
router.put('/:uid', usersController.update);
router.delete('/:uid', usersController.remove);

export default router;
