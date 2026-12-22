import type { BallFacts } from '@krikbuzz/cricket';
import { describe, expect, it, vi } from 'vitest';
import { type ChatRequest, type LlmClient, LlmError } from '../llm.ts';
import { commentaryRequest, createCommentator } from './live.ts';

const dot: BallFacts = {
  innings: 1,
  over: 5,
  overText: '4.3',
  legal: true,
  strikerId: 'p4',
  strikerName: 'V. Menon',
  nonStrikerId: 'p2',
  bowlerId: 'q9',
  bowlerName: 'E. Narayan',
  runs: 0,
  batRuns: 0,
  extras: 0,
  extraType: null,
  shot: 'drive',
  zone: 'cover',
  length: 'full',
  wicket: null,
  overRuns: 3,
  overComplete: false,
  inningsComplete: false,
  matchComplete: false,
  score: { runs: 30, wickets: 1, legalBalls: 27, overs: '4.3', runRate: 6.67, target: null },
};
const names = {
  involved: ['V. Menon', 'R. Kulkarni', 'E. Narayan'],
  roster: ['V. Menon', 'R. Kulkarni', 'E. Narayan', 'A. Rao'],
  nonStriker: 'R. Kulkarni',
};

function fakeLlm(reply: (req: ChatRequest) => Promise<string>) {
  const complete = vi.fn(reply);
  const llm: LlmClient = { provider: 'deepseek', model: 'fake', complete };
  return { llm, complete };
}

describe('commentaryRequest', () => {
  it('gives the model surnames and the outcome in words, and no score', () => {
    const { user, system } = commentaryRequest(dot, 'R. Kulkarni');
    expect(JSON.parse(user)).toEqual({
      batter: 'Menon',
      nonStriker: 'Kulkarni',
      bowler: 'Narayan',
      outcome: 'dot ball, no run',
      shot: 'drive',
      fieldingArea: 'cover',
      length: 'full',
      phase: 'powerplay',
    });
    expect(user).not.toMatch(/\d/);
    expect(system).toMatch(/never write numbers/i);
  });

  it('names who is out on a wicket', () => {
    const runout: BallFacts = {
      ...dot,
      wicket: { kind: 'runout', playerOutId: 'p2', bowlerCredited: false, newBatterId: 'p5', strikerAfterId: 'p4' },
    };
    expect(JSON.parse(commentaryRequest(runout, 'R. Kulkarni').user)).toMatchObject({
      outcome: 'OUT, run out (the non-striker)',
      out: 'Kulkarni',
    });
  });
});

describe('createCommentator', () => {
  const make = (reply: (req: ChatRequest) => Promise<string>, extra = {}) => {
    const { llm, complete } = fakeLlm(reply);
    const log = vi.fn();
    const commentator = createCommentator({ llm, now: () => 0, log, ...extra });
    return { commentator, complete, log };
  };

  it('returns a line that passes the checks', async () => {
    const { commentator, complete } = make(() => Promise.resolve('"Menon leans into the drive, but cover is waiting."'));
    await expect(commentator.line(dot, names)).resolves.toBe('Menon leans into the drive, but cover is waiting.');
    expect(complete.mock.calls[0]![0]).toMatchObject({ timeoutMs: 4000, maxTokens: 80 });
    expect(commentator.stats()).toMatchObject({ calls: 1, accepted: 1 });
  });

  it('drops a line that invents facts, so the bank line stays', async () => {
    const { commentator, log } = make(() => Promise.resolve('Menon is on thirty now, and Sharma is applauding.'));
    await expect(commentator.line(dot, names)).resolves.toBeNull();
    expect(commentator.stats()).toMatchObject({ rejected: 1 });
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/rejected/));
  });

  it.each([
    ['a timeout', new LlmError('timeout', 'timed out')],
    ['a blank reply', new LlmError('empty', 'blank')],
    ['an HTTP error', new LlmError('http', 'busy', 429)],
    ['anything else', new Error('boom')],
  ])('returns null, without throwing, on %s', async (_, error) => {
    const { commentator } = make(() => Promise.reject(error));
    await expect(commentator.line(dot, names)).resolves.toBeNull();
    expect(commentator.stats()).toMatchObject({ failed: 1 });
  });

  it('skips balls while the in-flight calls are busy, and frees the slot afterwards', async () => {
    const pending: ((line: string) => void)[] = [];
    const { commentator, complete } = make(() => new Promise<string>((resolve) => pending.push(resolve)), {
      maxInFlight: 2,
    });
    const first = commentator.line(dot, names);
    const second = commentator.line(dot, names);
    await expect(commentator.line(dot, names)).resolves.toBeNull();
    expect(complete).toHaveBeenCalledTimes(2);

    pending[0]!('Menon defends.');
    await expect(first).resolves.toBe('Menon defends.');
    const fourth = commentator.line(dot, names);
    expect(complete).toHaveBeenCalledTimes(3);
    pending[1]!('Menon blocks.');
    pending[2]!('Narayan beats Menon.');
    await expect(Promise.all([second, fourth])).resolves.toEqual(['Menon blocks.', 'Narayan beats Menon.']);
    expect(commentator.stats()).toMatchObject({ calls: 3, skipped: 1, accepted: 3 });
  });

  it('stops at the daily cap and starts again the next UTC day', async () => {
    let now = Date.UTC(2026, 11, 22, 23, 59);
    const { llm, complete } = fakeLlm(() => Promise.resolve('Menon defends.'));
    const commentator = createCommentator({ llm, now: () => now, dailyCap: 2 });
    await commentator.line(dot, names);
    await commentator.line(dot, names);
    await expect(commentator.line(dot, names)).resolves.toBeNull();
    expect(complete).toHaveBeenCalledTimes(2);
    now = Date.UTC(2026, 11, 23, 0, 1);
    await expect(commentator.line(dot, names)).resolves.toBe('Menon defends.');
  });
});
