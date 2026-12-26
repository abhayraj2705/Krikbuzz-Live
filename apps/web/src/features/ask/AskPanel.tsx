import { type AskReply, MAX_QUESTION_CHARS } from '@krikbuzz/contracts';
import { type FormEvent, useId, useState } from 'react';
import { ApiError } from '../../shared/api/http.ts';
import { AuthForm } from '../auth/AuthForm.tsx';
import { useAuth } from '../auth/auth-context.ts';
import { useAsk } from './api.ts';

export const SUGGESTIONS = ["What's the score?", 'Who is the top scorer?', 'What happened in the last over?', 'Who is bowling?'];
/** The answers kept on screen, newest first. */
const KEEP = 8;

interface Exchange {
  id: number;
  question: string;
  reply?: AskReply;
  error?: string;
}

function errorText(error: Error): string {
  if (error instanceof ApiError && error.code === 'TOO_MANY_QUESTIONS') return error.message;
  if (error instanceof ApiError && error.status === 0) return 'You seem to be offline. Try again when you are back.';
  return 'That did not work. Please try again.';
}

function ExchangeItem({ exchange }: { exchange: Exchange }) {
  const { question, reply, error } = exchange;
  return (
    <li className="flex flex-col gap-1 py-3">
      <p className="text-sm text-muted">{question}</p>
      {reply && (
        <>
          <p className={`max-w-[65ch] ${reply.refused ? 'text-muted' : ''}`}>{reply.answer}</p>
          {!reply.refused && <p className="text-xs text-muted tabular-nums">{`As of over ${reply.asOfOver}`}</p>}
        </>
      )}
      {error && (
        <p role="alert" className="text-leather">
          {error}
        </p>
      )}
      {!reply && !error && <p className="text-muted">Looking that up…</p>}
    </li>
  );
}

/**
 * Ask about the match in plain words. Answers are worked out from the live match data, never written by the
 * AI, and say which over they are true for.
 */
export function AskPanel({ matchId, signInHere = true }: { matchId: string; signInHere?: boolean }) {
  const { user } = useAuth();
  const ask = useAsk(matchId);
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Exchange[]>([]);
  const inputId = useId();

  if (!user) {
    // Beside the Predict panel's form on a wide screen, a second form would only repeat it.
    return signInHere ? (
      <AuthForm intro="Log in to ask about the match: the score, the chase, any player, the last over." />
    ) : (
      <section aria-labelledby="ask-title">
        <h2 id="ask-title" className="text-lg font-semibold">
          Ask about the match
        </h2>
        <p className="text-sm text-muted">Log in to ask about the score, the chase, any player or the last over.</p>
      </section>
    );
  }

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || ask.isPending) return;
    const id = Date.now();
    const update = (change: Partial<Exchange>) =>
      setHistory((all) => all.map((e) => (e.id === id ? { ...e, ...change } : e)));
    setHistory((all) => [{ id, question: trimmed }, ...all].slice(0, KEEP));
    setQuestion('');
    ask.mutate(trimmed, {
      onSuccess: (reply) => update({ reply }),
      onError: (error) => update({ error: errorText(error) }),
    });
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    send(question);
  };

  return (
    <section aria-labelledby="ask-title" className="flex flex-col gap-4">
      <h2 id="ask-title" className="text-lg font-semibold">
        Ask about the match
      </h2>
      <form onSubmit={onSubmit} className="flex gap-2">
        <label htmlFor={inputId} className="sr-only">
          Your question
        </label>
        <input
          id={inputId}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={MAX_QUESTION_CHARS}
          placeholder="How many does Chennai need?"
          autoComplete="off"
          className="min-h-11 min-w-0 flex-1 rounded-sm border border-muted/50 bg-white px-3 text-ink placeholder:text-muted focus-visible:border-ink"
        />
        <button
          type="submit"
          disabled={ask.isPending || !question.trim()}
          className="min-h-11 rounded-sm bg-board px-4 font-semibold text-chalk hover:bg-board-deep disabled:opacity-50"
        >
          Ask
        </button>
      </form>
      <div className="flex flex-wrap gap-2" aria-label="Suggested questions" role="group">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => send(s)}
            disabled={ask.isPending}
            className="min-h-11 rounded-sm border border-rule bg-white px-3 text-sm text-ink hover:border-ink disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>
      <ul aria-label="Answers" aria-live="polite" className="flex flex-col divide-y divide-rule">
        {history.map((e) => (
          <ExchangeItem key={e.id} exchange={e} />
        ))}
      </ul>
    </section>
  );
}
