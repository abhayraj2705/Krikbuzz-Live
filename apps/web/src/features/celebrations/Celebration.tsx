import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { type ReactNode, type RefObject, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { fireworks, originOf, sixBurst } from './fireworks.ts';
import { MOMENT_MS, type Moment } from './moments.ts';

/** A plain red ball with its seam: flat, like the rest of the board. */
function CricketBall({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <circle cx="20" cy="20" r="18" fill="var(--color-leather)" />
      <path d="M9 8 C 18 16, 18 24, 9 32" stroke="var(--color-chalk)" strokeWidth="1.8" fill="none" strokeDasharray="2.5 2.5" />
      <path d="M31 8 C 22 16, 22 24, 31 32" stroke="var(--color-chalk)" strokeWidth="1.8" fill="none" strokeDasharray="2.5 2.5" />
    </svg>
  );
}

/**
 * The one moving piece: a solid panel that wipes across the board like a broadcast graphic, holds, and wipes on.
 * Everything inside it is still, apart from the ball or the stumps that tell the story.
 */
function Panel({ moment, className, children }: { moment: string; className: string; children: ReactNode }) {
  return (
    <motion.div
      data-moment={moment}
      className={`absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center ${className}`}
      initial={{ x: '-100%' }}
      animate={{ x: 0 }}
      exit={{ x: '100%' }}
      transition={{ duration: 0.32, ease: [0.7, 0, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

const WORD = 'font-board text-8xl leading-none font-bold tracking-tight select-none sm:text-9xl';

function SixScene({ moment }: { moment: Extract<Moment, { kind: 'six' }> }) {
  return (
    <Panel moment="six" className="bg-boundary text-ink">
      {/* Hit out of the ground: up and away over the top of the board. */}
      <motion.div
        className="absolute bottom-6 left-[14%]"
        initial={{ x: 0, y: 0, rotate: 0 }}
        animate={{ x: [0, 200, 440], y: [0, -170, -340], rotate: 720 }}
        transition={{ duration: 1.1, delay: 0.3, ease: 'easeOut' }}
      >
        <CricketBall className="size-9" />
      </motion.div>
      <p className={WORD}>Six</p>
      <p className="text-lg font-medium">{`${moment.batter} hits ${moment.bowler} over the rope`}</p>
    </Panel>
  );
}

function FourScene({ moment }: { moment: Extract<Moment, { kind: 'four' }> }) {
  return (
    <Panel moment="four" className="bg-board-deep text-boundary">
      <p className={WORD}>Four</p>
      <p className="text-lg font-medium text-chalk">{`${moment.batter} finds the boundary off ${moment.bowler}`}</p>
      {/* Along the ground to the rope, which lights up as the ball gets there. */}
      <motion.div
        className="absolute inset-x-6 bottom-4 h-0.5 bg-chalk"
        initial={{ opacity: 0.2 }}
        animate={{ opacity: [0.2, 0.2, 1] }}
        transition={{ duration: 1.2, times: [0, 0.8, 1] }}
      />
      <motion.div
        className="absolute bottom-5 left-0"
        initial={{ x: '-3rem', rotate: 0 }}
        animate={{ x: 'calc(100cqw - 3rem)', rotate: 900 }}
        transition={{ duration: 0.9, delay: 0.3, ease: 'easeOut' }}
      >
        <CricketBall className="size-7" />
      </motion.div>
    </Panel>
  );
}

/** Three stumps in chalk; the bails fly and the middle stump is knocked back. */
function Stumps() {
  const bail = (x: number, toX: number, toRotate: number) => (
    <motion.rect
      x={x}
      y={10}
      width={34}
      height={6}
      rx={2}
      fill="var(--color-chalk)"
      initial={{ x: 0, y: 0, rotate: 0 }}
      animate={{ x: toX, y: -60, rotate: toRotate }}
      transition={{ duration: 0.8, delay: 0.55, ease: 'easeOut' }}
    />
  );
  return (
    <svg viewBox="0 0 120 130" className="h-24 w-20 overflow-visible" aria-hidden="true">
      {[30, 60, 90].map((x, i) => (
        <motion.rect
          key={x}
          x={x - 4}
          y={18}
          width={8}
          height={108}
          rx={2}
          fill="var(--color-chalk)"
          style={{ originX: `${x}px`, originY: '126px' }}
          initial={{ rotate: 0 }}
          animate={{ rotate: i === 1 ? 16 : 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 12, delay: 0.55 }}
        />
      ))}
      {bail(28, -60, -240)}
      {bail(58, 60, 260)}
    </svg>
  );
}

const HOW_OUT: Record<string, (bowler: string) => string> = {
  Bowled: (b) => `bowled by ${b}`,
  Caught: (b) => `caught off ${b}`,
  LBW: (b) => `lbw to ${b}`,
  Stumped: (b) => `stumped off ${b}`,
  'Run out': () => 'run out',
};

function WicketScene({ moment }: { moment: Extract<Moment, { kind: 'wicket' }> }) {
  const how = (HOW_OUT[moment.how] ?? (() => moment.how.toLowerCase()))(moment.bowler);
  return (
    <Panel moment="wicket" className="bg-leather text-chalk">
      <div className="flex items-end gap-6">
        <div className="relative">
          {/* The ball that does it. */}
          <motion.div
            className="absolute bottom-6 -left-20"
            initial={{ x: 0, opacity: 1 }}
            animate={{ x: 84, opacity: [1, 1, 0] }}
            transition={{ duration: 0.3, delay: 0.3, ease: 'easeIn' }}
          >
            <CricketBall className="size-6" />
          </motion.div>
          <Stumps />
        </div>
        <p className={WORD}>Out</p>
      </div>
      <p className="text-lg font-medium">{`${moment.batter}, ${how}`}</p>
    </Panel>
  );
}

function WinScene({ moment, resultText }: { moment: Extract<Moment, { kind: 'win' }>; resultText: string | null }) {
  return (
    <motion.div
      data-moment="win"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-board p-6 text-center text-chalk"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4 }}
    >
      <p className="text-chalk-dim">Result</p>
      <p className="max-w-[16ch] font-board text-7xl leading-none font-bold sm:text-8xl">{moment.headline}</p>
      {resultText && <p className="text-xl font-medium text-boundary">{resultText}</p>}
      <p className="mt-4 text-sm text-chalk-dim">The next match starts in a moment.</p>
    </motion.div>
  );
}

interface CelebrationProps {
  /** The moment of the newest live ball, or null. Each new seq plays once. */
  moment: Moment | null;
  /** The match's result line, once the match reply has it. */
  resultText?: string | null;
  /** Where the six's confetti bursts from: the scoreboard. */
  anchor: RefObject<HTMLElement | null>;
  /** How long each scene stays. Tests pass shorter ones. */
  durations?: Record<Moment['kind'], number>;
}

/**
 * A panel over the scoreboard for a six, a four or a wicket, and fireworks over the whole page for a win.
 * Decoration only: hidden from screen readers, which hear the Announcer, and never in the way of a click.
 */
export function Celebration({ moment, resultText = null, anchor, durations = MOMENT_MS }: CelebrationProps) {
  const [doneSeq, setDoneSeq] = useState<number | null>(null);
  const active = moment && moment.seq !== doneSeq ? moment : null;

  useEffect(() => {
    if (!active) return;
    let stop = () => {};
    if (active.kind === 'six') sixBurst(originOf(anchor.current));
    if (active.kind === 'win') stop = fireworks(Math.max(0, durations.win - 1200));
    const timer = setTimeout(() => setDoneSeq(active.seq), durations[active.kind]);
    return () => {
      clearTimeout(timer);
      stop();
    };
    // One run per moment: the seq is what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.seq]);

  return (
    // "user": fans who ask their system for reduced motion get fades instead of movement.
    <MotionConfig reducedMotion="user">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden [container-type:inline-size]">
        <AnimatePresence>
          {active?.kind === 'six' && <SixScene key={active.seq} moment={active} />}
          {active?.kind === 'four' && <FourScene key={active.seq} moment={active} />}
          {active?.kind === 'wicket' && <WicketScene key={active.seq} moment={active} />}
        </AnimatePresence>
        {/* On the body, so the board's overflow cannot clip the full-page overlay. */}
        {createPortal(
          <AnimatePresence>{active?.kind === 'win' && <WinScene key={active.seq} moment={active} resultText={resultText} />}</AnimatePresence>,
          document.body,
        )}
      </div>
    </MotionConfig>
  );
}
