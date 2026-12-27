import type { OverStat, ScorecardReply } from '@krikbuzz/contracts';

export const OVERS = 20;

/** One side's innings, ready to draw. */
export interface Side {
  innings: number;
  team: string;
  /** Goes with the team, not the innings: a side keeps its colour whoever bats first. */
  color: string;
  score: string;
  overs: OverStat[];
  /** The total after each over, from nought at the start. `x` is in overs, so an over in progress ends part way. */
  points: { x: number; runs: number; wickets: number; over: number }[];
}

const COLORS = ['var(--color-side-a)', 'var(--color-side-b)'];

/** Every innings that has overs to draw, in batting order. */
export function sidesOf(card: ScorecardReply): Side[] {
  // By id, not by place: the card lists the side batting first first, which changes from match to match.
  const ids = card.teams.map((t) => t.id).sort();
  return card.innings.flatMap((innings) => {
    const { overs } = innings;
    if (!overs?.length) return [];
    let runs = 0;
    const points = overs.map((o) => {
      runs += o.runs;
      return { x: Math.min(o.over, innings.score.legalBalls / 6), runs, wickets: o.wickets, over: o.over };
    });
    return [
      {
        innings: innings.number,
        team: card.teams.find((t) => t.id === innings.battingTeam.id)?.shortName ?? innings.battingTeam.name,
        color: COLORS[ids.indexOf(innings.battingTeam.id)] ?? COLORS[0]!,
        score: `${innings.score.runs}/${innings.score.wickets}`,
        overs,
        points: [{ x: 0, runs: 0, wickets: 0, over: 0 }, ...points],
      },
    ];
  });
}

/** Round ticks from nought to at least `max`, about four of them. */
export function ticksTo(max: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50].find((s) => max / s <= 4.5) ?? 100;
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, i) => i * step);
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "9 runs, 1 wicket". */
export const overText = (o: OverStat) => plural(o.runs, 'run') + (o.wickets > 0 ? `, ${plural(o.wickets, 'wicket')}` : '');

/** "98/3" after a given over, or null when the side has not got that far. */
export function totalAfter(side: Side, over: number): string | null {
  const at = side.points.findIndex((p) => p.over === over);
  if (at < 0) return null;
  const wickets = side.points.slice(0, at + 1).reduce((sum, p) => sum + p.wickets, 0);
  return `${side.points[at]!.runs}/${wickets}`;
}

/** A side's total part way through its innings, read off its line. `x` is in overs. */
export function runsAt(side: Side, x: number): number {
  const i = side.points.findIndex((p) => p.x >= x);
  if (i < 0) return side.points.at(-1)!.runs;
  const to = side.points[i]!;
  const from = side.points[i - 1];
  return from ? from.runs + ((to.runs - from.runs) * (x - from.x)) / (to.x - from.x) : to.runs;
}
