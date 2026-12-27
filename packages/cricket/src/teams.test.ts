import { describe, expect, it } from 'vitest';
import { FIXTURES } from './teams.ts';

describe('FIXTURES', () => {
  it('plays the demo and at least two other matches, each with its own id', () => {
    expect(FIXTURES[0]!.id).toBe('demo');
    expect(FIXTURES.length).toBeGreaterThanOrEqual(3);
    expect(new Set(FIXTURES.map((f) => f.id)).size).toBe(FIXTURES.length);
    // The WebSocket gateway takes only these characters.
    for (const { id } of FIXTURES) expect(id).toMatch(/^[\w-]{1,64}$/);
  });

  it('gives every side eleven players and six bowlers, and no name twice in a match', () => {
    for (const { teams } of FIXTURES) {
      const players = teams.flatMap((t) => t.players);
      for (const t of teams) {
        expect(t.players).toHaveLength(11);
        expect(t.bowlerIds).toHaveLength(6);
      }
      expect(new Set(players.map((p) => p.id)).size).toBe(22);
      // Ask finds a player by surname, so two alike would be ambiguous.
      expect(new Set(players.map((p) => p.name.split(' ').at(-1))).size).toBe(22);
    }
  });
});
