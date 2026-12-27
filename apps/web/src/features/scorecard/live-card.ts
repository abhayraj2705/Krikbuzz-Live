import type { BallMessage, OverStat, ScorecardReply } from '@krikbuzz/contracts';
import { foldLive } from '../matches/live-crease.ts';

export type Innings = ScorecardReply['innings'][number];

/** The overs with the balls bowled since the card was fetched added on. */
function liveOvers(overs: OverStat[], since: BallMessage[]): OverStat[] {
  const all = new Map(overs.map((o) => [o.over, { ...o }]));
  for (const ball of since) {
    const over = all.get(ball.over) ?? { over: ball.over, runs: 0, wickets: 0 };
    over.runs += ball.runs;
    if (ball.wicket) over.wickets++;
    all.set(ball.over, over);
  }
  return [...all.values()];
}

/** The card as of the newest ball, so its tables and graphs always agree with the scoreboard above them. */
export function liveCard(card: ScorecardReply, balls: BallMessage[]): ScorecardReply {
  return {
    ...card,
    innings: card.innings.map((innings) => {
      if (innings.number !== card.current.innings) return innings;
      const { since, batters, bowlers } = foldLive(card, innings, balls);
      const newest = since.at(-1);
      if (!newest) return innings;
      const extras = { ...innings.extras };
      for (const ball of since) {
        extras.total += ball.extras;
        if (ball.extraType) extras[ball.extraType] += ball.extras;
      }
      return {
        ...innings,
        score: newest.score,
        extras,
        batting: [...batters.values()],
        yetToBat: innings.yetToBat.filter((p) => !batters.has(p.id)),
        bowling: [...bowlers.values()],
        ...(innings.overs && { overs: liveOvers(innings.overs, since) }),
      };
    }),
  };
}

/** How a batter got out, as a scorecard puts it. */
export function dismissalText(dismissal: Innings['batting'][number]['dismissal']): string {
  if (!dismissal) return 'not out';
  if (dismissal.kind === 'runout') return 'run out';
  const by = dismissal.bowlerName ? `b ${dismissal.bowlerName}` : '';
  if (dismissal.kind === 'bowled') return by || 'bowled';
  return `${dismissal.kind} ${by}`.trim();
}
