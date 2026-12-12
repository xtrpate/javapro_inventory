import { Router } from 'express';
import { admin, authenticate } from './auth.js';
import { movementInput, postMovement, productMovementInput } from './movements.js';
import { integer } from './validation.js';

export function inventoryWriteRouter() {
  const router = Router();
  function post(normalize) {
    return async (req, res) => {
      const result = await postMovement(normalize(req), req.user.id, true);
      res.status(result.replayed ? 200 : 201).json(result);
    };
  }
  router.post('/movements', authenticate, admin, post(req => movementInput(req.body ?? {})));
  router.post('/products/:id/movements', authenticate, admin, post(req => productMovementInput(
    integer(req.params.id, 'Product', { max: 4294967295 }), req.body ?? {},
  )));
  return router;
}
