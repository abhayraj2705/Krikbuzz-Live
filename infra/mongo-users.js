// Runs once, when the data volume is empty. The server gets its own user, limited to its own database.
db.getSiblingDB('krikbuzz').createUser({
  user: 'krikbuzz',
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [{ role: 'readWrite', db: 'krikbuzz' }],
});
