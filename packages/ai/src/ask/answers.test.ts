import { applyBall, DEMO_TEAMS, type MatchState, newMatch, seededRng, simulate } from '@krikbuzz/cricket';
import { describe, expect, it } from 'vitest';
import { type Answer, answer, ballCode, type MatchView, resolvePlayer } from './answers.ts';
import type { Intent } from './intents.ts';

/** A match played until `stop` says so, with its balls. */
function play(seed: number, stop: (state: MatchState) => boolean): MatchView {
  const rng = seededRng(seed);
  let state = newMatch(DEMO_TEAMS, 1);
  const balls: MatchView['balls'] = [];
  while (!state.complete && !stop(state)) {
    const next = applyBall(state, simulate(state, rng));
    balls.push({ ...next.ball, seq: balls.length + 1 });
    state = next.state;
  }
  return { state, balls };
}

const chasing = play(3, (s) => s.innings.length === 2 && s.innings[1]!.legalBalls >= 40);
const first = chasing.state.innings[0]!;
const second = chasing.state.innings[1]!;
const text = (intent: Intent, view = chasing) => {
  const a: Answer = answer(intent, view);
  if (!a.ok) throw new Error(`refused: ${a.reason}`);
  return a.text;
};
const roster = DEMO_TEAMS.flatMap((t) => t.players.map((p) => p.name));
const nameOf = (id: string) => roster[DEMO_TEAMS.flatMap((t) => t.players).findIndex((p) => p.id === id)]!;
const overs = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

describe('each intent answers with the stored numbers', () => {
  it('score', () => {
    expect(text({ intent: 'score' })).toContain(`${second.runs}/${second.wickets} after ${overs(second.legalBalls)} overs, chasing ${second.target}`);
    expect(text({ intent: 'score', innings: 1 })).toContain(`made ${first.runs}/${first.wickets} in ${overs(first.legalBalls)} overs`);
  });

  it('run_rate', () => {
    const rate = Math.round((second.runs * 600) / second.legalBalls) / 100;
    expect(text({ intent: 'run_rate' })).toContain(`run rate is ${rate}`);
  });

  it('chase', () => {
    const need = second.target! - second.runs;
    const left = 120 - second.legalBalls;
    expect(text({ intent: 'chase' })).toContain(`need ${need} runs from ${left} balls`);
    expect(text({ intent: 'chase' })).toContain(`${10 - second.wickets} wickets in hand`);
  });

  it('top_scorer', () => {
    const best = [...first.batters].sort((a, b) => b.runs - a.runs)[0]!;
    expect(text({ intent: 'top_scorer', innings: 1 })).toContain(`${best.name} (${best.runs} off ${best.balls} balls)`);
  });

  it('batter_stats', () => {
    const bat = first.batters.find((b) => b.balls > 3)!;
    const said = text({ intent: 'batter_stats', player: bat.name.split(' ').at(-1)! });
    expect(said).toContain(`${bat.name} `);
    expect(said).toContain(` ${bat.runs} off ${bat.balls} ball`);
    expect(said).toMatch(new RegExp(`${bat.fours} fours?`));
  });

  it('best_bowler', () => {
    const best = [...first.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0]!;
    expect(text({ intent: 'best_bowler', innings: 1 })).toContain(`${best.name}, with ${best.wickets}/${best.runs} from ${overs(best.legalBalls)} overs`);
  });

  it('bowler_stats', () => {
    const bowler = second.bowlers[0]!;
    expect(text({ intent: 'bowler_stats', player: bowler.name })).toContain(`figures of ${bowler.wickets}/${bowler.runs} from ${overs(bowler.legalBalls)} overs`);
  });

  it('last_wicket', () => {
    const inn = second.fallOfWickets.length ? second : first;
    const fow = inn.fallOfWickets.at(-1)!;
    expect(text({ intent: 'last_wicket' })).toContain(`${nameOf(fow.playerId)}`);
    expect(text({ intent: 'last_wicket' })).toContain(`${fow.runs}/${fow.wicket} after ${fow.overs} overs`);
  });

  it('fall_of_wickets', () => {
    const said = text({ intent: 'fall_of_wickets', innings: 1 });
    for (const f of first.fallOfWickets) expect(said).toContain(`${f.runs}/${f.wicket} (${nameOf(f.playerId)}, ${f.overs} ov)`);
  });

  it('boundaries', () => {
    expect(text({ intent: 'boundaries', innings: 1 })).toMatch(new RegExp(`${first.fours} fours? and ${first.sixes} sixe?s?`));
  });

  it('extras', () => {
    const e = first.extras;
    expect(text({ intent: 'extras', innings: 1 })).toContain(`${e.wide + e.noball + e.bye + e.legbye} extra`);
    expect(text({ intent: 'extras', innings: 1 })).toMatch(new RegExp(`${e.wide} wides?, ${e.noball} no-balls?`));
  });

  it('at_crease', () => {
    const striker = second.batters.find((b) => b.id === second.strikerId)!;
    expect(text({ intent: 'at_crease' })).toContain(`${striker.name} (${striker.runs}) is on strike`);
    expect(text({ intent: 'at_crease' })).toContain(nameOf(second.nonStrikerId));
  });

  it('over_summary', () => {
    const over3 = chasing.balls.filter((b) => b.innings === 1 && b.over === 3);
    const said = text({ intent: 'over_summary', innings: 1, over: 3 });
    expect(said).toContain(`${over3.reduce((s, b) => s + b.runs, 0)} run`);
    expect(said).toContain(`Ball by ball: ${over3.map(ballCode).join(', ')}.`);
    expect(said).toContain(over3[0]!.bowlerName);
  });

  it('recent_balls', () => {
    const last = chasing.balls.slice(-4);
    expect(text({ intent: 'recent_balls', count: 4 })).toBe(
      `The last 4 balls, oldest first: ${last.map((b) => `${b.overText} ${ballCode(b)}`).join(', ')}.`,
    );
  });
});

describe('edge cases', () => {
  const early = play(3, (s) => s.innings[0]!.legalBalls >= 1);

  it('refuses a player not in the match', () => {
    expect(answer({ intent: 'batter_stats', player: 'Tendulkar' }, chasing)).toEqual({ ok: false, reason: 'unknown_player' });
    expect(answer({ intent: 'bowler_stats' }, chasing)).toEqual({ ok: false, reason: 'unknown_player' });
  });

  it('says plainly what has not happened yet', () => {
    expect(text({ intent: 'score', innings: 2 }, early)).toBe('The second innings has not started yet.');
    expect(text({ intent: 'chase' }, early)).toMatch(/^There is no chase yet/);
    expect(text({ intent: 'bowler_stats', player: 'Rane' }, early)).toBe('Y. Rane has not bowled yet.');
    expect(text({ intent: 'over_summary', over: 9 }, early)).toBe('Over 9 of the first innings has not been bowled yet.');
    expect(text({ intent: 'over_summary', over: 30 }, early)).toBe('An innings has only 20 overs.');
  });

  it('gives the result once the match is over', () => {
    const done = play(3, () => false);
    expect(text({ intent: 'at_crease' }, done)).toBe(`The match is over. ${done.state.result!.text}.`);
  });
});

describe('resolvePlayer', () => {
  it.each([
    ['V. Menon', 'V. Menon'],
    ['menon', 'V. Menon'],
    ['v menon', 'V. Menon'],
    ['Kulk', 'R. Kulkarni'],
    ['Kulkarny', 'R. Kulkarni'],
    ['Subramaniam', 'G. Subramanian'],
  ])('%s is %s', (asked, name) => {
    expect(resolvePlayer(asked, roster)).toBe(name);
  });

  it.each(['Tendulkar', 'R', '', 'Ra', 'Kulkarnee'])('%s is nobody', (asked) => {
    expect(resolvePlayer(asked, roster)).toBeNull();
  });
});
