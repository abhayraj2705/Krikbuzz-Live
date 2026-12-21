// Creates the admin, or resets its password: ADMIN_EMAIL=... ADMIN_PASSWORD=... node dist/seed-admin.js
import { SignupBody } from '@krikbuzz/contracts';
import { loadConfig } from './config.ts';
import { connect } from './db.ts';
import { seedAdmin } from './users.ts';

const admin = SignupBody.parse({
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
  name: 'Admin',
});
const config = loadConfig(process.env);
const { db, close } = await connect(config.mongoUrl, config.mongoDb);
await seedAdmin(db, admin);
await close();
console.log(`Admin ready: ${admin.email}`);
