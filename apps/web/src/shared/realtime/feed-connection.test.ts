import type { BallMessage } from '@krikbuzz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { FeedConnection, type FeedListener, type SocketLike } from './feed-connection.ts';

class FakeSocket implements SocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  closed = false;

  constructor(readonly url: string) {}

  close() {
    this.closed = true;
  }

  open() {
    this.onopen?.(new Event('open'));
  }

  send(message: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
  }

  drop(code = 1006) {
    this.closed = true;
    this.onclose?.(new CloseEvent('close', { code }));
  }
}

const ball = (seq: number, extra: Partial<BallMessage> = {}) => ({ type: 'ball', seq, ...extra }) as BallMessage;

function setup({ online = true, random = 0.5 } = {}) {
  const sockets: FakeSocket[] = [];
  const win = new EventTarget();
  const visible: DocumentVisibilityState = 'visible';
  const doc = Object.assign(new EventTarget(), { visibilityState: visible });
  const state = { online };
  const seen: number[] = [];
  const statuses: string[] = [];
  const resets: string[] = [];
  const lines: string[] = [];
  const chat: string[] = [];
  const listener: FeedListener = {
    onBall: (b) => seen.push(b.seq),
    onReset: (r) => resets.push(r.reason),
    onCommentary: (c) => lines.push(`${c.ballSeq}:${c.text}`),
    onChat: (c) => chat.push(`chat ${c.message.id}:${c.message.text}`),
    onChatRetracted: (c) => chat.push(`retracted ${c.id}`),
    onSummary: (e) => chat.push(`summary ${e.summary.loop}/${e.summary.innings}`),
    onStatus: (s) => statuses.push(s),
  };
  const feed = new FeedConnection({
    url: (since) => `/ws?matchId=demo${since === null ? '' : `&since=${since}`}`,
    createSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    win,
    doc,
    isOnline: () => state.online,
    random: () => random,
    listener,
  });
  const last = () => sockets.at(-1)!;
  return { feed, sockets, last, win, doc, state, seen, statuses, resets, lines, chat };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('FeedConnection', () => {
  it('passes on live lines for balls it has delivered, and only those', () => {
    const t = setup();
    t.feed.start(10);
    t.last().open();
    t.last().send(ball(11));
    const line = (ballSeq: unknown, text: unknown) => ({ type: 'commentary', matchId: 'demo', ballSeq, text, source: 'live' });
    t.last().send(line(11, 'Menon drives.'));
    t.last().send(line(10, 'An older ball.'));
    t.last().send(line(12, 'Not here yet.'));
    t.last().send(line('11', 'Bad seq.'));
    t.last().send(line(11, null));
    expect(t.lines).toEqual(['11:Menon drives.', '10:An older ball.']);
    expect(t.seen).toEqual([11]);
    expect(t.feed.lastSeq).toBe(11);
  });

  it('passes on chat and retractions, which move no seq and never look like a gap', () => {
    const t = setup();
    t.feed.start(10);
    t.last().open();
    t.last().send({ type: 'chat', message: { id: 'm1', matchId: 'demo', userId: 'u1', name: 'Asha', text: 'Hi', createdAt: '' } });
    t.last().send({ type: 'chat', message: { id: 'm2' } });
    t.last().send({ type: 'chat_retracted', matchId: 'demo', id: 'm1' });
    t.last().send({ type: 'chat_retracted', matchId: 'demo' });
    t.last().send(ball(11));
    expect(t.chat).toEqual(['chat m1:Hi', 'retracted m1']);
    expect(t.seen).toEqual([11]);
    expect(t.sockets).toHaveLength(1);
  });

  it('passes on innings summaries that look whole, which move no seq', () => {
    const t = setup();
    t.feed.start(10);
    t.last().open();
    const summary = { matchId: 'demo', loop: 3, innings: 1, lines: ['a', 'b', 'c'], highlights: [], source: 'template' };
    t.last().send({ type: 'summary', summary });
    t.last().send({ type: 'summary', summary: { ...summary, lines: 'not a list' } });
    t.last().send({ type: 'summary', summary: { ...summary, loop: '3' } });
    t.last().send({ type: 'summary' });
    t.last().send(ball(11));
    expect(t.chat).toEqual(['summary 3/1']);
    expect(t.seen).toEqual([11]);
  });

  it('ignores live lines before any ball when starting live only', () => {
    const t = setup();
    t.feed.start(null);
    t.last().open();
    t.last().send({ type: 'commentary', matchId: 'demo', ballSeq: 5, text: 'x', source: 'live' });
    expect(t.lines).toEqual([]);
  });

  it('asks for the balls after the given seq and delivers them in order', () => {
    const t = setup();
    t.feed.start(10);
    expect(t.last().url).toBe('/ws?matchId=demo&since=10');
    t.last().open();
    for (const seq of [11, 12, 13]) t.last().send(ball(seq));
    expect(t.seen).toEqual([11, 12, 13]);
    expect(t.feed.lastSeq).toBe(13);
    expect(t.statuses).toEqual(['connecting', 'live']);
  });

  it('takes any first seq when started live-only, so a first ball of 5000 is not a gap', () => {
    const t = setup();
    t.feed.start(null);
    expect(t.last().url).toBe('/ws?matchId=demo');
    t.last().open();
    t.last().send(ball(5000));
    t.last().send(ball(5001));
    expect(t.seen).toEqual([5000, 5001]);
    expect(t.sockets).toHaveLength(1);
  });

  it('ignores a ball it already has', () => {
    const t = setup();
    t.feed.start(0);
    t.last().open();
    for (const seq of [1, 2, 2, 1, 3]) t.last().send(ball(seq));
    expect(t.seen).toEqual([1, 2, 3]);
    expect(t.sockets).toHaveLength(1);
  });

  it('reconnects from its last seq straight away when a seq is skipped', () => {
    const t = setup();
    t.feed.start(0);
    t.last().open();
    t.last().send(ball(1));
    t.last().send(ball(3));
    expect(t.seen).toEqual([1]);
    expect(t.sockets[0]!.closed).toBe(true);

    vi.advanceTimersByTime(0);
    expect(t.sockets).toHaveLength(2);
    expect(t.last().url).toBe('/ws?matchId=demo&since=1');
    t.last().open();
    t.last().send(ball(2));
    t.last().send(ball(3));
    expect(t.seen).toEqual([1, 2, 3]);
  });

  it('after an "expired" reset, takes the replay from oldestSeq without reconnecting', () => {
    const t = setup();
    t.feed.start(10);
    t.last().open();
    t.last().send({ type: 'reset', reason: 'expired', oldestSeq: 5000 });
    t.last().send(ball(5000));
    t.last().send(ball(5001));
    expect(t.resets).toEqual(['expired']);
    expect(t.seen).toEqual([5000, 5001]);
    expect(t.sockets).toHaveLength(1);
  });

  it('after an "ahead" reset, continues from the server head without reconnecting', () => {
    const t = setup();
    t.feed.start(900);
    t.last().open();
    t.last().send({ type: 'reset', reason: 'ahead', head: 40 });
    t.last().send(ball(41));
    expect(t.resets).toEqual(['ahead']);
    expect(t.seen).toEqual([41]);
    expect(t.sockets).toHaveLength(1);
  });

  it('ignores messages it does not understand', () => {
    const t = setup();
    t.feed.start(0);
    t.last().open();
    t.last().onmessage?.(new MessageEvent('message', { data: 'not json' }));
    t.last().send({ type: 'chat', text: 'hi' });
    t.last().send(ball(1));
    expect(t.seen).toEqual([1]);
    expect(t.sockets).toHaveLength(1);
  });

  it('shows "reconnecting" and retries with growing, jittered delays when the socket drops', () => {
    const t = setup({ random: 0 }); // the smallest jitter: half the step
    t.feed.start(0);
    t.last().open();
    t.last().drop();
    expect(t.feed.status).toBe('reconnecting');

    vi.advanceTimersByTime(499);
    expect(t.sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(t.sockets).toHaveLength(2);

    t.last().drop(); // never opened: the next wait doubles
    vi.advanceTimersByTime(999);
    expect(t.sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(t.sockets).toHaveLength(3);
  });

  it('never waits longer than the cap between retries', () => {
    const t = setup({ random: 0.999 });
    t.feed.start(0);
    // Without the cap, the 20th wait would be about 6 days.
    for (let i = 0; i < 20; i++) {
      const before = t.sockets.length;
      t.last().drop();
      vi.advanceTimersByTime(15_000);
      expect(t.sockets.length).toBeGreaterThan(before);
    }
  });

  it('a ball in order resets the backoff', () => {
    const t = setup({ random: 0 });
    t.feed.start(0);
    t.last().drop();
    vi.advanceTimersByTime(500);
    t.last().drop();
    vi.advanceTimersByTime(1000);
    t.last().open();
    t.last().send(ball(1));
    t.last().drop();
    vi.advanceTimersByTime(500);
    expect(t.sockets).toHaveLength(4);
  });

  it('reconnects after 8 s of silence', () => {
    const t = setup();
    t.feed.start(0);
    t.last().open();
    vi.advanceTimersByTime(7000);
    t.last().send(ball(1));
    vi.advanceTimersByTime(7999);
    expect(t.sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(t.sockets[0]!.closed).toBe(true);
    vi.advanceTimersByTime(1); // a zero-delay timer set inside another timer runs 1 ms later
    expect(t.sockets).toHaveLength(2);
    expect(t.last().url).toBe('/ws?matchId=demo&since=1');
  });

  it('goes offline without retrying, and reconnects at once when the network returns', () => {
    const t = setup();
    t.feed.start(0);
    t.last().open();
    t.last().send(ball(1));

    t.state.online = false;
    t.win.dispatchEvent(new Event('offline'));
    expect(t.feed.status).toBe('offline');
    expect(t.sockets[0]!.closed).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(t.sockets).toHaveLength(1);

    t.state.online = true;
    t.win.dispatchEvent(new Event('online'));
    expect(t.sockets).toHaveLength(2);
    expect(t.last().url).toBe('/ws?matchId=demo&since=1');
    expect(t.feed.status).toBe('reconnecting');
  });

  it('a dropped socket while the browser is offline shows "offline" and waits for the network', () => {
    const t = setup();
    t.feed.start(0);
    t.last().open();
    t.state.online = false;
    t.last().drop();
    expect(t.feed.status).toBe('offline');
    vi.advanceTimersByTime(60_000);
    expect(t.sockets).toHaveLength(1);
  });

  it('reconnects at once when the tab becomes visible and the feed is not live', () => {
    const t = setup();
    t.feed.start(0);
    t.last().drop();
    expect(t.sockets).toHaveLength(1);
    t.doc.dispatchEvent(new Event('visibilitychange'));
    expect(t.sockets).toHaveLength(2);
  });

  it('leaves a live feed alone when the tab becomes visible', () => {
    const t = setup();
    t.feed.start(0);
    t.last().open();
    t.last().send(ball(1));
    t.doc.dispatchEvent(new Event('visibilitychange'));
    expect(t.sockets).toHaveLength(1);
  });

  it('ignores events from a socket it has replaced', () => {
    const t = setup();
    t.feed.start(0);
    const first = t.last();
    first.open();
    first.send(ball(1));
    first.send(ball(3)); // gap: replaced
    vi.advanceTimersByTime(0);
    const second = t.last();
    second.open();
    first.send(ball(2));
    first.drop();
    expect(t.seen).toEqual([1]);
    expect(second.closed).toBe(false);
    expect(t.feed.status).toBe('live');
    vi.advanceTimersByTime(5000);
    expect(t.sockets).toHaveLength(2);
  });

  it('stop closes the socket and stops every timer and listener', () => {
    const t = setup();
    t.feed.start(0);
    t.last().open();
    t.feed.stop();
    expect(t.last().closed).toBe(true);
    t.win.dispatchEvent(new Event('online'));
    t.doc.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(60_000);
    expect(t.sockets).toHaveLength(1);
  });
});
