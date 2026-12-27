import type { MatchListItem } from '@krikbuzz/contracts';

const BALLS_IN_INNINGS = 120;
const ORDINAL = ['', 'first', 'second'];

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export const stageText = (match: MatchListItem) => `Match ${match.loop}, ${ORDINAL[match.innings]} innings`;

/** The state of play in one line: the result, the chase, or who is batting first. */
export function situationText(match: MatchListItem): string {
  const { score } = match;
  if (match.complete && match.result) return match.result.text;
  const batting = match.teams.find((t) => t.id === match.battingTeamId);
  if (score.target === null) return `${batting?.name ?? 'The side'} batting first`;
  return `${batting?.shortName ?? 'They'} need ${plural(score.target - score.runs, 'run')} from ${plural(BALLS_IN_INNINGS - score.legalBalls, 'ball')}`;
}

/** Each side's score from the list alone. The target gives the first innings total, but not its wickets. */
export function sideScore(match: MatchListItem, teamId: string): { runs: string; overs: string | null } | null {
  const { score } = match;
  if (teamId === match.battingTeamId) return { runs: `${score.runs}/${score.wickets}`, overs: score.overs };
  return score.target === null ? null : { runs: String(score.target - 1), overs: null };
}
