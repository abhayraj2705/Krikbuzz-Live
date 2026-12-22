import type { AuthReply } from '@krikbuzz/contracts';
import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useId, useState } from 'react';
import { sendJson } from '../../shared/api/http.ts';
import { useAuth } from './auth-context.ts';

type Mode = 'login' | 'signup';

const inputClass =
  'min-h-11 rounded-md border border-slate-600 bg-slate-800 px-3 text-slate-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-400';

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
    <label className="flex flex-col gap-1 text-sm text-slate-300">
      {label}
      {input}
    </label>
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        {mode === 'login' ? 'Log in' : 'Create an account'}
      </h2>
      {intro && <p className="text-sm text-slate-300">{intro}</p>}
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
        <p role="alert" className="text-sm text-red-300">
          {submit.error.message}
        </p>
      )}
      <button
        type="submit"
        disabled={submit.isPending}
        className="min-h-11 rounded-md bg-sky-500 px-4 font-semibold text-slate-950 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"
      >
        {mode === 'login' ? 'Log in' : 'Sign up'}
      </button>
      <button
        type="button"
        onClick={() => {
          setMode(mode === 'login' ? 'signup' : 'login');
          submit.reset();
        }}
        className="min-h-11 text-sm text-sky-300 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
      </button>
    </form>
  );
}
