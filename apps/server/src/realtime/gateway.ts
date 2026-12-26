import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { BallSource } from './ball-source.ts';
import { type Client, MatchHub, type Socket } from './match-hub.ts';
import { parseSince } from './since.ts';

const CLOSE_POLICY = 1008;
const CLOSE_RESTART = 1012;
const MATCH_ID = /^[\w-]{1,64}$/;

export interface Realtime {
  /** Takes over WebSocket upgrades on /ws. */
  attach(server: Server): void;
  /** A ball announced on Redis for this match. */
  onPublished(matchId: string, json: string): void;
  /** Sends a message, such as chat, to every client of a match on this server. A match nobody watches is skipped. */
  broadcast(matchId: string, json: string): void;
  /** Closes every socket with 1012, so clients reconnect to another server. */
  close(): Promise<void>;
}

interface RealtimeOptions {
  source: BallSource;
  now: () => number;
  /** Ping interval. A client that misses one pong is dropped. */
  pingMs?: number;
}

export function createRealtime({ source, now, pingMs = 25_000 }: RealtimeOptions): Realtime {
  // No compression: it costs CPU per client, and ball messages are small.
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1024 });
  const hubs = new Map<string, Promise<MatchHub | null>>();
  const alive = new WeakMap<WebSocket, boolean>();

  /** One hub per match, started on first use. A match that does not exist is not remembered. */
  function hubFor(matchId: string): Promise<MatchHub | null> {
    let hub = hubs.get(matchId);
    if (!hub) {
      const created = new MatchHub(matchId, source, { now });
      hub = created.start().then((ok) => {
        if (!ok) hubs.delete(matchId);
        return ok ? created : null;
      });
      hub.catch(() => hubs.delete(matchId));
      hubs.set(matchId, hub);
    }
    return hub;
  }

  async function accept(ws: WebSocket, url: URL): Promise<void> {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    let client: Client | null = null;
    ws.on('close', () => client?.close());

    const matchId = url.searchParams.get('matchId') ?? '';
    const since = parseSince(url.searchParams.get('since'));
    if (!MATCH_ID.test(matchId) || since.kind === 'invalid') {
      ws.close(CLOSE_POLICY, 'matchId and since must be valid');
      return;
    }
    const hub = await hubFor(matchId).catch(() => null);
    if (!hub) {
      ws.close(CLOSE_POLICY, 'unknown match');
      return;
    }
    const socket: Socket = {
      send: (data) => ws.send(data),
      get bufferedAmount() {
        return ws.bufferedAmount;
      },
      get open() {
        return ws.readyState === WebSocket.OPEN;
      },
      terminate: () => ws.terminate(),
    };
    client = await hub.connect(socket, since);
    if (ws.readyState !== WebSocket.OPEN) client.close(); // left while we were connecting
  }

  function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      accept(ws, url).catch(() => ws.close(1011, 'server error'));
    });
  }

  const pinger = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, pingMs);
  pinger.unref();

  return {
    attach(server) {
      server.on('upgrade', onUpgrade);
    },

    onPublished(matchId, json) {
      void hubs.get(matchId)?.then((hub) => hub?.onPublished(json));
    },

    broadcast(matchId, json) {
      void hubs.get(matchId)?.then((hub) => hub?.broadcast(json));
    },

    async close() {
      clearInterval(pinger);
      for (const ws of wss.clients) ws.close(CLOSE_RESTART, 'server restarting');
      for (const hub of hubs.values()) (await hub.catch(() => null))?.stop();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}
