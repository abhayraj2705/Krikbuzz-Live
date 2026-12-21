import { hash } from '@node-rs/argon2';
import type { PublicUser, Role } from '@krikbuzz/contracts';
import { type Db, MongoServerError, ObjectId, type WithId } from 'mongodb';

export interface UserDoc {
  email: string;
  passwordHash: string;
  name: string;
  role: Role;
  createdAt: Date;
}

export const users = (db: Db) => db.collection<UserDoc>('users');

export const ensureUserIndexes = (db: Db) => users(db).createIndex({ email: 1 }, { unique: true });

export const toPublic = (user: WithId<UserDoc>): PublicUser => ({
  id: user._id.toHexString(),
  email: user.email,
  name: user.name,
  role: user.role,
});

interface NewUser {
  email: string;
  password: string;
  name: string;
}

/** Returns null when the email is already taken. The unique index decides, so races are safe. */
export async function createFan(db: Db, { email, password, name }: NewUser): Promise<WithId<UserDoc> | null> {
  const user = {
    _id: new ObjectId(),
    email,
    passwordHash: await hash(password), // argon2id is the library default
    name,
    role: 'fan' as const,
    createdAt: new Date(),
  };
  try {
    await users(db).insertOne(user);
    return user;
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return null;
    throw error;
  }
}

/** Creates the admin, or promotes an existing account and resets its password. */
export async function seedAdmin(db: Db, { email, password, name }: NewUser): Promise<void> {
  await users(db).updateOne(
    { email },
    {
      $set: { passwordHash: await hash(password), name, role: 'admin' },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true },
  );
}
