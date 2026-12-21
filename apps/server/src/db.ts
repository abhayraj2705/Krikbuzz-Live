import { connect as connectStore, type Store } from '@krikbuzz/store';
import { ensureUserIndexes } from './users.ts';

export type Database = Store;

export async function connect(url: string, name: string): Promise<Database> {
  const store = await connectStore(url, name);
  try {
    await ensureUserIndexes(store.db);
    return store;
  } catch (error) {
    await store.close();
    throw error;
  }
}
