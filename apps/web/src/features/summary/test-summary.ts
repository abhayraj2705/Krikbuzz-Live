import type { InningsSummary } from '@krikbuzz/contracts';

/** A first-innings summary for tests. */
export const makeSummary = (over: Partial<InningsSummary> = {}): InningsSummary => ({
  matchId: 'demo',
  loop: 3,
  innings: 1,
  battingTeam: { id: 'mum', name: 'Mumbai Monsoons', shortName: 'MUM' },
  score: { runs: 173, wickets: 3, legalBalls: 120, overs: '20.0', runRate: 8.65, target: null },
  highlights: [
    { kind: 'batter', playerId: 'p1', name: 'V. Menon', runs: 68, balls: 41, fours: 5, sixes: 4 },
    { kind: 'bowler', playerId: 'q6', name: 'K. Iqbal', wickets: 2, runs: 24, overs: '4.0' },
    { kind: 'over', over: 18, runs: 21, bowlerId: 'q3', bowlerName: 'S. Pillai' },
  ],
  lines: ['V. Menon top-scored with 68 off 41 balls, with 4 sixes.', 'K. Iqbal took 2 for 24 in 4 overs.', 'The 18th over, from S. Pillai, went for 21.'],
  source: 'template',
  createdAt: new Date().toISOString(),
  ...over,
});
