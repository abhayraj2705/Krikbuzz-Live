import type { BallMessage } from '@krikbuzz/contracts';
import { momentOf } from '../celebrations/moments.ts';

/** A line about the match, set among the fans' messages, so the chat shows what they are reacting to. */
export interface MatchNote {
  id: string;
  kind: 'wicket' | 'six' | 'innings' | 'winner';
  text: string;
  /** ISO time: where it goes among the messages. */
  at: string;
}

/** Only the balls fans shout about: wickets, sixes and the end of an innings. Every four would drown the chat. */
export function notesFrom(balls: BallMessage[], nameOf: (id: string) => string | undefined): MatchNote[] {
  const notes: MatchNote[] = [];
  for (const ball of balls) {
    const at = ball.createdAt;
    const score = `${ball.score.runs}/${ball.score.wickets}`;
    // A ball that ends the match counts as a win there, so its wicket or six is read as if it did not.
    const moment = momentOf({ ...ball, matchComplete: false }, { battingTeamId: null, teams: [], nameOf });
    if (moment?.kind === 'wicket') {
      notes.push({ id: `${ball.seq}-w`, kind: 'wicket', text: `Wicket! ${moment.batter} is out. ${score}`, at });
    } else if (moment?.kind === 'six') {
      notes.push({ id: `${ball.seq}-6`, kind: 'six', text: `Six! ${moment.batter} off ${moment.bowler}. ${score}`, at });
    }
    if (ball.matchComplete) notes.push({ id: `${ball.seq}-end`, kind: 'innings', text: `Match over at ${score}`, at });
    else if (ball.inningsComplete) notes.push({ id: `${ball.seq}-end`, kind: 'innings', text: `Innings over at ${score}`, at });
  }
  return notes;
}

/** Ready-made lines for one tap, chosen by the last thing that happened. */
export function quickLines(lastNote: MatchNote | undefined, battingTeam: string | undefined): string[] {
  const team = battingTeam ? `Come on ${battingTeam}!` : 'What a match!';
  if (lastNote?.kind === 'wicket') return ['Huge wicket!', 'What a ball!', team];
  if (lastNote?.kind === 'six') return ['What a hit!', 'Out of the park!', team];
  return [team, 'Great over', 'This is tight!'];
}
