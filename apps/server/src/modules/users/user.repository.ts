import { hash } from '@node-rs/argon2';
import { type Db, MongoServerError, ObjectId } from 'mongodb';
import type { NewUser, User, UserDoc } from './user.model.ts';

export type UserRepository = ReturnType<typeof createUserRepository>;

/** All reads and writes of the users collection. */
export function createUserRepository(db: Db) {
  const users = db.collection<UserDoc>('users');

  return {
    ensureIndexes: () => users.createIndex({ email: 1 }, { unique: true }),

    findByEmail: (email: string) => users.findOne({ email }),

    findById: (id: string) => (ObjectId.isValid(id) ? users.findOne({ _id: new ObjectId(id) }) : Promise.resolve(null)),

    /** Returns null when the email is taken. The unique index decides, so simultaneous signups are safe. */
    async createFan({ email, password, name }: NewUser): Promise<User | null> {
      const user: User = {
        _id: new ObjectId(),
        email,
        passwordHash: await hash(password), // argon2id is the library default
        name,
        role: 'fan',
        createdAt: new Date(),
      };
      try {
        await users.insertOne(user);
        return user;
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) return null;
        throw error;
      }
    },

    /** Creates the admin, or promotes an existing account and resets its password. */
    async upsertAdmin({ email, password, name }: NewUser): Promise<void> {
      await users.updateOne(
        { email },
        {
          $set: { passwordHash: await hash(password), name, role: 'admin' },
          $setOnInsert: { createdAt: new Date() },
        },
        { upsert: true },
      );
    },
  };
}
