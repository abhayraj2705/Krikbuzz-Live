import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyBall, currentInnings, newMatch } from './engine.ts';
import { type HighlightBall, inningsHighlights } from './highlights.ts';
import { seededRng } from './rng.ts';
import { simulate } from './simulate.ts';
import { DEMO_TEAMS } from './teams.ts';
import { allOut, bowl, play, start } from './test-helpers.ts';
import type { BallFacts, MatchState } from './types.ts';

/** A whole simulated match, with every ball as the worker stores it. */
function playMatch(seed: number): { state: MatchState; balls: BallFacts[] } {
  const rng = seededRng(seed);
  let state = newMatch(DEMO_TEAMS, 1);
  const balls: BallFacts[] = [];
  while (!state.complete) {
    const next = applyBall(state, simulate(state, rng));
    state = next.state;
    balls.push(next.ball);
  }
  return { state, balls };
}

/** The same figures, counted straight from the balls, apart from the engine. */
function tally(balls: BallFacts[], innings: number) {
  const mine = balls.filter((b) => b.innings === innings);
  const batters = new Map<string, { runs: number; balls: number }>();
  const bowlers = new Map<string, { wickets: number; runs: number; legal: number }>();
  const overs = new Map<number, number>();
  for (const b of mine) {
    const bat = batters.get(b.strikerId) ?? { runs: 0, balls: 0 };
    bat.runs += b.batRuns;
    if (b.extraType !== 'wide') bat.balls++;
    batters.set(b.strikerId, bat);
    const bowl = bowlers.get(b.bowlerId) ?? { wickets: 0, runs: 0, legal: 0 };
    if (b.wicket?.bowlerCredited) bowl.wickets++;
    if (b.extraType !== 'bye' && b.extraType !== 'legbye') bowl.runs += b.runs;
    if (b.legal) bowl.legal++;
    bowlers.set(b.bowlerId, bowl);
    overs.set(b.over, (overs.get(b.over) ?? 0) + b.runs);
  }
  return { batters, bowlers, overs };
}

describe('inningsHighlights', () => {
  it('picks the top batter, the best bowler and the costliest over, matching the stored balls', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 2 ** 31 - 1 }), fc.constantFrom<1 | 2>(1, 2), (seed, innings) => {
        const { state, balls } = playMatch(seed);
        const summary = inningsHighlights(state, innings, balls);
        const counted = tally(balls, innings);
        const [batter, bowler, over] = summary.highlights;

        expect(batter.kind).toBe('batter');
        const topRuns = Math.max(...[...counted.batters.values()].map((b) => b.runs));
        expect(batter.kind === 'batter' && batter.runs).toBe(topRuns);
        expect(batter.kind === 'batter' && counted.batters.get(batter.playerId)).toEqual({ runs: batter.runs, balls: batter.kind === 'batter' && batter.balls });

        expect(bowler.kind).toBe('bowler');
        if (bowler.kind === 'bowler') {
          const mostWickets = Math.max(...[...counted.bowlers.values()].map((b) => b.wickets));
          expect(bowler.wickets).toBe(mostWickets);
          const theirs = counted.bowlers.get(bowler.playerId)!;
          expect({ wickets: theirs.wickets, runs: theirs.runs }).toEqual({ wickets: bowler.wickets, runs: bowler.runs });
          if (mostWickets > 0) {
            const fewest = Math.min(...[...counted.bowlers.values()].filter((b) => b.wickets === mostWickets).map((b) => b.runs));
            expect(bowler.runs).toBe(fewest);
          }
        }

        expect(over.kind).toBe('over');
        if (over.kind === 'over') {
          expect(over.runs).toBe(Math.max(...counted.overs.values()));
          expect(counted.overs.get(over.over)).toBe(over.runs);
          expect(balls.find((b) => b.innings === innings && b.over === over.over)?.bowlerId).toBe(over.bowlerId);
        }

        const inn = state.innings[innings - 1]!;
        expect(summary.score.runs).toBe(inn.runs);
        expect(summary.score.wickets).toBe(inn.wickets);
        expect(summary.battingTeam.id).toBe(inn.battingTeamId);
      }),
      { numRuns: 40 },
    );
  });

  it('breaks a tie for top score by fewer balls faced', () => {
    let state = start();
    const balls: HighlightBall[] = [];
    const record = (d: Parameters<typeof bowl>[1]) => {
      const next = bowl(state, d);
      state = next.state;
      balls.push(next.ball);
    };
    // A: dot, four, single = 5 off 3, then B on strike: four, single = 5 off 2.
    for (const batRuns of [0, 4, 1, 4, 1]) record({ batRuns });
    const [a, b] = currentInnings(state).batters;
    expect([a!.runs, a!.balls, b!.runs, b!.balls]).toEqual([5, 3, 5, 2]);
    expect(inningsHighlights(state, 1, balls).highlights[0]).toMatchObject({ kind: 'batter', playerId: b!.id, runs: 5, balls: 2 });
  });

  it('with no wickets, names the most economical bowler', () => {
    let state = start();
    const balls: HighlightBall[] = [];
    for (let i = 0; i < 6; i++) {
      const next = bowl(state, { batRuns: 4 });
      state = next.state;
      balls.push(next.ball);
    }
    for (let i = 0; i < 6; i++) {
      const next = bowl(state, { batRuns: 0 });
      state = next.state;
      balls.push(next.ball);
    }
    const bowler = inningsHighlights(state, 1, balls).highlights[1];
    expect(bowler).toMatchObject({ kind: 'bowler', wickets: 0, runs: 0, overs: '1.0' });
  });

  it('refuses an innings that has not started', () => {
    expect(() => inningsHighlights(start(), 2, [])).toThrow(/not started/);
  });

  it('with no wickets and nobody through an over yet, still names a bowler', () => {
    let state = start();
    const balls: HighlightBall[] = [];
    for (let i = 0; i < 3; i++) {
      const next = bowl(state, { batRuns: 1 });
      state = next.state;
      balls.push(next.ball);
    }
    expect(inningsHighlights(state, 1, balls).highlights[1]).toMatchObject({ kind: 'bowler', runs: 3, overs: '0.3' });
  });

  it("refuses an innings without its balls, which the costliest over needs", () => {
    const state = allOut(play(start(), 7, { batRuns: 1 }));
    expect(() => inningsHighlights(state, 1, [])).toThrow(/balls/);
  });
});
