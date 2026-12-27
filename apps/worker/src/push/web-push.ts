/**
 * Web Push with Node's own crypto: the message is encrypted for the browser (RFC 8291, aes128gcm from RFC 8188)
 * and the request is signed for the push service with VAPID (RFC 8292). No library: it is about a hundred lines,
 * and the tests check it against the RFC's worked example.
 */
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { isPushEndpoint } from '@krikbuzz/contracts';

export interface PushKeys {
  /** The browser's P-256 public key, base64url, as the subscription gives it. */
  p256dh: string;
  /** The browser's 16-byte auth secret, base64url. */
  auth: string;
}

export interface PushSubscriptionInfo {
  endpoint: string;
  keys: PushKeys;
}

export interface VapidKeys {
  /** Uncompressed P-256 point, base64url. The web app subscribes with it. */
  publicKey: string;
  /** The private scalar, base64url. Secret: the worker signs with it. */
  privateKey: string;
}

/** Records are at most this size. A wicket message is far smaller, so it is always one record. */
const RECORD_SIZE = 4096;
/** Seconds a push service may hold a message for a phone that is offline. A wicket is old news after that. */
const TTL_SECONDS = 120;
const JWT_LIFETIME_S = 12 * 3600;

export function generateVapidKeys(): VapidKeys {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: ecdh.getPrivateKey().toString('base64url') };
}

/**
 * Encrypts a message for one browser. `serverPrivateKey` and `salt` are for tests only: real messages use a
 * fresh key pair and salt every time, as the RFC requires.
 */
export function encryptPayload(
  plaintext: string,
  keys: PushKeys,
  fixed: { serverPrivateKey?: Buffer; salt?: Buffer } = {},
): Buffer {
  const uaPublic = Buffer.from(keys.p256dh, 'base64url');
  const auth = Buffer.from(keys.auth, 'base64url');
  const server = createECDH('prime256v1');
  if (fixed.serverPrivateKey) server.setPrivateKey(fixed.serverPrivateKey);
  else server.generateKeys();
  const asPublic = server.getPublicKey();
  const salt = fixed.salt ?? randomBytes(16);

  const secret = server.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', secret, auth, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  // One record, so it is the last: the plaintext, then the delimiter 2, with no padding.
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, sealed]);
}

/** The Authorization header for a push service: a signed JWT naming it, and our public key. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now: number): string {
  const publicKey = Buffer.from(keys.publicKey, 'base64url');
  const privateKey = createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: keys.privateKey,
      x: publicKey.subarray(1, 33).toString('base64url'),
      y: publicKey.subarray(33, 65).toString('base64url'),
    },
    format: 'jwk',
  });
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + JWT_LIFETIME_S,
    sub: subject,
  })}`;
  const signature = sign('sha256', Buffer.from(unsigned), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${signature.toString('base64url')}, k=${keys.publicKey}`;
}

export type PushResult = 'sent' | 'gone' | 'failed';

export interface PushSenderOptions {
  keys: VapidKeys;
  /** Who runs this sender: a mailto: or https: URL, which push services may use to get in touch. */
  subject: string;
  now: () => number;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Sends one message to one browser. gone: the push service no longer knows the subscription, so delete it. */
export function createPushSender({ keys, subject, now, fetch: fetchFn = fetch, timeoutMs = 10_000 }: PushSenderOptions) {
  return async (subscription: PushSubscriptionInfo, message: object): Promise<PushResult> => {
    if (!isPushEndpoint(subscription.endpoint)) return 'gone';
    const body = encryptPayload(JSON.stringify(message), subscription.keys);
    try {
      const res = await fetchFn(subscription.endpoint, {
        method: 'POST',
        headers: {
          Authorization: vapidAuthorization(subscription.endpoint, keys, subject, now()),
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: String(TTL_SECONDS),
          Urgency: 'high',
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404 || res.status === 410) return 'gone';
      return res.ok ? 'sent' : 'failed';
    } catch {
      return 'failed';
    }
  };
}
