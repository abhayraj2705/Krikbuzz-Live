import { BALLS_PER_OVER, MAX_BOWLER_OVERS, OVERS, STATE_VERSION, WICKETS } from './rules.ts';
import type {
  BallFacts,
  BallWicket,
  BatterCard,
  BowlerCard,
  Delivery,
  InningsState,
  MatchResult,
  MatchState,
  Player,
  Score,
  Team,
} from './types.ts';

export class InvalidDelivery extends Error {}

export const oversText = (legalBalls: number) =>
  `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;

export const runRate = (runs: number, legalBalls: number) =>
  legalBalls === 0 ? 0 : Math.round((runs * BALLS_PER_OVER * 100) / legalBalls) / 100;

export const scoreOf = (inn: InningsState): Score => ({
  runs: inn.runs,
  wickets: inn.wickets,
  legalBalls: inn.legalBalls,
  overs: oversText(inn.legalBalls),
  runRate: runRate(inn.runs, inn.legalBalls),
  target: inn.target,
});

export function currentInnings(state: MatchState): InningsState {
  const inn = state.innings.at(-1);
  if (!inn) throw new Error('The match has no innings');
  return inn;
}

export function teamById(state: MatchState, id: string): Team {
  const team = state.teams.find((t) => t.id === id);
  if (!team) throw new Error(`Unknown team ${id}`);
  return team;
}

const batterCard = (p: Player): BatterCard => ({
  id: p.id,
  name: p.name,
  runs: 0,
  balls: 0,
  fours: 0,
  sixes: 0,
  out: null,
});

function newInnings(number: 1 | 2, batting: Team, bowling: Team, target: number | null): InningsState {
  const [first, second] = batting.players;
  if (!first || !second) throw new Error(`${batting.name} has fewer than two players`);
  return {
    number,
    battingTeamId: batting.id,
    bowlingTeamId: bowling.id,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0 },
    fours: 0,
    sixes: 0,
    strikerId: first.id,
    nonStrikerId: second.id,
    bowlerId: null,
    lastOverBowlerId: null,
    overDeliveries: 0,
    overRuns: 0,
    overConceded: 0,
    batters: [batterCard(first), batterCard(second)],
    bowlers: [],
    fallOfWickets: [],
    target,
    complete: false,
  };
}

/** A fresh match. The side batting first alternates from loop to loop. */
export function newMatch(teams: readonly [Team, Team], loop: number): MatchState {
  for (const t of teams) {
    if (t.players.length !== WICKETS + 1) throw new Error(`${t.name} needs eleven players`);
  }
  const order: [Team, Team] = loop % 2 === 1 ? [teams[0], teams[1]] : [teams[1], teams[0]];
  return {
    version: STATE_VERSION,
    loop,
    teams: structuredClone(order),
    innings: [newInnings(1, order[0], order[1], null)],
    complete: false,
    result: null,
  };
}

/** The next player in the batting order who has not batted, if any. */
export function nextBatter(state: MatchState): Player | null {
  const inn = currentInnings(state);
  const team = teamById(state, inn.battingTeamId);
  return team.players.find((p) => !inn.batters.some((b) => b.id === p.id)) ?? null;
}

const isInt = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

function checkRuns({ extraType, batRuns, extras }: Delivery): void {
  const ok = {
    none: isInt(batRuns, 0, 6) && extras === 0,
    noball: isInt(batRuns, 0, 6) && extras === 1,
    wide: batRuns === 0 && isInt(extras, 1, 5),
    bye: batRuns === 0 && isInt(extras, 1, 4),
    legbye: batRuns === 0 && isInt(extras, 1, 4),
  }[extraType ?? 'none'];
  if (!ok) {
    throw new InvalidDelivery(`Impossible runs: ${batRuns} bat, ${extras} extras on ${extraType ?? 'a normal ball'}`);
  }
}

function checkWicket(d: Delivery, strikerId: string, nonStrikerId: string): void {
  const w = d.wicket;
  if (!w) return;
  const allowed = d.extraType === null || w.kind === 'runout' || (d.extraType === 'wide' && w.kind === 'stumped');
  if (!allowed) throw new InvalidDelivery(`A batter cannot be ${w.kind} off a ${d.extraType}`);
  const canBeOut = w.kind === 'runout' ? [strikerId, nonStrikerId] : [strikerId];
  if (!canBeOut.includes(w.playerOutId)) throw new InvalidDelivery(`${w.playerOutId} cannot be ${w.kind} here`);
}

function bowlerFor(state: MatchState, inn: InningsState, bowlerId: string): BowlerCard {
  if (inn.overDeliveries > 0) {
    if (bowlerId !== inn.bowlerId) throw new InvalidDelivery('The bowler cannot change mid-over');
  } else if (bowlerId === inn.lastOverBowlerId) {
    throw new InvalidDelivery('A bowler cannot bowl two overs in a row');
  }
  let card = inn.bowlers.find((b) => b.id === bowlerId);
  if (!card) {
    const player = teamById(state, inn.bowlingTeamId).players.find((p) => p.id === bowlerId);
    if (!player) throw new InvalidDelivery(`${bowlerId} is not in the bowling side`);
    card = { id: player.id, name: player.name, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noballs: 0 };
    inn.bowlers.push(card);
  }
  if (inn.overDeliveries === 0 && card.legalBalls >= MAX_BOWLER_OVERS * BALLS_PER_OVER) {
    throw new InvalidDelivery(`${card.name} has already bowled four overs`);
  }
  inn.bowlerId = bowlerId;
  return card;
}

// Teams never change once a match starts, so they are shared. Everything else is copied.
const copyInnings = (i: InningsState): InningsState => ({
  ...i,
  extras: { ...i.extras },
  batters: i.batters.map((b) => ({ ...b })),
  bowlers: i.bowlers.map((b) => ({ ...b })),
  fallOfWickets: i.fallOfWickets.map((f) => ({ ...f })),
});

function swapStrike(inn: InningsState): void {
  [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];
}

function resultOf(state: MatchState): MatchResult {
  const [first, second] = state.innings as [InningsState, InningsState];
  const name = (id: string) => teamById(state, id).name;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (second.runs >= second.target!) {
    return {
      winnerTeamId: second.battingTeamId,
      text: `${name(second.battingTeamId)} won by ${plural(WICKETS - second.wickets, 'wicket')}`,
    };
  }
  if (second.runs === first.runs) return { winnerTeamId: null, text: 'Match tied' };
  return {
    winnerTeamId: first.battingTeamId,
    text: `${name(first.battingTeamId)} won by ${plural(first.runs - second.runs, 'run')}`,
  };
}

/**
 * The one definition of scoring. Pure: returns a new state and the facts about the ball,
 * and throws InvalidDelivery for anything impossible. The worker, recovery and tests all use it.
 */
export function applyBall(state: MatchState, d: Delivery): { state: MatchState; ball: BallFacts } {
  if (state.complete) throw new InvalidDelivery('The match is over');
  checkRuns(d);
  const s: MatchState = { ...state, innings: state.innings.map(copyInnings) };
  const inn = currentInnings(s);
  const { strikerId, nonStrikerId } = inn;
  checkWicket(d, strikerId, nonStrikerId);
  const bowler = bowlerFor(s, inn, d.bowlerId);

  const legal = d.extraType !== 'wide' && d.extraType !== 'noball';
  const over = Math.floor(inn.legalBalls / BALLS_PER_OVER) + 1;
  const overText = `${over - 1}.${(inn.legalBalls % BALLS_PER_OVER) + 1}`;
  const runs = d.batRuns + d.extras;
  const conceded = d.batRuns + (legal ? 0 : d.extras);
  const striker = inn.batters.find((b) => b.id === strikerId)!;

  inn.runs += runs;
  if (d.extraType) inn.extras[d.extraType] += d.extras;
  striker.runs += d.batRuns;
  if (d.extraType !== 'wide') striker.balls++;
  if (d.batRuns === 4) {
    striker.fours++;
    inn.fours++;
  }
  if (d.batRuns === 6) {
    striker.sixes++;
    inn.sixes++;
  }
  bowler.runs += conceded;
  if (d.extraType === 'wide') bowler.wides++;
  if (d.extraType === 'noball') bowler.noballs++;
  if (legal) {
    bowler.legalBalls++;
    inn.legalBalls++;
  }
  inn.overDeliveries++;
  inn.overRuns += runs;
  inn.overConceded += conceded;

  let wicket: BallWicket | null = null;
  if (d.wicket) {
    const { kind, playerOutId } = d.wicket;
    const credited = kind !== 'runout';
    inn.wickets++;
    inn.batters.find((b) => b.id === playerOutId)!.out = { kind, bowlerId: credited ? bowler.id : null };
    if (credited) bowler.wickets++;
    inn.fallOfWickets.push({
      wicket: inn.wickets,
      runs: inn.runs,
      playerId: playerOutId,
      overs: oversText(inn.legalBalls),
    });
    wicket = { kind, playerOutId, bowlerCredited: credited, newBatterId: null, strikerAfterId: null };
    if (inn.wickets < WICKETS) {
      const next = nextBatter(s)!;
      const survivor = playerOutId === strikerId ? nonStrikerId : strikerId;
      const facing = kind === 'runout' ? d.wicket.strikerAfterId : next.id;
      if (facing !== survivor && facing !== next.id) {
        throw new InvalidDelivery('After a run out, one of the two batters now in must face');
      }
      inn.batters.push(batterCard(next));
      inn.strikerId = facing;
      inn.nonStrikerId = facing === survivor ? next.id : survivor;
      wicket.newBatterId = next.id;
      wicket.strikerAfterId = facing;
    }
  } else if ((runs - (legal ? 0 : 1)) % 2 === 1) {
    // Only runs physically run swap ends. Boundaries are even, so parity is enough.
    swapStrike(inn);
  }

  const overRuns = inn.overRuns;
  const overEnds = legal && inn.legalBalls % BALLS_PER_OVER === 0;
  const inningsEnds =
    inn.wickets === WICKETS ||
    inn.legalBalls === OVERS * BALLS_PER_OVER ||
    (inn.target !== null && inn.runs >= inn.target);
  if (overEnds || inningsEnds) {
    if (overEnds && inn.overConceded === 0) bowler.maidens++;
    inn.lastOverBowlerId = inn.bowlerId;
    inn.bowlerId = null;
    inn.overDeliveries = 0;
    inn.overRuns = 0;
    inn.overConceded = 0;
    if (!inningsEnds) swapStrike(inn);
  }
  const score = scoreOf(inn);

  if (inningsEnds) {
    inn.complete = true;
    if (inn.number === 1) {
      const batting = teamById(s, inn.bowlingTeamId);
      s.innings.push(newInnings(2, batting, teamById(s, inn.battingTeamId), inn.runs + 1));
    } else {
      s.complete = true;
      s.result = resultOf(s);
    }
  }

  return {
    state: s,
    ball: {
      innings: inn.number,
      over,
      overText,
      legal,
      strikerId,
      strikerName: striker.name,
      nonStrikerId,
      bowlerId: bowler.id,
      bowlerName: bowler.name,
      runs,
      batRuns: d.batRuns,
      extras: d.extras,
      extraType: d.extraType,
      shot: d.shot,
      zone: d.zone,
      length: d.length,
      wicket,
      overRuns,
      overComplete: overEnds || inningsEnds,
      inningsComplete: inningsEnds,
      matchComplete: s.complete,
      score,
    },
  };
}

/** Replays deliveries from a starting state: how recovery rebuilds a match from stored balls. */
export function fold(initial: MatchState, deliveries: Iterable<Delivery>): MatchState {
  let state = initial;
  for (const d of deliveries) state = applyBall(state, d).state;
  return state;
}
