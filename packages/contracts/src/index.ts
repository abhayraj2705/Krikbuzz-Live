import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const SignupBody = z.object({
  email,
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(50),
});

export const LoginBody = z.object({
  email,
  password: z.string().min(1).max(128),
});

export type Role = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface AuthReply {
  token: string;
  user: PublicUser;
}

export interface ErrorReply {
  error: { code: string; message: string };
}
