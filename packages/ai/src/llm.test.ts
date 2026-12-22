import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLlmClient, llmConfigFromEnv, LlmError } from './llm.ts';

const ok = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), { status: 200 });

function fakeFetch(reply: (init: RequestInit) => Promise<Response> | Response = () => ok('Hello')) {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  const fetch = vi.fn((url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(init.body as string) as Record<string, unknown> });
    return Promise.resolve(reply(init));
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

const request = { system: 'You are terse.', user: 'Say hello.', maxTokens: 40, timeoutMs: 2000 };

describe('createLlmClient', () => {
  it('calls DeepSeek with thinking disabled, every time', async () => {
    const { fetch, calls } = fakeFetch();
    const llm = createLlmClient({ provider: 'deepseek', apiKey: 'sk-ds', model: 'deepseek-flash' }, fetch);
    await expect(llm.complete(request)).resolves.toBe('Hello');
    await llm.complete({ ...request, json: true });

    expect(calls[0]!.url).toBe('https://api.deepseek.com/chat/completions');
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe('Bearer sk-ds');
    for (const { body } of calls) {
      expect(body).toMatchObject({ model: 'deepseek-flash', thinking: { type: 'disabled' }, max_tokens: 40, stream: false });
      expect(body.messages).toEqual([
        { role: 'system', content: 'You are terse.' },
        { role: 'user', content: 'Say hello.' },
      ]);
    }
    expect(calls[0]!.body).not.toHaveProperty('response_format');
    expect(calls[1]!.body.response_format).toEqual({ type: 'json_object' });
  });

  it('calls OpenRouter with reasoning off, and only providers that honour JSON mode', async () => {
    const { fetch, calls } = fakeFetch();
    const llm = createLlmClient({ provider: 'openrouter', apiKey: 'sk-or', model: 'qwen/qwen3.7-flash' }, fetch);
    await llm.complete({ ...request, json: true });

    expect(calls[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe('Bearer sk-or');
    expect(calls[0]!.body).toMatchObject({
      model: 'qwen/qwen3.7-flash',
      reasoning: { effort: 'none' },
      response_format: { type: 'json_object' },
      provider: { require_parameters: true },
    });
    expect(calls[0]!.body).not.toHaveProperty('thinking');
  });

  it('treats a blank reply as a failure, as JSON mode can return only spaces', async () => {
    const { fetch } = fakeFetch(() => ok('   \n '));
    const llm = createLlmClient({ provider: 'deepseek', apiKey: 'k', model: 'm' }, fetch);
    await expect(llm.complete(request)).rejects.toMatchObject({ kind: 'empty' });
  });

  it('reports an HTTP error with its status', async () => {
    const { fetch } = fakeFetch(() => new Response('{"error":"busy"}', { status: 429 }));
    const llm = createLlmClient({ provider: 'deepseek', apiKey: 'k', model: 'm' }, fetch);
    const error = await llm.complete(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ kind: 'http', status: 429 });
  });

  it('reports a reply it cannot read', async () => {
    const { fetch } = fakeFetch(() => new Response('<html>', { status: 200 }));
    const llm = createLlmClient({ provider: 'deepseek', apiKey: 'k', model: 'm' }, fetch);
    await expect(llm.complete(request)).rejects.toMatchObject({ kind: 'bad_reply' });
  });

  describe('with a slow provider', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('gives up at the timeout and aborts the request', async () => {
      let signal: AbortSignal | undefined;
      const { fetch } = fakeFetch(
        (init) =>
          new Promise((_, reject) => {
            signal = init.signal ?? undefined;
            signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      );
      const llm = createLlmClient({ provider: 'openrouter', apiKey: 'k', model: 'm' }, fetch);
      const reply = llm.complete({ ...request, timeoutMs: 1500 }).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(1499);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await reply).toMatchObject({ kind: 'timeout' });
      expect(signal?.aborted).toBe(true);
    });
  });
});

describe('llmConfigFromEnv', () => {
  it('is null with no key, so the app runs on the line bank and the keyword router', () => {
    expect(llmConfigFromEnv({})).toBeNull();
  });

  it('prefers DeepSeek when its key is set', () => {
    expect(llmConfigFromEnv({ DEEPSEEK_API_KEY: 'a', OPENROUTER_API_KEY: 'b' })).toEqual({
      provider: 'deepseek',
      apiKey: 'a',
      model: 'deepseek-flash',
    });
  });

  it('uses OpenRouter, with a cheap default model, when only its key is set', () => {
    expect(llmConfigFromEnv({ OPENROUTER_API_KEY: 'b' })).toEqual({
      provider: 'openrouter',
      apiKey: 'b',
      model: 'deepseek/deepseek-v4.1-flash-1214',
    });
  });

  it('follows AI_PROVIDER and the model overrides', () => {
    expect(
      llmConfigFromEnv({ AI_PROVIDER: 'openrouter', DEEPSEEK_API_KEY: 'a', OPENROUTER_API_KEY: 'b', OPENROUTER_MODEL: 'qwen/qwen3.7-flash' }),
    ).toEqual({ provider: 'openrouter', apiKey: 'b', model: 'qwen/qwen3.7-flash' });
    expect(llmConfigFromEnv({ DEEPSEEK_API_KEY: 'a', DEEPSEEK_MODEL: 'deepseek-v4-pro' })?.model).toBe('deepseek-v4-pro');
  });

  it('AI_PROVIDER=none turns the AI off even with a key', () => {
    expect(llmConfigFromEnv({ AI_PROVIDER: 'none', DEEPSEEK_API_KEY: 'a' })).toBeNull();
  });

  it('refuses a provider whose key is missing, rather than silently running without AI', () => {
    expect(() => llmConfigFromEnv({ AI_PROVIDER: 'openrouter', DEEPSEEK_API_KEY: 'a' })).toThrow(/OPENROUTER_API_KEY/);
    expect(() => llmConfigFromEnv({ AI_PROVIDER: 'gemini' })).toThrow(/AI_PROVIDER/);
  });
});
