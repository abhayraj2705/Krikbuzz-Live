import { pickWeighted, type Rng } from './rng.ts';
import { MAX_BOWLER_OVERS } from './rules.ts';
import type { Team } from './types.ts';

/**
 * Whether `overs` more overs can be bowled with each bowler limited to `quotas[id]`,
 * no bowler bowling two in a row, and `last` having just bowled.
 * In any valid order a bowler bowls at most half the overs, rounded up, and `last`,
 * who cannot bowl the first, at most half rounded down. Those caps are also enough.
 */
export function canFinish(overs: number, quotas: Record<string, number>, last: string | null): boolean {
  let capped = 0;
  for (const [id, quota] of Object.entries(quotas)) {
    capped += Math.min(quota, id === last ? Math.floor(overs / 2) : Math.ceil(overs / 2));
  }
  return capped >= overs;
}

export interface BowlingSituation {
  team: Team;
  /** Overs each bowler has bowled so far this innings. */
  oversBowled: Record<string, number>;
  lastOverBowlerId: string | null;
  /** Including the over about to be bowled. */
  oversLeft: number;
}

/** Picks who bowls the next over, never someone who would leave the innings unfinishable. */
export function pickBowler({ team, oversBowled, lastOverBowlerId, oversLeft }: BowlingSituation, rng: Rng): string {
  const quotas = Object.fromEntries(team.bowlerIds.map((id) => [id, MAX_BOWLER_OVERS - (oversBowled[id] ?? 0)]));
  const choices = team.bowlerIds.filter((id) => {
    const quota = quotas[id]!;
    if (id === lastOverBowlerId || quota === 0) return false;
    quotas[id] = quota - 1;
    const ok = canFinish(oversLeft - 1, quotas, id);
    quotas[id] = quota;
    return ok;
  });
  if (choices.length === 0) throw new Error('No bowler can legally bowl this over');
  // Favour bowlers with more overs left, so the work spreads out.
  return pickWeighted(rng, choices.map((id) => [id, quotas[id]!] as const));
}
