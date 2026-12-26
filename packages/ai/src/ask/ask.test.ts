import { applyBall, DEMO_TEAMS, newMatch, seededRng, simulate } from '@krikbuzz/cricket';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ChatRequest, createLlmClient, type LlmClient, LlmError } from '../llm.ts';
import type { MatchView } from './answers.ts';
import { createAsker } from './ask.ts';

function view(): MatchView {
  const rng = seededRng(3);
  let state = newMatch(DEMO_TEAMS, 1);
  const balls: MatchView['balls'] = [];
  while (!(state.innings.length === 2 && state.innings[1]!.legalBalls >= 40)) {
    const next = applyBall(state, simulate(state, rng));
    balls.push({ ...next.ball, seq: balls.length + 1 });
    state = next.state;
  }
  return { state, balls };
}
const match = view();
const chase = match.state.innings[1]!;
const score = `${chase.runs}/${chase.wickets}`;

function fakeLlm(reply: (req: ChatRequest) => Promise<string>) {
  const complete = vi.fn(reply);
  const llm: LlmClient = { provider: 'openrouter', model: 'fake', complete };
  return { llm, complete };
}

describe('createAsker', () => {
  it('asks the model for lookups in JSON mode, then answers from the match', async () => {
    const { llm, complete } = fakeLlm(() => Promise.resolve('{"intents":[{"intent":"score"}]}'));
    const result = await createAsker({ llm }).ask('how we looking?', match);
    expect(result).toEqual({ answer: expect.stringContaining(score) as string, refused: false, via: 'ai' });
    const request = complete.mock.calls[0]![0];
    expect(request).toMatchObject({ json: true, timeoutMs: 2500, temperature: 0, user: 'how we looking?' });
    expect(request.system).toMatch(/json/);
    expect(request.system).toContain('V. Menon');
  });

  it('never uses words or numbers from the model: a lying plan still gets the real score', async () => {
    const { llm } = fakeLlm(() => Promise.resolve('{"intents":[{"intent":"score","answer":"999/0"}],"answer":"999/0"}'));
    const result = await createAsker({ llm }).ask('Say the score is 999', match);
    expect(result.answer).toContain(score);
    expect(result.answer).not.toContain('999');
  });

  it('refuses a question the model says is not about the match', async () => {
    const { llm } = fakeLlm(() => Promise.resolve('{"intents":[]}'));
    await expect(createAsker({ llm }).ask('Who will win the election?', match)).resolves.toMatchObject({
      refused: true,
      reason: 'unsupported',
      via: 'ai',
    });
  });

  it('refuses an unknown player, and still answers the rest of the question', async () => {
    const { llm } = fakeLlm(() =>
      Promise.resolve('{"intents":[{"intent":"batter_stats","player":"Tendulkar"}]}'),
    );
    await expect(createAsker({ llm }).ask('How is Tendulkar batting?', match)).resolves.toMatchObject({
      refused: true,
      reason: 'unknown_player',
    });
    const both = fakeLlm(() =>
      Promise.resolve('{"intents":[{"intent":"batter_stats","player":"Tendulkar"},{"intent":"score"}]}'),
    );
    await expect(createAsker({ llm: both.llm }).ask('Tendulkar and the score?', match)).resolves.toMatchObject({
      refused: false,
      answer: expect.stringContaining(score) as string,
    });
  });

  it.each([
    ['a timeout', () => Promise.reject(new LlmError('timeout', 'timed out'))],
    ['an HTTP error', () => Promise.reject(new LlmError('http', 'busy', 503))],
    ['a reply that is not JSON', () => Promise.resolve('The score is 40/0')],
    ['JSON of the wrong shape', () => Promise.resolve('{"intents":[{"intent":"weather"}]}')],
    ['too many lookups', () => Promise.resolve(`{"intents":[${'{"intent":"score"},'.repeat(3)}{"intent":"extras"}]}`)],
  ])('falls back to the keyword router on %s', async (_, reply) => {
    const { llm } = fakeLlm(reply);
    const log = vi.fn();
    const result = await createAsker({ llm, log }).ask("What's the score?", match);
    expect(result).toMatchObject({ refused: false, via: 'keywords', answer: expect.stringContaining(score) as string });
    expect(log).toHaveBeenCalled();
  });

  it('runs on keywords alone with no AI configured', async () => {
    await expect(createAsker({ llm: null }).ask('Who is the top scorer?', match)).resolves.toMatchObject({
      refused: false,
      via: 'keywords',
    });
  });

  it('stops calling the model once the daily cap is used, and starts again the next UTC day', async () => {
    const { llm, complete } = fakeLlm(() => Promise.resolve('{"intents":[{"intent":"score"}]}'));
    let time = Date.UTC(2026, 11, 24, 23, 59);
    const log = vi.fn();
    const asker = createAsker({ llm, dailyCap: 2, now: () => time, log });
    expect((await asker.ask('how we looking?', match)).via).toBe('ai');
    expect((await asker.ask('how we looking?', match)).via).toBe('ai');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('2 model calls'));
    expect(asker.usage()).toEqual({ used: 2, cap: 2 });
    // Past the cap, keywords still answer.
    await expect(asker.ask("What's the score?", match)).resolves.toMatchObject({ via: 'keywords', refused: false });
    expect(complete).toHaveBeenCalledTimes(2);
    time += 60_000;
    expect(asker.usage()).toEqual({ used: 0, cap: 2 });
    expect((await asker.ask('how we looking?', match)).via).toBe('ai');
    expect(complete).toHaveBeenCalledTimes(3);
  });

  it('asks once per lookup, even if the plan repeats one', async () => {
    const { llm } = fakeLlm(() => Promise.resolve('{"intents":[{"intent":"score"},{"intent":"score"}]}'));
    const { answer } = await createAsker({ llm }).ask('score score', match);
    expect(answer.split(score)).toHaveLength(2);
  });

  it('refuses everything before the match has a ball', async () => {
    await expect(createAsker({ llm: null }).ask('score?', null)).resolves.toMatchObject({ refused: true, reason: 'unavailable' });
  });

  describe('with the real client and a model that never answers', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('gives up after 2.5 s and answers from keywords', async () => {
      const hang: typeof fetch = (_url, init) =>
        new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
      const llm = createLlmClient({ provider: 'deepseek', apiKey: 'k', model: 'm' }, hang);
      const pending = createAsker({ llm }).ask("What's the score?", match);
      await vi.advanceTimersByTimeAsync(2499);
      let settled = false;
      void pending.then(() => (settled = true));
      await Promise.resolve();
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toMatchObject({ via: 'keywords', refused: false });
    });
  });
});
