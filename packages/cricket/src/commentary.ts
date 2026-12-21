import type { BallFacts } from './types.ts';

const RUNS = ['no run', 'one run', 'two runs', 'three runs', 'four runs', 'five runs', 'six runs'];
const HOW_OUT = { bowled: 'Bowled', caught: 'Caught', lbw: 'LBW', stumped: 'Stumped', runout: 'Run out' };

/** A plain line, so every ball has commentary until the AI line bank arrives in phase 6. */
export function templateLine(ball: BallFacts): string {
  const who = `${ball.bowlerName} to ${ball.strikerName}`;
  if (ball.wicket) return `${who}, OUT! ${HOW_OUT[ball.wicket.kind]}.`;
  if (ball.extraType === 'wide') return `${who}, wide.`;
  if (ball.extraType === 'noball') return `${who}, no-ball, ${RUNS[ball.batRuns]} off the bat.`;
  if (ball.extraType) return `${who}, ${RUNS[ball.extras]}, ${ball.extraType === 'bye' ? 'byes' : 'leg byes'}.`;
  if (ball.batRuns === 4) return `${who}, FOUR, ${ball.shot} to ${ball.zone}.`;
  if (ball.batRuns === 6) return `${who}, SIX, ${ball.shot} over ${ball.zone}.`;
  return `${who}, ${RUNS[ball.batRuns]}, ${ball.shot} to ${ball.zone}.`;
}
