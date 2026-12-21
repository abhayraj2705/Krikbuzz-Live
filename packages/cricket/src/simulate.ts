import { pickBowler } from './bowlers.ts';
import { currentInnings, nextBatter, teamById } from './engine.ts';
import { pickOne, pickWeighted, type Rng } from './rng.ts';
import { BALLS_PER_OVER, OVERS } from './rules.ts';
import type { Delivery, MatchState, WicketKind } from './types.ts';

type Outcome = 'W' | 0 | 1 | 2 | 3 | 4 | 6;
type Weights<T> = readonly (readonly [T, number])[];

// Relative weights for a legal ball off the bat, by phase of the innings.
const OUTCOMES: Record<'powerplay' | 'middle' | 'death', Weights<Outcome>> = {
  powerplay: [['W', 4], [0, 40], [1, 29], [2, 7], [3, 1], [4, 15], [6, 4]],
  middle: [['W', 4], [0, 33], [1, 40], [2, 10], [3, 1], [4, 8], [6, 4]],
  death: [['W', 7], [0, 28], [1, 31], [2, 8], [3, 1], [4, 13], [6, 10]],
};

const WICKETS: Weights<WicketKind> = [['caught', 55], ['bowled', 20], ['lbw', 12], ['runout', 8], ['stumped', 5]];

const LENGTHS = ['full', 'good', 'short', 'yorker', 'full toss'] as const;

const LOOKS = {
  dot: {
    shots: ['defence', 'leave', 'drive', 'cut', 'pull', 'flick'],
    zones: ['pitch', 'keeper', 'cover', 'point', 'mid-on', 'mid-off'],
  },
  run: {
    shots: ['push', 'flick', 'drive', 'cut', 'pull', 'glance', 'nudge'],
    zones: ['cover', 'point', 'midwicket', 'square leg', 'mid-on', 'mid-off', 'third man', 'fine leg', 'long-on', 'long-off'],
  },
  four: {
    shots: ['drive', 'cut', 'pull', 'sweep', 'glance', 'edge'],
    zones: ['cover', 'point', 'midwicket', 'square leg', 'fine leg', 'third man', 'long-off', 'long-on'],
  },
  six: {
    shots: ['loft', 'pull', 'sweep', 'slog', 'drive'],
    zones: ['long-on', 'long-off', 'midwicket', 'cow corner', 'square leg', 'deep cover'],
  },
  caught: {
    shots: ['drive', 'pull', 'loft', 'edge', 'cut'],
    zones: ['cover', 'midwicket', 'long-on', 'long-off', 'slip', 'keeper', 'point'],
  },
} as const;

function look(rng: Rng, kind: keyof typeof LOOKS) {
  const { shots, zones } = LOOKS[kind];
  return { shot: pickOne(rng, shots), zone: pickOne(rng, zones) };
}

const lookForRuns = (runs: number) => (runs === 0 ? 'dot' : runs === 4 ? 'four' : runs === 6 ? 'six' : 'run');

/** Decides the next delivery. The result is always legal for applyBall. */
export function simulate(state: MatchState, rng: Rng): Delivery {
  const inn = currentInnings(state);
  const over = Math.floor(inn.legalBalls / BALLS_PER_OVER) + 1;
  const bowlerId =
    inn.bowlerId ??
    pickBowler(
      {
        team: teamById(state, inn.bowlingTeamId),
        oversBowled: Object.fromEntries(inn.bowlers.map((b) => [b.id, Math.floor(b.legalBalls / BALLS_PER_OVER)])),
        lastOverBowlerId: inn.lastOverBowlerId,
        oversLeft: OVERS - over + 1,
      },
      rng,
    );
  const base = { bowlerId, length: pickOne(rng, LENGTHS), batRuns: 0, extras: 0, wicket: null };

  const extra = rng();
  if (extra < 0.03) {
    const extras = pickWeighted(rng, [[1, 88], [2, 8], [5, 4]] as const);
    return { ...base, extraType: 'wide', extras, shot: 'leave', zone: 'wide' };
  }
  if (extra < 0.037) {
    const batRuns = pickWeighted(rng, [[0, 40], [1, 35], [4, 15], [6, 10]] as const);
    return { ...base, extraType: 'noball', extras: 1, batRuns, ...look(rng, lookForRuns(batRuns)) };
  }
  if (extra < 0.052) {
    const extraType = rng() < 0.5 ? 'bye' : 'legbye';
    return { ...base, extraType, extras: rng() < 0.85 ? 1 : 4, shot: 'miss', zone: 'keeper' };
  }

  let weights = OUTCOMES[over <= 6 ? 'powerplay' : over >= 17 ? 'death' : 'middle'];
  if (inn.target !== null) {
    // A steep chase means more risk: more sixes and more wickets.
    const required = ((inn.target - inn.runs) * BALLS_PER_OVER) / (OVERS * BALLS_PER_OVER - inn.legalBalls);
    if (required > 10) weights = weights.map(([o, w]) => [o, o === 'W' || o === 6 ? w * 1.6 : w] as const);
  }
  const outcome = pickWeighted(rng, weights);
  if (outcome !== 'W') {
    return { ...base, extraType: null, batRuns: outcome, ...look(rng, lookForRuns(outcome)) };
  }

  const kind = pickWeighted(rng, WICKETS);
  if (kind === 'runout') {
    const playerOutId = rng() < 0.5 ? inn.strikerId : inn.nonStrikerId;
    const survivor = playerOutId === inn.strikerId ? inn.nonStrikerId : inn.strikerId;
    const strikerAfterId = rng() < 0.5 ? survivor : (nextBatter(state)?.id ?? null);
    const batRuns = rng() < 0.5 ? 0 : 1;
    return { ...base, extraType: null, batRuns, ...look(rng, 'run'), wicket: { kind, playerOutId, strikerAfterId } };
  }
  const shape =
    kind === 'bowled'
      ? { shot: pickOne(rng, ['drive', 'defence', 'miss']), zone: 'stumps' }
      : kind === 'lbw'
        ? { shot: 'miss', zone: 'pad' }
        : kind === 'stumped'
          ? { shot: 'charge', zone: 'keeper' }
          : look(rng, 'caught');
  return { ...base, extraType: null, ...shape, wicket: { kind, playerOutId: inn.strikerId } };
}
