import type { FeedStatus } from '../../shared/realtime/feed-connection.ts';

/** A small line under the header when the feed is not live. The last score stays on screen. */
export function ConnectionBanner({ status, lastBallAt }: { status: FeedStatus; lastBallAt: number | null }) {
  if (status === 'live' || status === 'connecting') return null;
  const updated = lastBallAt === null ? '' : ` Last updated ${new Date(lastBallAt).toLocaleTimeString()}.`;
  return (
    <p
      role="status"
      className={`px-4 py-2 text-sm ${status === 'offline' ? 'bg-amber-950 text-amber-100' : 'bg-slate-800 text-slate-200'}`}
    >
      {status === 'offline' ? `You're offline.${updated}` : 'Reconnecting… the score below may be a few balls behind.'}
    </p>
  );
}
