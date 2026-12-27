// Phase 3 exit test: the WebSocket feed of a running deployment. Set TARGET_URL.
import { expect, it } from 'vitest';
import WebSocket from 'ws';

/** WebSocket data arrives as a Buffer, an ArrayBuffer or a list of Buffers. */
const text = (data: WebSocket.RawData) => (Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Uint8Array)).toString();

const target = process.env.TARGET_URL?.replace(/\/$/, '');
if (!target) throw new Error('Set TARGET_URL to run the contract tests');
const wsUrl = (query: string) => `${target.replace(/^http/, 'ws')}/ws?${query}`;

interface Message {
  type: string;
  seq?: number;
  /** On a commentary message: the ball it replaces the line of. */
  ballSeq?: number;
  createdAt?: string;
}

/** Collects messages until `done` says stop, or the time runs out. */
function collect(query: string, done: (messages: Message[]) => boolean, ms = 10_000) {
  return new Promise<{ messages: Message[]; closeCode?: number }>((resolve, reject) => {
    const ws = new WebSocket(wsUrl(query));
    const messages: Message[] = [];
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error(`Timed out with ${messages.length} messages`));
    }, ms);
    ws.on('message', (data) => {
      messages.push(JSON.parse(text(data)) as Message);
      if (done(messages)) {
        clearTimeout(timer);
        ws.close();
        resolve({ messages });
      }
    });
    ws.on('close', (code) => {
      clearTimeout(timer);
      resolve({ messages, closeCode: code });
    });
    ws.on('error', reject);
  });
}

const seqs = (messages: Message[]) => messages.filter((m) => m.type === 'ball').map((m) => m.seq!);
const contiguous = (s: number[]) => s.every((v, i) => i === 0 || v === s[i - 1]! + 1);

it('streams live balls with increasing seq', async () => {
  const { messages } = await collect('matchId=demo', (m) => seqs(m).length >= 2);
  expect(contiguous(seqs(messages))).toBe(true);
  // Since phase 6, a live AI line may arrive between balls, but never before its ball: a ball still to come
  // carries its newest line. A client that joins live may get the line for the ball current when it joined.
  // Since phase 7, chat and cheers share the socket; they have no seq and are not part of the feed.
  const lined = new Set<number>();
  for (const m of messages) {
    if (['chat', 'chat_retracted', 'cheer'].includes(m.type)) continue;
    if (m.type === 'ball') expect(lined.has(m.seq!)).toBe(false);
    else {
      expect(m.type).toBe('commentary');
      lined.add(m.ballSeq!);
    }
  }
});

it('replays the window for since=0, then goes live', async () => {
  const { body } = await fetch(`${target}/api/matches`).then(async (r) => ({ body: (await r.json()) as { matches: { lastSeq: number }[] } }));
  const head = body.matches[0]!.lastSeq;
  const { messages } = await collect('matchId=demo&since=0', (m) => (seqs(m).at(-1) ?? 0) > head);
  expect(contiguous(seqs(messages))).toBe(true);
});

it('gives a reconnecting client every missed ball, in order, before live ones', async () => {
  const first = await collect('matchId=demo', (m) => seqs(m).length >= 1);
  const last = seqs(first.messages).at(-1)!;
  await new Promise((resolve) => setTimeout(resolve, 6_000)); // miss about two balls
  const { messages } = await collect(`matchId=demo&since=${last}`, (m) => seqs(m).length >= 4);
  expect(seqs(messages)[0]).toBe(last + 1);
  expect(contiguous(seqs(messages))).toBe(true);
});

it('closes with 1008 for a bad since', async () => {
  const { closeCode } = await collect('matchId=demo&since=abc', () => false);
  expect(closeCode).toBe(1008);
});
