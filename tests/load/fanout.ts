// The rubric's realtime test: N clients on one link, every ball to every client within 1 s.
//   TARGET_URL=http://localhost:8080 node --experimental-strip-types tests/load/fanout.ts [clients=50] [seconds=60] [reconnectEvery=0]
// With reconnectEvery > 0, each client drops and reconnects with since=<last seq> about that often,
// to check replay under load. Latency is measured from the ball's createdAt (its commit) to receipt,
// so run it on the same machine as the server, or one with a synced clock.
import WebSocket from 'ws';

/** WebSocket data arrives as a Buffer, an ArrayBuffer or a list of Buffers. */
const text = (data: WebSocket.RawData) => (Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Uint8Array)).toString();

const target = (process.env.TARGET_URL ?? 'http://localhost:8080').replace(/\/$/, '');
const [clients = 50, seconds = 60, reconnectEvery = 0] = process.argv.slice(2).map(Number);
const wsUrl = target.replace(/^http/, 'ws') + '/ws?matchId=demo';

interface Tally {
  seqs: number[];
  latencies: number[];
  resets: number;
  reconnects: number;
}

function runClient(tally: Tally, stopAt: number): Promise<void> {
  return new Promise((resolve) => {
    const connect = () => {
      const last = tally.seqs.at(-1);
      const ws = new WebSocket(last === undefined ? wsUrl : `${wsUrl}&since=${last}`);
      let dropTimer: NodeJS.Timeout | undefined;
      if (reconnectEvery > 0) {
        dropTimer = setTimeout(() => ws.terminate(), reconnectEvery * 1000 * (0.5 + Math.random()));
      }
      ws.on('message', (data) => {
        const msg = JSON.parse(text(data)) as { type: string; seq?: number; createdAt?: string };
        if (msg.type === 'reset') tally.resets++;
        if (msg.type !== 'ball') return;
        tally.seqs.push(msg.seq!);
        tally.latencies.push(Date.now() - Date.parse(msg.createdAt!));
      });
      ws.on('close', () => {
        clearTimeout(dropTimer);
        if (Date.now() < stopAt) {
          tally.reconnects++;
          setTimeout(connect, 100 + Math.random() * 400);
        } else resolve();
      });
      ws.on('error', () => {});
      setTimeout(() => ws.close(), Math.max(0, stopAt - Date.now()));
    };
    connect();
  });
}

const stopAt = Date.now() + seconds * 1000;
const tallies: Tally[] = Array.from({ length: clients }, () => ({ seqs: [], latencies: [], resets: 0, reconnects: 0 }));
console.log(`${clients} clients for ${seconds}s against ${wsUrl}${reconnectEvery ? `, reconnecting about every ${reconnectEvery}s` : ''}`);
await Promise.all(tallies.map((t) => runClient(t, stopAt)));

const all = tallies.flatMap((t) => t.latencies).sort((a, b) => a - b);
const pct = (p: number) => all[Math.min(all.length - 1, Math.floor(p * all.length))] ?? NaN;
let gaps = 0;
let repeats = 0;
for (const { seqs } of tallies) {
  for (let i = 1; i < seqs.length; i++) {
    if (seqs[i]! <= seqs[i - 1]!) repeats++;
    else if (seqs[i] !== seqs[i - 1]! + 1) gaps++;
  }
}
// Every client should end with the same last ball, give or take one in flight.
const lasts = tallies.map((t) => t.seqs.at(-1) ?? 0);
const late = all.filter((ms) => ms > 1000).length;
console.log(`balls received: ${all.length} (about ${Math.round(all.length / clients)} each)`);
console.log(`latency ms: p50 ${pct(0.5)}, p99 ${pct(0.99)}, max ${all.at(-1)}; over 1 s: ${late}`);
console.log(`gaps: ${gaps}, repeats: ${repeats}, resets: ${tallies.reduce((s, t) => s + t.resets, 0)}, reconnects: ${tallies.reduce((s, t) => s + t.reconnects, 0)}`);
console.log(`last seq: min ${Math.min(...lasts)}, max ${Math.max(...lasts)}`);
const pass = gaps === 0 && repeats === 0 && late === 0 && all.length > 0;
console.log(pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);
