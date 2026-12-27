import { useState } from 'react';
import { ApiError } from '../../shared/api/http.ts';
import { useAuth } from '../auth/auth-context.ts';
import { AlertsError, browserPushEnv, type PushEnv, savedAlerts, turnOffAlerts, turnOnAlerts } from './alerts.ts';

interface Props {
  matchId: string;
  /** The match being played. Alerts saved for an earlier one have ended. */
  currentLoop: number | undefined;
  env?: PushEnv | null;
}

function messageFor(error: unknown): string {
  if (error instanceof AlertsError) return error.message;
  if (error instanceof ApiError && error.status === 0) return 'You seem to be offline. Try again when you are back.';
  if (error instanceof ApiError && error.status === 401) return 'Log in again to turn on wicket alerts.';
  if (error instanceof ApiError) return error.message;
  return 'Wicket alerts could not be turned on in this browser.';
}

/**
 * A toggle for wicket alerts: a notification for each wicket in this match, until it ends. Hidden where the
 * browser cannot receive pushes; on an iPhone that means until the app is added to the home screen.
 */
export function WicketAlerts({ matchId, currentLoop, env = browserPushEnv }: Props) {
  const { token } = useAuth();
  const [saved, setSaved] = useState(() => savedAlerts(matchId));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!env) return null;
  const on = !!saved && currentLoop !== undefined && saved.loop >= currentLoop;

  async function toggle() {
    if (!env) return;
    if (!token) {
      setNote('Log in to turn on wicket alerts.');
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      if (on) {
        await turnOffAlerts(matchId, token);
        setNote('Wicket alerts are off.');
      } else {
        await turnOnAlerts(env, matchId, token);
        setNote('Wicket alerts are on until this match ends.');
      }
    } catch (error) {
      setNote(messageFor(error));
    } finally {
      setSaved(savedAlerts(matchId));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        aria-pressed={on}
        disabled={busy}
        onClick={() => void toggle()}
        className={`flex min-h-11 items-center gap-1.5 rounded px-2 text-sm font-semibold ${on ? 'text-leather' : 'text-ink'} disabled:opacity-60`}
      >
        <span aria-hidden="true">{on ? '🔔' : '🔕'}</span>
        {on ? 'Wicket alerts on' : 'Wicket alerts'}
      </button>
      {note && (
        <p role="status" className="max-w-56 text-right text-xs text-muted">
          {note}
        </p>
      )}
    </div>
  );
}
