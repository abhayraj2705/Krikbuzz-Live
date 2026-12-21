import { connect as connectStore, type Store } from '@krikbuzz/store';
import { createUserRepository } from '../modules/users/user.repository.ts';

export type Database = Store;

/** Connects and makes sure every index the server relies on exists. */
export async function connect(url: string, name: string): Promise<Database> {
  const store = await connectStore(url, name);
  try {
    await createUserRepository(store.db).ensureIndexes();
    return store;
  } catch (error) {
    await store.close();
    throw error;
  }
}
