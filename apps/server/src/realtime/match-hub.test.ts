import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BallSource, StoredWindow } from './ball-source.ts';
import { MatchHub, type Socket } from './match-hub.ts';

/** An in-memory match: the database as the hub sees it. */
class FakeSource implements BallSource {
  balls: number[] = [];
  oldestSeq = 1;
  reads = 0;

  add(...seqs: number[]) {
    this.balls.push(...seqs);
  }

  read(_matchId: string, afterSeq: number): Promise<StoredWindow | null> {
    this.reads++;
    const lastSeq = this.balls.at(-1) ?? 0;
    const balls = this.balls
      .filter((s) => s > Math.max(afterSeq, this.oldestSeq - 1))
      .map((seq) => ({ seq, json: JSON.stringify({ type: 'ball', seq }) }));
    return Promise.resolve({ oldestSeq: this.oldestSeq, lastSeq, balls });
  }
}

class FakeSocket implements Socket {
  sent: string[] = [];
  bufferedAmount = 0;
  open = true;
  terminated = false;
  send(data: string) {
    this.sent.push(data);
  }
  terminate() {
    this.terminated = true;
    this.open = false;
  }
  get seqs() {
    return this.sent.map((s) => JSON.parse(s) as { type: string; seq?: number }).filter((m) => m.type === 'ball').map((m) => m.seq);
  }
  get messages() {
    return this.sent.map((s) => JSON.parse(s) as Record<string, unknown>);
  }
}

const ballMessage = (seq: number) => JSON.stringify({ type: 'ball', seq });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

let source: FakeSource;
let hub: MatchHub;

beforeEach(async () => {
  vi.useFakeTimers();
  source = new FakeSource();
  source.add(...range(1, 10));
  hub = new MatchHub('demo', source, { now: () => Date.now() });
  await hub.start();
});
afterEach(() => {
  hub.stop();
  vi.useRealTimers();
});

describe('boot', () => {
  it('loads the window from the database before taking clients', () => {
    expect(hub.head).toBe(10);
  });

  it('reports a match that does not exist', async () => {
    const missing = new MatchHub('nope', { read: () => Promise.resolve(null) }, { now: Date.now });
    await expect(missing.start()).resolves.toBe(false);
  });
});

describe('since', () => {
  it('missing: live only', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'live' });
    expect(socket.sent).toEqual([]);
    source.add(11);
    hub.onPublished(ballMessage(11));
    expect(socket.seqs).toEqual([11]);
  });

  it('0: the whole window, with no reset', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'from', seq: 0 });
    expect(socket.seqs).toEqual(range(1, 10));
    expect(socket.messages.some((m) => m.type === 'reset')).toBe(false);
  });

  it('inside the window: every ball after it', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'from', seq: 7 });
    expect(socket.seqs).toEqual([8, 9, 10]);
  });

  it('older than the window: reset, then the whole window', async () => {
    source.oldestSeq = 5;
    await hub.sync();
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'from', seq: 2 });
    expect(socket.messages[0]).toEqual({ type: 'reset', reason: 'expired', oldestSeq: 5 });
    expect(socket.seqs).toEqual(range(5, 10));
  });

  it('ahead of the head: catches up from the database first', async () => {
    source.add(11, 12);
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'from', seq: 11 });
    expect(socket.seqs).toEqual([12]);
    expect(socket.messages.some((m) => m.type === 'reset')).toBe(false);
  });

  it('still ahead after that: reset to the head, then live', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'from', seq: 50 });
    expect(socket.messages).toEqual([{ type: 'reset', reason: 'ahead', head: 10 }]);
    source.add(11);
    hub.onPublished(ballMessage(11));
    expect(socket.seqs).toEqual([11]);
  });
});

describe('a gap-free head', () => {
  it('ignores duplicates and old balls', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'live' });
    hub.onPublished(ballMessage(10));
    hub.onPublished(ballMessage(3));
    expect(socket.sent).toEqual([]);
  });

  it('fills a gap from the database when a message is lost', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'live' });
    source.add(11, 12, 13);
    hub.onPublished(ballMessage(13)); // 11 and 12 never arrived
    await vi.waitFor(() => expect(socket.seqs).toEqual([11, 12, 13]));
  });

  it('finds a lost last message within 500 ms', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'live' });
    source.add(11); // published, but the message was lost
    await vi.advanceTimersByTimeAsync(500);
    expect(socket.seqs).toEqual([11]);
  });

  it('runs one sync at a time, and once more if asked while running', async () => {
    const reads = source.reads;
    await Promise.all([hub.sync(), hub.sync(), hub.sync()]);
    expect(source.reads - reads).toBe(2);
  });

  it('drops balls that leave the window', async () => {
    source.oldestSeq = 8;
    await hub.sync();
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'from', seq: 0 });
    expect(socket.seqs).toEqual([8, 9, 10]);
  });
});

describe('one cursor per connection', () => {
  it('never sends a live ball before the missed ones, nor twice', async () => {
    const socket = new FakeSocket();
    const connecting = hub.connect(socket, { kind: 'from', seq: 0 });
    source.add(11);
    hub.onPublished(ballMessage(11)); // arrives while the client is joining
    await connecting;
    hub.onPublished(ballMessage(11));
    expect(socket.seqs).toEqual(range(1, 11));
  });

  it('waits while the socket is backed up, then carries on', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'live' });
    socket.bufferedAmount = 2_000_000;
    source.add(11, 12);
    hub.onPublished(ballMessage(11));
    hub.onPublished(ballMessage(12));
    expect(socket.seqs).toEqual([]);
    socket.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(250);
    expect(socket.seqs).toEqual([11, 12]);
  });

  it('drops a client that stays backed up for 10 seconds', async () => {
    const socket = new FakeSocket();
    await hub.connect(socket, { kind: 'live' });
    socket.bufferedAmount = 2_000_000;
    source.add(11);
    hub.onPublished(ballMessage(11));
    await vi.advanceTimersByTimeAsync(10_500);
    expect(socket.terminated).toBe(true);
    expect(hub.clientCount).toBe(0);
  });

  it('forgets a client that leaves', async () => {
    const socket = new FakeSocket();
    const client = await hub.connect(socket, { kind: 'live' });
    client.close();
    expect(hub.clientCount).toBe(0);
  });
});
