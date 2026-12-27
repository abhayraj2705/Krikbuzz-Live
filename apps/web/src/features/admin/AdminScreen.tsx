import type { AdminChatMessage, AdminOverview, AiUsage } from '@krikbuzz/contracts';
import { type ReactNode, useState } from 'react';
import { ApiError } from '../../shared/api/http.ts';
import { Link } from '../../shared/routing/Link.tsx';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { AccountMenu } from '../auth/AccountMenu.tsx';
import { AuthForm } from '../auth/AuthForm.tsx';
import { useAuth } from '../auth/auth-context.ts';
import { useMatches } from '../matches/api.ts';
import { useAdminChat, useAdminOverview, useRetract, useSimulate } from './api.ts';

const FIRST_MATCH = 'demo';
/** A ball is due every 2.5 s; with none for this long, something is wrong. The plan alerts at the same mark. */
export const STALE_AFTER_MS = 10_000;

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function ageText(ms: number): string {
  if (ms < 1500) return 'just now';
  if (ms < 90_000) return `${Math.round(ms / 1000)} s ago`;
  return `${Math.round(ms / 60_000)} min ago`;
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-md border border-rule bg-white p-4">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-board text-2xl leading-tight font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Usage({ label, usage }: { label: string; usage: AiUsage }) {
  const share = usage.cap === 0 ? 1 : Math.min(1, usage.used / usage.cap);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="text-muted tabular-nums">{`${usage.used.toLocaleString()} of ${usage.cap.toLocaleString()}`}</span>
      </div>
      <div
        role="meter"
        aria-label={`${label} calls used today`}
        aria-valuemin={0}
        aria-valuemax={usage.cap}
        aria-valuenow={usage.used}
        className="h-2 overflow-hidden rounded-sm bg-rule"
      >
        <div className={`h-full ${share >= 1 ? 'bg-leather' : 'bg-board'}`} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}

function MatchSection({ matchId, overview }: { matchId: string; overview: AdminOverview }) {
  const simulate = useSimulate(matchId);
  const { match } = overview;
  if (!match) {
    return (
      <Section id="admin-match" title="Match">
        <p className="text-muted">This match has not started. Check that the worker is running.</p>
      </Section>
    );
  }
  const age = match.lastBallAt ? Date.parse(overview.serverTime) - Date.parse(match.lastBallAt) : null;
  const stale = age === null || age > STALE_AFTER_MS;
  return (
    <Section id="admin-match" title="Match">
      <p className={`text-sm font-semibold ${stale ? 'text-leather' : 'text-board'}`} role="status">
        {stale
          ? `No ball for ${age === null ? 'a while' : ageText(age).replace(' ago', '')}: check the worker.`
          : `Live: last ball ${ageText(age)}.`}
      </p>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Score" value={match.score ? `${match.score.runs}/${match.score.wickets}` : '–'} />
        <Stat label="Overs" value={match.score?.overs ?? '0.0'} />
        <Stat label="Innings · match" value={`${match.innings} · #${match.loop}`} />
        <Stat label="Last seq" value={match.lastSeq.toLocaleString()} />
      </dl>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => simulate.mutate()}
          disabled={simulate.isPending}
          className="min-h-11 rounded-sm bg-board px-4 font-semibold text-chalk hover:bg-board-deep disabled:opacity-50"
        >
          Simulate the match
        </button>
        <p className="text-sm text-muted" aria-live="polite">
          {simulate.isSuccess
            ? `The server says: ${simulate.data.status}.`
            : simulate.isError
              ? simulate.error.message
              : 'Every match always runs, so this only confirms it.'}
        </p>
      </div>
    </Section>
  );
}

function AiSection({ ai }: { ai: AdminOverview['ai'] }) {
  return (
    <Section id="admin-ai" title="AI">
      <p className="text-sm">
        {ai.provider ? (
          <>
            {'Using '}
            <span className="font-semibold">{ai.provider}</span>
            {` (${ai.model}).`}
          </>
        ) : (
          'No AI key on the server: bank commentary, keyword Ask and word-list moderation.'
        )}
      </p>
      <Usage label="Ask" usage={ai.ask} />
      <Usage label="Chat moderation" usage={ai.moderation} />
      <p className="text-sm text-muted tabular-nums">
        {`Live AI commentary on ${ai.liveLinesToday.toLocaleString()} of ${ai.ballsToday.toLocaleString()} balls today (UTC); the rest have bank lines.`}
      </p>
    </Section>
  );
}

function statusLabel(m: AdminChatMessage): { text: string; className: string } {
  if (m.status === 'retracted') return { text: 'Removed', className: 'text-leather' };
  if (m.awaitingRecheck) return { text: 'Awaiting AI recheck', className: 'text-boundary' };
  return { text: 'Visible', className: 'text-muted' };
}

function ChatRow({ message }: { message: AdminChatMessage }) {
  const retract = useRetract();
  const [confirming, setConfirming] = useState(false);
  const label = statusLabel(message);
  const removed = message.status === 'retracted';
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-semibold">{message.name}</span>
          <time dateTime={message.createdAt} className="text-xs text-muted tabular-nums">
            {timeOf(message.createdAt)}
          </time>
          <span className={`text-xs font-semibold ${label.className}`}>{label.text}</span>
        </p>
        <p className={`break-words ${removed ? 'text-muted line-through' : ''}`}>{message.text}</p>
        {retract.isError && (
          <p role="alert" className="text-sm text-leather">
            {retract.error.message}
          </p>
        )}
      </div>
      {!removed &&
        (confirming ? (
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => retract.mutate(message.id, { onSettled: () => setConfirming(false) })}
              disabled={retract.isPending}
              className="min-h-11 rounded-sm bg-leather px-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              Remove for everyone
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="min-h-11 rounded-sm border border-rule px-3 text-sm"
            >
              Keep
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Remove the message from ${message.name}: ${message.text}`}
            className="min-h-11 shrink-0 rounded-sm border border-leather px-3 text-sm font-semibold text-leather hover:bg-leather hover:text-white"
          >
            Remove
          </button>
        ))}
    </li>
  );
}

function ChatSection({ matchId, chat }: { matchId: string; chat: AdminOverview['chat'] }) {
  const messages = useAdminChat(matchId);
  return (
    <Section id="admin-chat" title="Chat moderation">
      <dl className="grid grid-cols-3 gap-4">
        <Stat label="Posted, 24 h" value={chat.posted.toLocaleString()} />
        <Stat label="Awaiting recheck" value={chat.awaitingRecheck.toLocaleString()} />
        <Stat label="Removed, 24 h" value={chat.removed.toLocaleString()} />
      </dl>
      {messages.isPending ? (
        <div role="status" aria-label="Loading messages" className="flex flex-col gap-2">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : messages.isError ? (
        <ErrorState message="The messages did not load." onRetry={() => void messages.refetch()} />
      ) : messages.data.messages.length === 0 ? (
        <p className="text-muted">No messages in the last 24 hours.</p>
      ) : (
        <ul aria-label="Recent messages, newest first" className="flex flex-col divide-y divide-rule">
          {messages.data.messages.map((m) => (
            <ChatRow key={m.id} message={m} />
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Which match the page is about. Hidden when there is only one. */
function MatchPicker({ matchId, onPick }: { matchId: string; onPick: (id: string) => void }) {
  const { data } = useMatches(30_000);
  if (!data || data.matches.length < 2) return null;
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      Match to manage
      <select
        value={matchId}
        onChange={(e) => onPick(e.target.value)}
        className="min-h-11 rounded-sm border border-muted/50 bg-white px-3 text-base sm:self-start"
      >
        {data.matches.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Dashboard() {
  const [matchId, setMatchId] = useState(FIRST_MATCH);
  return (
    <>
      <MatchPicker matchId={matchId} onPick={setMatchId} />
      <MatchDashboard key={matchId} matchId={matchId} />
    </>
  );
}

function MatchDashboard({ matchId }: { matchId: string }) {
  const overview = useAdminOverview(matchId);
  if (overview.isPending) {
    return (
      <div role="status" aria-label="Loading the admin page" className="flex flex-col gap-4">
        <Skeleton className="h-40" />
        <Skeleton className="h-32" />
      </div>
    );
  }
  if (overview.isError) {
    const forbidden = overview.error instanceof ApiError && overview.error.status === 403;
    return forbidden ? <NotAdmin /> : <ErrorState message="The admin page did not load." onRetry={() => void overview.refetch()} />;
  }
  const { data } = overview;
  return (
    <div className="flex flex-col gap-4">
      <MatchSection matchId={matchId} overview={data} />
      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <div className="flex flex-col gap-4">
          <AiSection ai={data.ai} />
          <Section id="admin-users" title="Accounts">
            <dl className="grid grid-cols-2 gap-4">
              <Stat label="Fans" value={data.users.fans.toLocaleString()} />
              <Stat label="Admins" value={data.users.admins.toLocaleString()} />
            </dl>
          </Section>
        </div>
        <ChatSection matchId={matchId} chat={data.chat} />
      </div>
    </div>
  );
}

function NotAdmin() {
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-rule bg-white p-4">
      <p>This page is for admins. Your account is a fan account.</p>
      <Link to="/" className="flex min-h-11 items-center font-semibold underline underline-offset-2">
        See the live matches
      </Link>
    </div>
  );
}

/** The admin page: is the match running, how much AI has been used, and the chat to moderate. */
export function AdminScreen() {
  const { user } = useAuth();
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-4 px-4 pb-8">
      <header className="flex min-h-14 items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <Link to="/" className="font-board text-2xl font-bold tracking-tight">
            Krikbuzz
          </Link>
          <h1 className="text-lg font-semibold text-muted">Admin</h1>
        </div>
        <AccountMenu page="admin" />
      </header>
      <main className="flex flex-col gap-4">
        {!user ? (
          <div className="flex flex-col gap-4">
            <AuthForm intro="Log in with the admin account to see this page." />
            <Link to="/" className="flex min-h-11 items-center underline underline-offset-2">
              Back to the matches
            </Link>
          </div>
        ) : user.role !== 'admin' ? (
          <NotAdmin />
        ) : (
          <Dashboard />
        )}
      </main>
    </div>
  );
}
