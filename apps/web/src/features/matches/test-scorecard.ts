import type { ScorecardReply } from '@krikbuzz/contracts';

const players = (prefix: string, names: string[]) => names.map((name, i) => ({ id: `${prefix}${i + 1}`, name }));

/**
 * Loop 3 of the demo, in the second innings: Mumbai made 167/6, Chennai are 112/3 after 14.4 overs, with
 * L. Venkat on strike beside P. Ramaswamy and K. Iqbal bowling. Override what a test needs.
 */
export function makeScorecard(facts: Partial<ScorecardReply> = {}): ScorecardReply {
  const mum = players('p', ['A. Rao', 'R. Kulkarni', 'S. Pillai', 'V. Menon']);
  const che = players('q', ['H. Raghavan', 'G. Subramanian', 'L. Venkat', 'P. Ramaswamy', 'J. Krishnan', 'K. Iqbal']);
  const batter = (id: string, name: string, runs: number, balls: number, out = false) => ({
    id,
    name,
    runs,
    balls,
    fours: 2,
    sixes: 1,
    strikeRate: Math.round((runs * 1000) / balls) / 10,
    dismissal: out ? { kind: 'caught' as const, bowlerName: 'A. Rao' } : null,
  });
  return {
    matchId: 'demo',
    lastSeq: 120,
    loop: 3,
    complete: false,
    result: null,
    teams: [
      { id: 'mum', name: 'Mumbai Monsoons', shortName: 'MUM', players: mum, bowlerIds: [] },
      { id: 'che', name: 'Chennai Comets', shortName: 'CHE', players: che, bowlerIds: [] },
    ],
    current: { innings: 2, strikerId: 'q3', nonStrikerId: 'q4', bowlerId: 'p1' },
    innings: [
      {
        number: 1,
        battingTeam: { id: 'mum', name: 'Mumbai Monsoons' },
        bowlingTeamId: 'che',
        score: { runs: 167, wickets: 6, legalBalls: 120, overs: '20.0', runRate: 8.35, target: null },
        extras: { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 },
        fours: 12,
        sixes: 6,
        batting: [],
        yetToBat: [],
        bowling: [],
        fallOfWickets: [],
      },
      {
        number: 2,
        battingTeam: { id: 'che', name: 'Chennai Comets' },
        bowlingTeamId: 'mum',
        score: { runs: 112, wickets: 3, legalBalls: 88, overs: '14.4', runRate: 7.64, target: 168 },
        extras: { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 },
        fours: 9,
        sixes: 3,
        batting: [batter('q1', 'H. Raghavan', 30, 20, true), batter('q3', 'L. Venkat', 41, 30), batter('q4', 'P. Ramaswamy', 12, 10)],
        yetToBat: [],
        bowling: [{ id: 'p1', name: 'A. Rao', overs: '2.4', maidens: 0, runs: 22, wickets: 1, economy: 8.3, wides: 0, noballs: 0 }],
        fallOfWickets: [],
      },
    ],
    ...facts,
  };
}
