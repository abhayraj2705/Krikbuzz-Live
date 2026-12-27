import type { BallMessage, ScorecardReply } from '@krikbuzz/contracts';

const BALLS_PER_OVER = 6;

export interface CreaseBatter {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  onStrike: boolean;
}

export interface CreaseBowler {
  id: string;
  name: string;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface Crease {
  batters: CreaseBatter[];
  bowler: CreaseBowler | null;
}

const legalBallsOf = (overs: string) => {
  const [whole = '0', part = '0'] = overs.split('.');
  return Number(whole) * BALLS_PER_OVER + Number(part);
};
const oversOf = (legalBalls: number) => `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Who faces the next ball, by the same rule as the engine: runs physically run swap ends, and so does an over's end. */
function strikerAfter(ball: BallMessage): string {
  if (ball.wicket) return ball.wicket.strikerAfterId ?? ball.strikerId;
  const legal = ball.extraType !== 'wide' && ball.extraType !== 'noball';
  const ran = ball.runs - (legal ? 0 : 1);
  let striker = ran % 2 === 1 ? ball.nonStrikerId : ball.strikerId;
  if (ball.overComplete) striker = striker === ball.strikerId ? ball.nonStrikerId : ball.strikerId;
  return striker;
}

type Innings = ScorecardReply['innings'][number];

/**
 * An innings as of the newest ball. The card is fetched after each wicket and over, not after every ball, so
 * the balls bowled since it are added on top here.
 */
export function foldLive(card: ScorecardReply, innings: Innings, balls: BallMessage[]) {
  const since = balls.filter((b) => b.seq > card.lastSeq && b.loop === card.loop && b.innings === innings.number);
  const players = new Map(card.teams.flatMap((t) => t.players).map((p) => [p.id, p.name]));
  const batters = new Map(innings.batting.map((b) => [b.id, { ...b }]));
  const bowlers = new Map(innings.bowling.map((b) => [b.id, { ...b, legalBalls: legalBallsOf(b.overs) }]));

  let strikerId = card.current.strikerId;
  let nonStrikerId = card.current.nonStrikerId;
  let bowlerId = card.current.bowlerId;
  for (const ball of since) {
    const legal = ball.extraType !== 'wide' && ball.extraType !== 'noball';
    const striker = batters.get(ball.strikerId) ?? { id: ball.strikerId, name: ball.strikerName, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, dismissal: null };
    striker.runs += ball.batRuns;
    if (ball.extraType !== 'wide') striker.balls++;
    if (ball.batRuns === 4) striker.fours++;
    if (ball.batRuns === 6) striker.sixes++;
    striker.strikeRate = striker.balls === 0 ? 0 : round1((striker.runs * 100) / striker.balls);
    batters.set(striker.id, striker);
    if (ball.wicket) {
      const out = batters.get(ball.wicket.playerOutId);
      if (out) out.dismissal = { kind: ball.wicket.kind, bowlerName: ball.wicket.bowlerCredited ? ball.bowlerName : null };
    }

    const bowler = bowlers.get(ball.bowlerId) ?? { id: ball.bowlerId, name: ball.bowlerName, overs: '0.0', maidens: 0, runs: 0, wickets: 0, economy: 0, wides: 0, noballs: 0, legalBalls: 0 };
    bowler.runs += ball.batRuns + (legal ? 0 : ball.extras);
    if (legal) bowler.legalBalls++;
    if (ball.wicket?.bowlerCredited) bowler.wickets++;
    bowler.overs = oversOf(bowler.legalBalls);
    bowler.economy = bowler.legalBalls === 0 ? 0 : round1((bowler.runs * BALLS_PER_OVER) / bowler.legalBalls);
    bowlers.set(bowler.id, bowler);
    bowlerId = ball.bowlerId;

    // The pair after the ball: a new batter replaces the one out.
    let pair = [ball.strikerId, ball.nonStrikerId];
    if (ball.wicket?.newBatterId) {
      const { newBatterId, playerOutId } = ball.wicket;
      pair = pair.map((id) => (id === playerOutId ? newBatterId : id));
      if (!batters.has(newBatterId)) {
        batters.set(newBatterId, { id: newBatterId, name: players.get(newBatterId) ?? '', runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, dismissal: null });
      }
    }
    strikerId = strikerAfter(ball);
    nonStrikerId = pair.find((id) => id !== strikerId) ?? nonStrikerId;
  }
  return { since, batters, bowlers, strikerId, nonStrikerId, bowlerId };
}

/** The two batters and the bowler, as of the newest ball. Null when the card is from another innings or match than the balls: it is about to be fetched again. */
export function liveCrease(card: ScorecardReply, balls: BallMessage[]): Crease | null {
  const innings = card.innings.find((i) => i.number === card.current.innings);
  if (!innings) return null;
  const latest = balls.at(-1);
  if (latest && (latest.loop !== card.loop || latest.innings !== card.current.innings) && latest.seq > card.lastSeq) return null;
  const { batters, bowlers, strikerId, nonStrikerId, bowlerId } = foldLive(card, innings, balls);

  const crease = [strikerId, nonStrikerId]
    .map((id) => batters.get(id))
    .filter((b) => b !== undefined && !b.dismissal)
    .map((b) => ({ id: b!.id, name: b!.name, runs: b!.runs, balls: b!.balls, fours: b!.fours, sixes: b!.sixes, strikeRate: b!.strikeRate, onStrike: b!.id === strikerId }));
  const bowler = bowlerId ? bowlers.get(bowlerId) : undefined;
  return {
    batters: crease,
    bowler: bowler
      ? { id: bowler.id, name: bowler.name, overs: bowler.overs, maidens: bowler.maidens, runs: bowler.runs, wickets: bowler.wickets, economy: bowler.economy }
      : null,
  };
}
