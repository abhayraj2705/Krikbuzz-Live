// Makes a VAPID key pair for wicket alerts. Run once: node apps/worker/scripts/vapid-keys.mjs
// Put both lines in infra/.env. The private key is a secret: never commit it.
import { createECDH } from 'node:crypto';

const ecdh = createECDH('prime256v1');
ecdh.generateKeys();
console.log(`VAPID_PUBLIC_KEY=${ecdh.getPublicKey().toString('base64url')}`);
console.log(`VAPID_PRIVATE_KEY=${ecdh.getPrivateKey().toString('base64url')}`);
