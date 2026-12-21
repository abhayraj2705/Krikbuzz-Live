import { LoginBody, SignupBody } from '@krikbuzz/contracts';
import { Router } from 'express';
import { validate } from '../../common/validate.ts';
import type { AuthService } from './auth.service.ts';

export function authRoutes(auth: AuthService) {
  const router = Router();

  router.post('/signup', async (req, res) => {
    res.status(201).json(await auth.signup(validate(SignupBody, req.body)));
  });

  router.post('/login', async (req, res) => {
    res.json(await auth.login(validate(LoginBody, req.body)));
  });

  return router;
}
