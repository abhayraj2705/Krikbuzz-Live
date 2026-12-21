import type { PublicUser, Role } from '@krikbuzz/contracts';
import type { WithId } from 'mongodb';

export interface UserDoc {
  email: string;
  passwordHash: string;
  name: string;
  role: Role;
  createdAt: Date;
}

export type User = WithId<UserDoc>;

export interface NewUser {
  email: string;
  password: string;
  name: string;
}

/** What clients may see: never the password hash. */
export const toPublicUser = (user: User): PublicUser => ({
  id: user._id.toHexString(),
  email: user.email,
  name: user.name,
  role: user.role,
});
