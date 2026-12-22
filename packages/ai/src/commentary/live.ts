import type { BallFacts } from '@krikbuzz/cricket';
import type { LlmClient } from '../llm.ts';
import { outcomeOf, surname } from './bank.ts';
import { type NameLists, validateLine } from './validate.ts';

export const LIVE_TIMEOUT_MS = 4000;
const MAX_TOKENS = 80;

const SYSTEM = `You are a T20 cricket commentator. Write ONE line of live commentary, at most 25 words, for the ball described in the JSON.
Rules:
- Use only the facts in the JSON. Invent nothing: no fielders' names, no crowd, no weather, no history.
- Refer to players only by the surnames given.
- Never write numbers, as digits or words: no scores, run counts, overs or records. Words such as "single", "four" and "six" are fine only for that exact outcome.
- Mention a wicket only if there is one, and then say the batter is out.
- No quotes, no emoji, no hashtags. Plain text on one line.`;

/** What the model sees. Everything it may mention is here, and nothing else. */
export function commentaryRequest(ball: BallFacts, nonStrikerName: string) {
  const outcome = outcomeOf(ball);
  const facts = {
    batter: surname(ball.strikerName),
    nonStriker: surname(nonStrikerName),
    bowler: surname(ball.bowlerName),
    outcome: OUTCOME_TEXT[outcome],
    shot: ball.shot,
    fieldingArea: ball.zone,
    length: ball.length,
    phase: ball.over <= 6 ? 'powerplay' : ball.over >= 17 ? 'death overs' : 'middle overs',
    ...(ball.wicket && {
      out: ball.wicket.playerOutId === ball.strikerId ? surname(ball.strikerName) : surname(nonStrikerName),
    }),
  };
  return { system: SYSTEM, user: JSON.stringify(facts) };
}

const OUTCOME_TEXT: Record<ReturnType<typeof outcomeOf>, string> = {
  dot: 'dot ball, no run',
  dot_leave: 'left alone, no run',
  dot_beaten: 'batter beaten, no run',
  runs1: 'a single',
  runs2: 'they ran a couple',
  runs3: 'they ran hard for several runs',
  four: 'a four',
  six: 'a six',
  wide: 'a wide',
  wide_runs: 'a wide that ran away for extras',
  noball: 'a no-ball, no run off the bat',
  noball_runs: 'a no-ball, and runs off the bat',
  noball_four: 'a no-ball, hit to the boundary',
  noball_six: 'a no-ball, hit for a six',
  bye: 'a bye',
  bye_runs: 'byes that ran away',
  legbye: 'a leg bye',
  legbye_runs: 'leg byes that ran away',
  bowled: 'OUT, bowled',
  caught: 'OUT, caught',
  caught_behind: 'OUT, caught behind',
  lbw: 'OUT, lbw',
  stumped: 'OUT, stumped',
  runout_striker: 'OUT, run out (the batter)',
  runout_other: 'OUT, run out (the non-striker)',
};

export interface CommentatorOptions {
  llm: LlmClient;
  now: () => number;
  /** Calls allowed at once. A ball that finds them all busy keeps its bank line. */
  maxInFlight?: number;
  /** Calls allowed per UTC day, to bound the bill. */
  dailyCap?: number;
  timeoutMs?: number;
  log?: (message: string) => void;
}

export interface CommentatorStats {
  calls: number;
  accepted: number;
  rejected: number;
  failed: number;
  skipped: number;
}

export interface Commentator {
  /**
   * A checked live line for the ball, or null when there is none: capped, timed out, failed or rejected.
   * Never throws, so callers can fire and forget.
   */
  line(ball: BallFacts, names: NameLists & { nonStriker: string }): Promise<string | null>;
  stats(): CommentatorStats;
}

const dayOf = (ms: number) => Math.floor(ms / 86_400_000);

export function createCommentator(options: CommentatorOptions): Commentator {
  const { llm, now, maxInFlight = 2, dailyCap = 5000, timeoutMs = LIVE_TIMEOUT_MS, log = () => {} } = options;
  const stats: CommentatorStats = { calls: 0, accepted: 0, rejected: 0, failed: 0, skipped: 0 };
  let inFlight = 0;
  let day = dayOf(now());
  let today = 0;

  return {
    stats: () => ({ ...stats }),
    async line(ball, names) {
      if (dayOf(now()) !== day) {
        day = dayOf(now());
        today = 0;
      }
      if (inFlight >= maxInFlight || today >= dailyCap) {
        stats.skipped++;
        return null;
      }
      inFlight++;
      today++;
      stats.calls++;
      try {
        const reply = await llm.complete({
          ...commentaryRequest(ball, names.nonStriker),
          maxTokens: MAX_TOKENS,
          timeoutMs,
          temperature: 0.9,
        });
        const checked = validateLine(reply, ball, names);
        if (!checked.ok) {
          stats.rejected++;
          log(`Live line rejected (${checked.reason}): ${reply.slice(0, 200)}`);
          return null;
        }
        stats.accepted++;
        return checked.line;
      } catch (error) {
        stats.failed++;
        log(`Live line failed: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      } finally {
        inFlight--;
      }
    },
  };
}
