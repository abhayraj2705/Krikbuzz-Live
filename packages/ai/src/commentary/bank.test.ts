import { applyBall, type BallFacts, DEMO_TEAMS, newMatch, seededRng, simulate } from '@krikbuzz/cricket';
import { describe, expect, it } from 'vitest';
import { BANK, bankLine, type Outcome, outcomeOf, surname } from './bank.ts';
import { validateLine } from './validate.ts';

const players = DEMO_TEAMS.flatMap((t) => t.players);
const nameOf = (id: string) => players.find((p) => p.id === id)!.name;
const roster = players.map((p) => p.name);
const namesFor = (ball: BallFacts) => ({
  involved: [ball.strikerName, nameOf(ball.nonStrikerId), ball.bowlerName],
  roster,
});

/** Every ball of a few whole simulated matches. */
function simulatedBalls(matches: number): BallFacts[] {
  const balls: BallFacts[] = [];
  for (let seed = 1; seed <= matches; seed++) {
    const rng = seededRng(seed);
    let state = newMatch(DEMO_TEAMS, 1);
    while (!state.complete) {
      const next = applyBall(state, simulate(state, rng));
      balls.push(next.ball);
      state = next.state;
    }
  }
  return balls;
}

const balls = simulatedBalls(60);

describe('the commentary bank', () => {
  it('has lines for every outcome the simulator produces, and the simulator produces every outcome', () => {
    const seen = new Set(balls.map(outcomeOf));
    expect([...seen].sort()).toEqual(Object.keys(BANK).sort());
    for (const lines of Object.values(BANK)) expect(lines.length).toBeGreaterThanOrEqual(3);
  });

  it('every line of every bank passes the live-line validator for the balls it describes', () => {
    const failures: string[] = [];
    const checked = new Map<Outcome, number>();
    for (const ball of balls) {
      const outcome = outcomeOf(ball);
      // The first few balls of each outcome, each one checked against every line of its bank.
      const count = checked.get(outcome) ?? 0;
      if (count >= 5) continue;
      checked.set(outcome, count + 1);
      for (let seq = 0; seq < BANK[outcome].length * 4; seq++) {
        const line = bankLine(ball, seq);
        const result = validateLine(line, ball, namesFor(ball));
        if (!result.ok) failures.push(`${outcome}: "${line}" (${result.reason})`);
      }
    }
    expect([...new Set(failures)]).toEqual([]);
  });

  it('fills every slot', () => {
    for (const ball of balls.slice(0, 500)) expect(bankLine(ball, ball.over)).not.toMatch(/[{}]/);
  });

  it('picks the same line for the same seq, and spreads neighbouring seqs over the bank', () => {
    const ball = balls.find((b) => outcomeOf(b) === 'dot')!;
    expect(bankLine(ball, 41)).toBe(bankLine(ball, 41));
    const picked = new Set(Array.from({ length: 40 }, (_, seq) => bankLine(ball, seq)));
    expect(picked.size).toBe(BANK.dot.length);
  });

  it('uses surnames', () => {
    expect(surname('V. Menon')).toBe('Menon');
    expect(surname('Menon')).toBe('Menon');
    const ball = balls.find((b) => outcomeOf(b) === 'four')!;
    const line = bankLine(ball, 3);
    expect(line).toContain(surname(ball.strikerName));
    expect(line).not.toContain(ball.strikerName);
  });

  it.each<[Partial<BallFacts>, Outcome]>([
    [{ shot: 'leave', zone: 'keeper' }, 'dot_leave'],
    [{ shot: 'drive', zone: 'keeper' }, 'dot_beaten'],
    [{ batRuns: 2, runs: 2 }, 'runs2'],
    [{ extraType: 'wide', extras: 5, runs: 5 }, 'wide_runs'],
    [{ extraType: 'noball', extras: 1, batRuns: 4, runs: 5 }, 'noball_four'],
    [{ extraType: 'bye', extras: 4, runs: 4 }, 'bye_runs'],
    [{ wicket: { kind: 'caught', playerOutId: 'p4', bowlerCredited: true, newBatterId: null, strikerAfterId: null }, zone: 'slip' }, 'caught_behind'],
    [{ wicket: { kind: 'runout', playerOutId: 'p2', bowlerCredited: false, newBatterId: null, strikerAfterId: null } }, 'runout_other'],
  ])('classifies %o as %s', (change, outcome) => {
    const base = balls.find((b) => outcomeOf(b) === 'dot')!;
    expect(outcomeOf({ ...base, strikerId: 'p4', nonStrikerId: 'p2', ...change })).toBe(outcome);
  });
});
