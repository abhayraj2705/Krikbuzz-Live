import type { BallMessage, MatchListItem, OverKey } from '@krikbuzz/contracts';

const BALLS_PER_OVER = 6;
const OVERS = 20;

export interface NextOver {
  /** The over fans can predict: the one after the over in progress or about to start. */
  key: OverKey;
  /** Legal balls left before it starts and predictions close. */
  ballsUntilLock: number;
}

/**
 * Which over to predict. The match reply is refreshed only now and then, so a newer live ball wins.
 * The same rule as the server's nextOver: the over in progress or about to start is already too late.
 */
export function nextOverFrom(match: MatchListItem, latest: BallMessage | null): NextOver {
  const live = latest && latest.seq > match.lastSeq ? latest : null;
  if (!live) {
    const ballsUntilLock = match.complete ? 1 : BALLS_PER_OVER - (match.score.legalBalls % BALLS_PER_OVER);
    return { key: match.nextOver, ballsUntilLock };
  }

  const { loop } = live;
  if (live.matchComplete) return { key: { loop: loop + 1, innings: 1, over: 1 }, ballsUntilLock: 1 };
  // Innings 2 is about to start, so its over 1 is already too late.
  if (live.inningsComplete) return { key: { loop, innings: 2, over: 2 }, ballsUntilLock: BALLS_PER_OVER };

  const legal = live.score.legalBalls;
  const ballsUntilLock = BALLS_PER_OVER - (legal % BALLS_PER_OVER);
  const candidate = Math.floor(legal / BALLS_PER_OVER) + 2;
  if (candidate <= OVERS) return { key: { loop, innings: live.innings, over: candidate }, ballsUntilLock };
  const key = live.innings === 1 ? { loop, innings: 2, over: 1 } : { loop: loop + 1, innings: 1, over: 1 };
  return { key, ballsUntilLock };
}

export const sameOver = (a: OverKey, b: OverKey) => a.loop === b.loop && a.innings === b.innings && a.over === b.over;

/** "6.1 to 6.6" for over 7: the labels fans see. */
export const ballRange = (over: number) => `${over - 1}.1 to ${over - 1}.6`;
