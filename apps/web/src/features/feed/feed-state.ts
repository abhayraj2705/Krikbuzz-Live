import type { BallMessage, ResetMessage } from '@krikbuzz/contracts';
import type { FeedStatus } from '../../shared/realtime/feed-connection.ts';

/** A whole match is at most about 270 balls, extras included. */
export const MAX_BALLS = 300;

export interface FeedState {
  /** The current match only, oldest first. */
  balls: BallMessage[];
  status: FeedStatus;
  /** When the newest ball arrived, in ms since the epoch. */
  lastBallAt: number | null;
}

export type FeedAction =
  | { type: 'ball'; ball: BallMessage; at: number }
  | { type: 'reset'; reset: ResetMessage }
  | { type: 'status'; status: FeedStatus }
  | { type: 'commentary'; ballSeq: number; text: string };

export const emptyFeed: FeedState = { balls: [], status: 'connecting', lastBallAt: null };

export function feedReducer(state: FeedState, action: FeedAction): FeedState {
  switch (action.type) {
    case 'ball': {
      const { ball, at } = action;
      const loop = state.balls.at(-1)?.loop ?? ball.loop;
      if (ball.loop < loop) return state; // replay from a match that has ended
      const balls = ball.loop > loop ? [ball] : [...state.balls, ball].slice(-MAX_BALLS);
      return { ...state, balls, lastBallAt: at };
    }
    case 'reset':
      // "ahead" means the server's seqs restarted below ours: what we hold no longer lines up.
      return action.reset.reason === 'ahead' ? { ...state, balls: [] } : state;
    case 'status':
      return { ...state, status: action.status };
    case 'commentary': {
      const { ballSeq, text } = action;
      if (!state.balls.some((b) => b.seq === ballSeq)) return state;
      const balls = state.balls.map((b) => (b.seq === ballSeq ? { ...b, commentary: text, commentarySource: 'live' as const } : b));
      return { ...state, balls };
    }
  }
}

/** The balls of the newest over, extras included. */
export function currentOver(balls: BallMessage[]): BallMessage[] {
  const last = balls.at(-1);
  if (!last) return [];
  return balls.filter((b) => b.loop === last.loop && b.innings === last.innings && b.over === last.over);
}

/** Short scorebook label: 0, 4, W, Wd, 5Wd, 7Nb, 2B, 1Lb. */
export function ballLabel(ball: BallMessage): string {
  if (ball.wicket) return 'W';
  switch (ball.extraType) {
    case 'wide':
      return ball.runs === 1 ? 'Wd' : `${ball.runs}Wd`;
    case 'noball':
      return ball.runs === 1 ? 'Nb' : `${ball.runs}Nb`;
    case 'bye':
      return `${ball.runs}B`;
    case 'legbye':
      return `${ball.runs}Lb`;
    case null:
      return String(ball.runs);
  }
}

/**
 * What the screen reader status line says for a ball, or null for nothing.
 * Wickets, over ends and the result always; every ball only when the fan asks for it.
 */
export function announcement(ball: BallMessage, everyBall: boolean): string | null {
  const score = `Score ${ball.score.runs} for ${ball.score.wickets}.`;
  if (ball.matchComplete) return `${ball.commentary} The match is over.`;
  if (ball.wicket) return `Wicket. ${ball.commentary} ${score}`;
  if (ball.overComplete) return `End of over ${ball.over}: ${ball.overRuns} ${ball.overRuns === 1 ? 'run' : 'runs'}. ${score}`;
  return everyBall ? `${ball.overText}: ${ball.commentary}` : null;
}
