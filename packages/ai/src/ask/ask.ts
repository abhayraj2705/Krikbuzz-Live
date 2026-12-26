import { MAX_QUESTION_CHARS } from '@krikbuzz/contracts';
import type { LlmClient } from '../llm.ts';
import { answer, type MatchView, type RefusalReason } from './answers.ts';
import { INTENTS, type Intent, MAX_INTENTS, Plan } from './intents.ts';
import { routeByKeywords } from './router.ts';

export const ASK_TIMEOUT_MS = 2500;
/** Model calls per UTC day for Ask, across all fans, to bound the bill. Past it, Ask reads by keywords. */
export const ASK_DAILY_CAP = 20_000;

export interface AskResult {
  answer: string;
  refused: boolean;
  reason?: RefusalReason;
  /** Who read the question: the model, or the keyword fallback. The answer is computed either way. */
  via: 'ai' | 'keywords';
}

const REFUSAL_TEXT: Record<RefusalReason, string> = {
  unsupported:
    'I can only answer questions about this match: the score, the chase, batters, bowlers, wickets, extras and recent overs. Try "Who is the top scorer?"',
  unknown_player: 'I could not find that player in this match. Try their surname, as shown on the scorecard.',
  unavailable: 'The match has not started yet, so there is nothing to answer from.',
};

function planPrompt(roster: readonly string[]) {
  return `You turn a cricket fan's question about one live T20 match into lookups. You never answer the question yourself.
Reply with json only, in this form: {"intents":[{"intent":"batter_stats","player":"Menon"}]}
Allowed intents: ${INTENTS.join(', ')}.
Optional fields: "player" (a name from the list below), "innings" (1 or 2), "over" (1-20), "count" (recent balls, 1-36).
- score: runs and wickets. run_rate: current run rate. chase: runs and balls needed.
- top_scorer, best_bowler: leaders of an innings. batter_stats, bowler_stats: one player's figures.
- last_wicket, fall_of_wickets: dismissals. boundaries: fours and sixes, of an innings or a player. extras: wides, no-balls, byes.
- at_crease: who is batting and bowling now. over_summary: one over, ball by ball. recent_balls: the last few balls.
Use at most ${MAX_INTENTS} intents. If the question is not about this match's data (predictions, opinions, other matches, anything else), reply {"intents":[]}.
Players: ${roster.join(', ')}.`;
}

const key = (i: Intent) => JSON.stringify([i.intent, i.player?.toLowerCase(), i.innings, i.over, i.count]);

export interface AskerOptions {
  /** Null runs Ask on the keyword router alone. */
  llm: LlmClient | null;
  timeoutMs?: number;
  /** Model calls allowed per UTC day. Signing up is free, so a per-fan limit alone does not bound the bill. */
  dailyCap?: number;
  now?: () => number;
  log?: (message: string) => void;
}

const dayOf = (ms: number) => Math.floor(ms / 86_400_000);

/**
 * Answers a fan's question. The model only picks lookups from a fixed list; every number and name in the
 * answer is computed from the stored match and written from a template, so the model cannot make one up.
 */
export function createAsker({ llm, timeoutMs = ASK_TIMEOUT_MS, dailyCap = ASK_DAILY_CAP, now = Date.now, log = () => {} }: AskerOptions) {
  let day = dayOf(now());
  let today = 0;

  /** Counts one model call, or false when today's are used up. */
  function takeCall(): boolean {
    if (dayOf(now()) !== day) {
      day = dayOf(now());
      today = 0;
    }
    if (today >= dailyCap) return false;
    if (++today === dailyCap) log(`Ask used its ${dailyCap} model calls for today: keywords only until midnight UTC`);
    return true;
  }

  async function plan(question: string, roster: string[]): Promise<{ intents: Intent[]; via: AskResult['via'] }> {
    if (llm && takeCall()) {
      try {
        const reply = await llm.complete({
          system: planPrompt(roster),
          user: question,
          json: true,
          maxTokens: 200,
          timeoutMs,
          temperature: 0,
        });
        const parsed = Plan.safeParse(JSON.parse(reply));
        if (parsed.success) return { intents: parsed.data.intents, via: 'ai' };
        log(`Ask plan did not fit the schema: ${reply.slice(0, 200)}`);
      } catch (error) {
        log(`Ask plan failed, using keywords: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { intents: routeByKeywords(question, roster), via: 'keywords' };
  }

  return {
    /** Model calls made today, UTC, against the daily cap. */
    usage(): { used: number; cap: number } {
      return { used: dayOf(now()) === day ? today : 0, cap: dailyCap };
    },

    async ask(question: string, view: MatchView | null): Promise<AskResult> {
      const refuse = (reason: RefusalReason, via: AskResult['via']): AskResult => ({
        answer: REFUSAL_TEXT[reason],
        refused: true,
        reason,
        via,
      });
      if (!view) return refuse('unavailable', 'keywords');
      const roster = view.state.teams.flatMap((t) => t.players.map((p) => p.name));
      const { intents, via } = await plan(question.trim().slice(0, MAX_QUESTION_CHARS), roster);
      const unique = [...new Map(intents.map((i) => [key(i), i])).values()].slice(0, MAX_INTENTS);
      if (unique.length === 0) return refuse('unsupported', via);

      const answers = unique.map((intent) => answer(intent, view));
      const texts = answers.flatMap((a) => (a.ok ? [a.text] : []));
      if (texts.length === 0) {
        const first = answers.find((a) => !a.ok);
        return refuse(first && !first.ok ? first.reason : 'unsupported', via);
      }
      return { answer: texts.join(' '), refused: false, via };
    },
  };
}

export type Asker = ReturnType<typeof createAsker>;
