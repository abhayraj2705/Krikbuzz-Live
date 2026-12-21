import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { canFinish, pickBowler } from './bowlers.ts';
import { seededRng } from './rng.ts';
import { DEMO_TEAMS } from './teams.ts';

/** Tries every order. Slow, but obviously right. */
function bruteForce(overs: number, quotas: number[], last: number): boolean {
  if (overs === 0) return true;
  return quotas.some((q, i) => {
    if (i === last || q === 0) return false;
    quotas[i] = q - 1;
    const ok = bruteForce(overs - 1, quotas, i);
    quotas[i] = q;
    return ok;
  });
}

it('agrees with trying every order', async () => {
  await fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 9 }),
      fc.array(fc.integer({ min: 0, max: 4 }), { minLength: 1, maxLength: 5 }),
      fc.integer({ min: -1, max: 4 }),
      (overs, quotas, last) => {
        const named = Object.fromEntries(quotas.map((q, i) => [`b${i}`, q]));
        expect(canFinish(overs, named, `b${last}`)).toBe(bruteForce(overs, [...quotas], last));
      },
    ),
    { numRuns: 2000 },
  );
});

it('never gets stuck over 10,000 innings', () => {
  const team = DEMO_TEAMS[1];
  const rng = seededRng(7);
  const problems: string[] = []; // plain checks: expect() is too slow for 200,000 overs
  for (let innings = 0; innings < 10_000; innings++) {
    const overs: Record<string, number> = {};
    let last: string | null = null;
    for (let over = 0; over < 20; over++) {
      const id = pickBowler({ team, oversBowled: overs, lastOverBowlerId: last, oversLeft: 20 - over }, rng);
      overs[id] = (overs[id] ?? 0) + 1;
      if (id === last || overs[id] > 4) problems.push(`innings ${innings}, over ${over + 1}: ${id}`);
      last = id;
    }
  }
  expect(problems).toEqual([]);
}, 15_000);
