import { type Db, MongoClient } from 'mongodb';
import { ensureUserIndexes } from './users.ts';

export interface Database {
  db: Db;
  close: () => Promise<void>;
}

export async function connect(url: string, name: string): Promise<Database> {
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 10_000 });
  try {
    await client.connect();
    const db = client.db(name);
    await ensureUserIndexes(db);
    return { db, close: () => client.close() };
  } catch (error) {
    await client.close();
    throw error;
  }
}
