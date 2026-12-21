import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { applyBall, fold, newMatch } from './engine.ts';
import { seededRng } from './rng.ts';
import { simulate } from './simulate.ts';
import { DEMO_TEAMS } from './teams.ts';
import type { BallFacts, Delivery, MatchState } from './types.ts';

function playMatch(seed: number, loop = 1) {
  const rng = seededRng(seed);
  const balls: (BallFacts & Delivery)[] = [];
  let state: MatchState = newMatch(DEMO_TEAMS, loop);
  while (!state.complete) {
    const d = simulate(state, rng);
    const result = applyBall(state, d); // throws on any illegal delivery
    balls.push({ ...d, ...result.ball });
    state = result.state;
    if (balls.length > 400) throw new Error('match never ended');
  }
  return { state, balls };
}

it('plays legal, finished matches whose cards add up', async () => {
  await fc.assert(
    fc.property(fc.integer(), (seed) => {
      const { state } = playMatch(seed);
      for (const inn of state.innings) {
        expect(inn.legalBalls).toBeLessThanOrEqual(120);
        expect(inn.wickets).toBeLessThanOrEqual(10);
        const extras = Object.values(inn.extras).reduce((a, b) => a + b, 0);
        expect(inn.batters.reduce((sum, b) => sum + b.runs, 0) + extras).toBe(inn.runs);
        expect(inn.bowlers.reduce((sum, b) => sum + b.wickets, 0)).toBeLessThanOrEqual(inn.wickets);
        for (const b of inn.bowlers) expect(b.legalBalls).toBeLessThanOrEqual(24);
      }
      expect(state.result?.text).toMatch(/won by|tied/);
    }),
    { numRuns: 150 },
  );
});

it('rebuilds the same state from its balls, after a trip through JSON', async () => {
  await fc.assert(
    fc.property(fc.integer(), fc.integer({ min: 1, max: 50 }), (seed, loop) => {
      const { state, balls } = playMatch(seed, loop);
      const stored = JSON.parse(JSON.stringify(balls)) as Delivery[];
      expect(fold(newMatch(DEMO_TEAMS, loop), stored)).toEqual(state);
    }),
    { numRuns: 30 },
  );
});

it('repeats exactly for the same seed', () => {
  expect(playMatch(42).balls).toEqual(playMatch(42).balls);
});

it('scores like a T20 and fits the ball budget', () => {
  const firsts: number[] = [];
  const lengths: number[] = [];
  for (let seed = 1; seed <= 200; seed++) {
    const { state, balls } = playMatch(seed);
    firsts.push(state.innings[0]!.runs);
    lengths.push(balls.length);
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  expect(mean(firsts)).toBeGreaterThan(140);
  expect(mean(firsts)).toBeLessThan(195);
  // About 250 balls a loop is what the retention and cost figures assume.
  expect(mean(lengths)).toBeGreaterThan(200);
  expect(mean(lengths)).toBeLessThan(265);
});

it('describes the ball from its outcome', () => {
  const { balls } = playMatch(3);
  for (const ball of balls) {
    if (ball.wicket?.kind === 'bowled') expect(ball.zone).toBe('stumps');
    if (ball.batRuns === 6) expect(['loft', 'pull', 'sweep', 'slog', 'drive']).toContain(ball.shot);
    if (ball.extraType === 'wide') expect(ball.shot).toBe('leave');
  }
});
