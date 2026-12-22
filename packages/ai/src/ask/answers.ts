import { type BallFacts, BALLS_PER_OVER, type MatchState, OVERS, scorecard } from '@krikbuzz/cricket';
import type { Intent } from './intents.ts';

export type RefusalReason = 'unsupported' | 'unknown_player' | 'unavailable';

export type Answer = { ok: true; text: string } | { ok: false; reason: RefusalReason };

/** The match as Ask sees it: one consistent read of the current loop, up to asOfSeq. */
export interface MatchView {
  state: MatchState;
  /** The current loop's balls, oldest first. */
  balls: (BallFacts & { seq: number })[];
}

type Card = ReturnType<typeof scorecard>;
type InningsCard = Card['innings'][number];

const ORDINAL = ['', 'first', 'second'] as const;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fixed = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));

const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`);

/** "was caught by Iqbal", "was run out". */
function howOut(dismissal: { kind: string; bowlerName: string | null } | null): string {
  if (!dismissal) return 'is out';
  const by = dismissal.bowlerName;
  switch (dismissal.kind) {
    case 'bowled':
      return by ? `was bowled by ${by}` : 'was bowled';
    case 'caught':
      return by ? `was caught off ${by}` : 'was caught';
    case 'lbw':
      return by ? `was out lbw to ${by}` : 'was out lbw';
    case 'stumped':
      return by ? `was stumped off ${by}` : 'was stumped';
    default:
      return 'was run out';
  }
}

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row[j]!;
      row[j] = next;
    }
  }
  return row[b.length]!;
}

/**
 * The roster name a fan meant: full name, surname, initial and surname, a unique start of the surname, or a
 * surname one letter off. Null when nobody matches or more than one player does.
 */
export function resolvePlayer(asked: string, roster: readonly string[]): string | null {
  const q = normalise(asked);
  if (!q) return null;
  const parts = roster.map((name) => {
    const n = normalise(name);
    return { name, full: n, last: n.split(' ').at(-1)!, compact: n.replace(/ /g, '') };
  });
  const tries: ((p: (typeof parts)[number]) => boolean)[] = [
    (p) => p.full === q || p.compact === q.replace(/ /g, ''),
    (p) => p.last === q || q.endsWith(` ${p.last}`),
    (p) => q.length >= 3 && p.last.startsWith(q),
    (p) => q.length >= 5 && editDistance(p.last, q.split(' ').at(-1)!) <= 1,
  ];
  for (const test of tries) {
    const hits = parts.filter(test);
    if (hits.length === 1) return hits[0]!.name;
    if (hits.length > 1) return null;
  }
  return null;
}

/** A short label for a ball, like a scorer's: 0, 1, 4, 6, W, wd, nb+4, 2lb. */
export function ballCode(ball: BallFacts): string {
  if (ball.wicket) return 'W';
  switch (ball.extraType) {
    case 'wide':
      return ball.extras > 1 ? `${ball.extras}wd` : 'wd';
    case 'noball':
      return ball.batRuns > 0 ? `nb+${ball.batRuns}` : 'nb';
    case 'bye':
      return `${ball.extras}b`;
    case 'legbye':
      return `${ball.extras}lb`;
    case null:
      return String(ball.batRuns);
  }
}

export function answer(intent: Intent, view: MatchView): Answer {
  const card = scorecard(view.state);
  const roster = card.teams.flatMap((t) => t.players.map((p) => p.name));
  const ok = (text: string): Answer => ({ ok: true, text });
  const result = () => (view.state.result ? ` ${view.state.result.text.replace(/\.?$/, '.')}` : '');

  const pickInnings = (): InningsCard | Answer => {
    const number = intent.innings ?? card.current.innings;
    const inn = card.innings.find((i) => i.number === number);
    if (!inn) return ok(`The ${ORDINAL[number]} innings has not started yet.`);
    return inn;
  };
  const isAnswer = (x: InningsCard | Answer): x is Answer => 'ok' in x;
  const player = (): string | Answer => {
    const name = intent.player && resolvePlayer(intent.player, roster);
    return name || { ok: false, reason: 'unknown_player' };
  };

  switch (intent.intent) {
    case 'score': {
      const inn = pickInnings();
      if (isAnswer(inn)) return inn;
      const { runs, wickets, overs, target } = inn.score;
      const done = inn.number < view.state.innings.length || view.state.complete;
      const chasing = target !== null ? `, chasing ${target}` : '';
      const text = `${inn.battingTeam.name} ${done ? 'made' : 'are'} ${runs}/${wickets} ${done ? 'in' : 'after'} ${overs} overs${chasing}.`;
      return ok(view.state.complete ? `${text}${result()}` : text);
    }

    case 'run_rate': {
      const inn = pickInnings();
      if (isAnswer(inn)) return inn;
      const { runs, overs, runRate } = inn.score;
      return ok(`${possessive(inn.battingTeam.name)} run rate is ${fixed(runRate)} an over: ${plural(runs, 'run')} in ${overs} overs.`);
    }

    case 'chase': {
      const inn = card.innings.find((i) => i.number === 2);
      if (!inn) {
        const first = card.innings[0]!;
        return ok(`There is no chase yet: ${first.battingTeam.name} are batting first, ${first.score.runs}/${first.score.wickets} after ${first.score.overs} overs.`);
      }
      if (view.state.complete) return ok(`The chase is over.${result()}`);
      const need = inn.score.target! - inn.score.runs;
      const ballsLeft = OVERS * BALLS_PER_OVER - inn.score.legalBalls;
      const rate = fixed(Math.round(((need * BALLS_PER_OVER) / ballsLeft) * 100) / 100);
      return ok(`${inn.battingTeam.name} need ${plural(need, 'run')} from ${plural(ballsLeft, 'ball')}, a required rate of ${rate} an over, with ${plural(10 - inn.score.wickets, 'wicket')} in hand.`);
    }

    case 'top_scorer': {
      const inn = pickInnings();
      if (isAnswer(inn)) return inn;
      const best = Math.max(0, ...inn.batting.map((b) => b.runs));
      const tops = inn.batting.filter((b) => b.runs === best && b.balls > 0);
      if (tops.length === 0 || best === 0) return ok(`Nobody has scored a run off the bat yet in the ${ORDINAL[inn.number]} innings.`);
      const who = tops.map((b) => `${b.name} (${b.runs} off ${plural(b.balls, 'ball')})`).join(' and ');
      return ok(`Top scorer in the ${ORDINAL[inn.number]} innings: ${who}.`);
    }

    case 'batter_stats': {
      const name = player();
      if (typeof name !== 'string') return name;
      const bat = card.innings.flatMap((i) => i.batting).find((b) => b.name === name);
      if (!bat) return ok(`${name} has not batted yet.`);
      const how = bat.dismissal ? `${howOut(bat.dismissal)} for` : 'is not out on';
      return ok(`${name} ${how} ${bat.runs} off ${plural(bat.balls, 'ball')}, with ${plural(bat.fours, 'four')} and ${plural(bat.sixes, 'six', 'sixes')}, a strike rate of ${fixed(bat.strikeRate)}.`);
    }

    case 'best_bowler': {
      const inn = pickInnings();
      if (isAnswer(inn)) return inn;
      const bowlers = inn.bowling.filter((b) => b.overs !== '0.0');
      if (bowlers.length === 0) return ok(`Nobody has bowled yet in the ${ORDINAL[inn.number]} innings.`);
      const best = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0]!;
      return ok(`Best bowler in the ${ORDINAL[inn.number]} innings: ${best.name}, with ${best.wickets}/${best.runs} from ${best.overs} overs.`);
    }

    case 'bowler_stats': {
      const name = player();
      if (typeof name !== 'string') return name;
      const bowl = card.innings.flatMap((i) => i.bowling).find((b) => b.name === name);
      if (!bowl || bowl.overs === '0.0') return ok(`${name} has not bowled yet.`);
      return ok(`${name} has figures of ${bowl.wickets}/${bowl.runs} from ${bowl.overs} overs, an economy of ${fixed(bowl.economy)}, with ${plural(bowl.maidens, 'maiden')}.`);
    }

    case 'last_wicket': {
      const inn = [...card.innings].reverse().find((i) => i.fallOfWickets.length > 0);
      if (!inn) return ok('No wicket has fallen yet.');
      const fow = inn.fallOfWickets.at(-1)!;
      const bat = inn.batting.find((b) => b.id === fow.playerId)!;
      const where = inn.number === card.current.innings ? '' : ` of the ${ORDINAL[inn.number]} innings`;
      return ok(`The last wicket${where}: ${fow.name} ${howOut(bat.dismissal)} for ${bat.runs}, with the score at ${fow.runs}/${fow.wicket} after ${fow.overs} overs.`);
    }

    case 'fall_of_wickets': {
      const inn = pickInnings();
      if (isAnswer(inn)) return inn;
      if (inn.fallOfWickets.length === 0) return ok(`No wicket has fallen in the ${ORDINAL[inn.number]} innings.`);
      const list = inn.fallOfWickets.map((f) => `${f.runs}/${f.wicket} (${f.name}, ${f.overs} ov)`).join(', ');
      return ok(`Fall of wickets in the ${ORDINAL[inn.number]} innings: ${list}.`);
    }

    case 'boundaries': {
      if (intent.player) {
        const name = player();
        if (typeof name !== 'string') return name;
        const bat = card.innings.flatMap((i) => i.batting).find((b) => b.name === name);
        if (!bat) return ok(`${name} has not batted yet.`);
        return ok(`${name} has hit ${plural(bat.fours, 'four')} and ${plural(bat.sixes, 'six', 'sixes')}.`);
      }
      const inn = pickInnings();
      if (isAnswer(inn)) return inn;
      return ok(`${inn.battingTeam.name} have hit ${plural(inn.fours, 'four')} and ${plural(inn.sixes, 'six', 'sixes')} in the ${ORDINAL[inn.number]} innings.`);
    }

    case 'extras': {
      const inn = pickInnings();
      if (isAnswer(inn)) return inn;
      const e = inn.extras;
      return ok(`${plural(e.total, 'extra')} in the ${ORDINAL[inn.number]} innings: ${plural(e.wide, 'wide')}, ${plural(e.noball, 'no-ball')}, ${plural(e.bye, 'bye')} and ${plural(e.legbye, 'leg bye')}.`);
    }

    case 'at_crease': {
      if (view.state.complete) return ok(`The match is over.${result()}`);
      const inn = card.innings.at(-1)!;
      const nameOf = (id: string | null) => card.teams.flatMap((t) => t.players).find((p) => p.id === id)?.name;
      const striker = inn.batting.find((b) => b.id === card.current.strikerId)!;
      const other = inn.batting.find((b) => b.id === card.current.nonStrikerId)!;
      const bowler = nameOf(card.current.bowlerId);
      return ok(`${striker.name} (${striker.runs}) is on strike, with ${other.name} (${other.runs}) at the other end${bowler ? `. ${bowler} is bowling` : ''}.`);
    }

    case 'over_summary': {
      const latest = view.balls.at(-1);
      if (!latest) return { ok: false, reason: 'unavailable' };
      const innings = intent.innings ?? (intent.over ? card.current.innings : latest.innings);
      const over = intent.over ?? latest.over;
      if (over > OVERS) return ok(`An innings has only ${OVERS} overs.`);
      const balls = view.balls.filter((b) => b.innings === innings && b.over === over);
      if (balls.length === 0) return ok(`Over ${over} of the ${ORDINAL[innings]} innings has not been bowled yet.`);
      const runs = balls.reduce((sum, b) => sum + b.runs, 0);
      const wickets = balls.filter((b) => b.wicket).length;
      const bowler = balls[0]!.bowlerName;
      const done = balls.at(-1)!.overComplete;
      return ok(`Over ${over} of the ${ORDINAL[innings]} innings${done ? '' : ', so far'}, bowled by ${bowler}: ${plural(runs, 'run')} and ${plural(wickets, 'wicket')}. Ball by ball: ${balls.map(ballCode).join(', ')}.`);
    }

    case 'recent_balls': {
      const count = intent.count ?? 6;
      const balls = view.balls.slice(-count);
      if (balls.length === 0) return { ok: false, reason: 'unavailable' };
      const list = balls.map((b) => `${b.overText} ${ballCode(b)}`).join(', ');
      return ok(`The last ${plural(balls.length, 'ball')}, oldest first: ${list}.`);
    }
  }
}
