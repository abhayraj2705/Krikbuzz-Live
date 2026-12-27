import { type Cheer, CHEERS } from '@krikbuzz/contracts';

export interface FloatingCheer {
  id: number;
  cheer: Cheer;
}

/** The cheers in the air, drifting up over the messages. Decoration only, so hidden from screen readers. */
export function CheerStream({ cheers, onDone }: { cheers: FloatingCheer[]; onDone: (id: number) => void }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {cheers.map(({ id, cheer }) => (
        <span
          key={id}
          onAnimationEnd={() => onDone(id)}
          className="cheer-float absolute bottom-0 text-3xl"
          // Spread out by id, so cheers sent together do not hide each other.
          style={{ right: `${4 + ((id * 17) % 60)}%` }}
        >
          {cheer}
        </span>
      ))}
    </div>
  );
}

export function CheerButtons({ onCheer }: { onCheer: (cheer: Cheer) => void }) {
  return (Object.entries(CHEERS) as [Cheer, string][]).map(([cheer, label]) => (
    <button
      key={cheer}
      type="button"
      aria-label={`Cheer: ${label}`}
      onClick={() => onCheer(cheer)}
      className="min-h-11 min-w-11 shrink-0 rounded-sm text-2xl hover:bg-white active:scale-90"
    >
      {cheer}
    </button>
  ));
}
