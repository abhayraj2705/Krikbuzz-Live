import type { AuthReply } from '@krikbuzz/contracts';
import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useId, useState } from 'react';
import { sendJson } from '../../shared/api/http.ts';
import { useAuth } from './auth-context.ts';

type Mode = 'login' | 'signup';

const inputClass =
  'min-h-11 rounded-sm border border-muted/50 bg-white px-3 text-ink focus-visible:border-ink';

/** Log in or create an account, in one small form. */
export function AuthForm({ intro }: { intro?: string }) {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const id = useId();

  const submit = useMutation({
    mutationFn: () =>
      mode === 'login'
        ? sendJson<AuthReply>('POST', '/api/auth/login', { email, password })
        : sendJson<AuthReply>('POST', '/api/auth/signup', { name, email, password }),
    onSuccess: signIn,
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit.mutate();
  };

  const field = (label: string, input: React.ReactNode) => (
    <label className="flex flex-col gap-1 text-sm font-medium text-ink">
      {label}
      {input}
    </label>
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        {mode === 'login' ? 'Log in' : 'Create an account'}
      </h2>
      {intro && <p className="max-w-[60ch] text-sm text-muted">{intro}</p>}
      {mode === 'signup' &&
        field(
          'Name',
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required maxLength={50} autoComplete="nickname" />,
        )}
      {field(
        'Email',
        <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />,
      )}
      {field(
        'Password',
        <input
          className={inputClass}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={mode === 'signup' ? 6 : 1}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        />,
      )}
      {submit.isError && (
        <p role="alert" className="text-sm text-leather">
          {submit.error.message}
        </p>
      )}
      <button
        type="submit"
        disabled={submit.isPending}
        className="min-h-11 rounded-sm bg-board px-4 font-semibold text-chalk hover:bg-board-deep disabled:opacity-60"
      >
        {mode === 'login' ? 'Log in' : 'Sign up'}
      </button>
      <button
        type="button"
        onClick={() => {
          setMode(mode === 'login' ? 'signup' : 'login');
          submit.reset();
        }}
        className="min-h-11 self-start text-sm text-ink underline underline-offset-2"
      >
        {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
      </button>
    </form>
  );
}
