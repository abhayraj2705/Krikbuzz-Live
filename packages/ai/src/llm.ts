/**
 * One small client for any OpenAI-compatible chat API. Two providers are supported:
 * DeepSeek directly, and OpenRouter, which can route to many cheap models.
 * Everything that calls it has a fallback, so a slow or failed call never breaks a feature.
 */

export type Provider = 'deepseek' | 'openrouter';

export interface LlmConfig {
  provider: Provider;
  apiKey: string;
  model: string;
}

export interface ChatRequest {
  system: string;
  user: string;
  /** Ask for a JSON object. The prompt must then contain the word "json" and an example. */
  json?: boolean;
  maxTokens: number;
  timeoutMs: number;
  temperature?: number;
}

export interface LlmClient {
  readonly provider: Provider;
  readonly model: string;
  /** The reply text, trimmed. Throws an LlmError on any failure, including a blank reply. */
  complete(request: ChatRequest): Promise<string>;
}

export type LlmErrorKind = 'timeout' | 'network' | 'http' | 'bad_reply' | 'empty';

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly status: number | undefined;

  constructor(kind: LlmErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'LlmError';
    this.kind = kind;
    this.status = status;
  }
}

const BASE_URL: Record<Provider, string> = {
  deepseek: 'https://api.deepseek.com',
  openrouter: 'https://openrouter.ai/api/v1',
};

/** DeepSeek's own fast model. Thinking is on by default and must be turned off on every call. */
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash';
/**
 * The same DeepSeek Flash model through OpenRouter, pinned to one version so its behaviour cannot change
 * under us. In December 2026 it cost $0.034 per million input tokens and $0.46 per million output tokens,
 * less than calling DeepSeek directly. qwen/qwen3.7-flash is about half that again, if cost matters more.
 */
export const DEFAULT_OPENROUTER_MODEL = 'deepseek/deepseek-v4.1-flash-1214';

/** Turns off reasoning, which adds delay and bills extra output for one-line answers. */
function providerFields(provider: Provider, json: boolean): Record<string, unknown> {
  if (provider === 'deepseek') return { thinking: { type: 'disabled' } };
  // require_parameters keeps OpenRouter off providers that would ignore JSON mode.
  return { reasoning: { effort: 'none' }, ...(json ? { provider: { require_parameters: true } } : {}) };
}

export function createLlmClient(config: LlmConfig, fetchFn: typeof fetch = fetch): LlmClient {
  const url = `${BASE_URL[config.provider]}/chat/completions`;

  return {
    provider: config.provider,
    model: config.model,

    async complete({ system, user, json = false, maxTokens, timeoutMs, temperature = 0.7 }) {
      // A plain timer rather than AbortSignal.timeout, so tests can control the clock.
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), timeoutMs);
      let res: Response;
      try {
        res = await fetchFn(url, {
          method: 'POST',
          signal: abort.signal,
          headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: config.model,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
            ],
            max_tokens: maxTokens,
            temperature,
            stream: false,
            ...(json ? { response_format: { type: 'json_object' } } : {}),
            ...providerFields(config.provider, json),
          }),
        });
        if (!res.ok) throw new LlmError('http', `${config.provider} replied ${res.status}`, res.status);
        let content: unknown;
        try {
          const body = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
          content = body.choices?.[0]?.message?.content;
        } catch {
          throw new LlmError('bad_reply', `${config.provider} sent a reply that is not JSON`);
        }
        if (typeof content !== 'string') throw new LlmError('bad_reply', `${config.provider} sent no message`);
        const text = content.trim();
        if (!text) throw new LlmError('empty', `${config.provider} sent a blank reply`);
        return text;
      } catch (error) {
        if (error instanceof LlmError) throw error;
        if (abort.signal.aborted) throw new LlmError('timeout', `${config.provider} took over ${timeoutMs} ms`);
        throw new LlmError('network', `${config.provider} could not be reached`);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

type Env = Record<string, string | undefined>;

/**
 * Which provider to use. AI_PROVIDER picks one; without it, DeepSeek if its key is set, then OpenRouter.
 * Null means no AI: commentary comes from the line bank and Ask uses the keyword router.
 */
export function llmConfigFromEnv(env: Env): LlmConfig | null {
  const chosen = env.AI_PROVIDER?.trim() || (env.DEEPSEEK_API_KEY ? 'deepseek' : env.OPENROUTER_API_KEY ? 'openrouter' : 'none');
  switch (chosen) {
    case 'none':
      return null;
    case 'deepseek': {
      if (!env.DEEPSEEK_API_KEY) throw new Error('AI_PROVIDER is deepseek but DEEPSEEK_API_KEY is not set');
      return { provider: 'deepseek', apiKey: env.DEEPSEEK_API_KEY, model: env.DEEPSEEK_MODEL || DEFAULT_DEEPSEEK_MODEL };
    }
    case 'openrouter': {
      if (!env.OPENROUTER_API_KEY) throw new Error('AI_PROVIDER is openrouter but OPENROUTER_API_KEY is not set');
      return { provider: 'openrouter', apiKey: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL };
    }
    default:
      throw new Error(`AI_PROVIDER must be deepseek, openrouter or none, not "${chosen}"`);
  }
}
