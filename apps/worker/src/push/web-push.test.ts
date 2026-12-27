import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isPushEndpoint } from '@krikbuzz/contracts';
import { createPushSender, encryptPayload, generateVapidKeys, vapidAuthorization } from './web-push.ts';

const b64 = (s: string) => Buffer.from(s, 'base64url');

// RFC 8291, section 5: the worked example.
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_' +
    'yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

/** What a browser does with a push body: the receiving side of RFC 8291, written apart from the sender. */
function decrypt(body: Buffer, uaPrivate: Buffer, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const idLength = body[20]!;
  const asPublic = body.subarray(21, 21 + idLength);
  const ciphertext = body.subarray(21 + idLength);
  const ua = createECDH('prime256v1');
  ua.setPrivateKey(uaPrivate);
  const secret = ua.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', secret, auth, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(-16));
  const padded = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
  expect(padded.at(-1)).toBe(2); // the last record's delimiter
  return padded.subarray(0, -1).toString();
}

describe('encryptPayload', () => {
  it('matches the worked example in RFC 8291', () => {
    const body = encryptPayload(RFC.plaintext, { p256dh: RFC.uaPublic, auth: RFC.auth }, { serverPrivateKey: b64(RFC.asPrivate), salt: b64(RFC.salt) });
    expect(body.toString('base64url')).toBe(RFC.body);
  });

  it('uses a new key and salt each time, and the browser can read it', () => {
    const one = encryptPayload('{"title":"Wicket"}', { p256dh: RFC.uaPublic, auth: RFC.auth });
    const two = encryptPayload('{"title":"Wicket"}', { p256dh: RFC.uaPublic, auth: RFC.auth });
    expect(one.equals(two)).toBe(false);
    expect(decrypt(one, b64(RFC.uaPrivate), b64(RFC.auth))).toBe('{"title":"Wicket"}');
  });
});

describe('vapidAuthorization', () => {
  it('signs a JWT for the push service with ES256, which its public key verifies', () => {
    const keys = generateVapidKeys();
    const header = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, 'https://krikbuzz.example', 1_800_000_000_000);
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(key).toBe(keys.publicKey);
    const [head, claims, signature] = token!.split('.');
    expect(JSON.parse(b64(head!).toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(b64(claims!).toString())).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: 1_800_000_000 + 12 * 3600,
      sub: 'https://krikbuzz.example',
    });
    const raw = b64(keys.publicKey);
    const publicKey = createPublicKey({
      key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') },
      format: 'jwk',
    });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, b64(signature!))).toBe(true);
  });
});

describe('isPushEndpoint', () => {
  it('allows the browsers’ push services over https, and nothing else', () => {
    for (const url of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/QAbc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) {
      expect(isPushEndpoint(url)).toBe(true);
    }
    for (const url of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://mongo:27017/',
      'https://127.0.0.1/',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evil.example/?fcm.googleapis.com',
      'not a url',
    ]) {
      expect(isPushEndpoint(url)).toBe(false);
    }
  });
});

describe('createPushSender', () => {
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: RFC.uaPublic, auth: RFC.auth } };

  function sender(status: number) {
    const calls: { url: string; init: RequestInit }[] = [];
    const send = createPushSender({
      keys: generateVapidKeys(),
      subject: 'https://krikbuzz.example',
      now: () => 1_800_000_000_000,
      fetch: (url, init) => {
        calls.push({ url: url instanceof Request ? url.url : url.toString(), init: init! });
        return Promise.resolve(new Response(null, { status }));
      },
    });
    return { send, calls };
  }

  it('posts the encrypted message with the headers push services need', async () => {
    const { send, calls } = sender(201);
    expect(await send(subscription, { title: 'Wicket' })).toBe('sent');
    const { url, init } = calls[0]!;
    expect(url).toBe(subscription.endpoint);
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Encoding']).toBe('aes128gcm');
    expect(headers.TTL).toBe('120');
    expect(headers.Urgency).toBe('high');
    expect(headers.Authorization).toMatch(/^vapid t=/);
    expect(decrypt(Buffer.from(init.body as Uint8Array), b64(RFC.uaPrivate), b64(RFC.auth))).toBe('{"title":"Wicket"}');
  });

  it('reports a subscription the push service has forgotten, so it can be deleted', async () => {
    expect(await sender(410).send(subscription, {})).toBe('gone');
    expect(await sender(404).send(subscription, {})).toBe('gone');
    expect(await sender(500).send(subscription, {})).toBe('failed');
  });

  it('never posts to an endpoint that is not a push service', async () => {
    const { send, calls } = sender(201);
    expect(await send({ ...subscription, endpoint: 'https://mongo:27017/' }, {})).toBe('gone');
    expect(calls).toHaveLength(0);
  });
});
