import { type ChatMessage, MAX_CHAT_CHARS } from '@krikbuzz/contracts';
import { type FormEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../shared/api/http.ts';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { AuthForm } from '../auth/AuthForm.tsx';
import { useAuth } from '../auth/auth-context.ts';
import { useChat, useCheer, useSendChat } from './api.ts';
import { CheerButtons, CheerStream, type FloatingCheer } from './Cheers.tsx';
import { type MatchNote, quickLines } from './notes.ts';

/** Within this many pixels of the bottom counts as "at the bottom". */
const BOTTOM_SLACK_PX = 48;
/** The character count shows once this few are left. */
const COUNT_FROM = 40;

function errorText(error: Error): string {
  if (error instanceof ApiError && error.status === 0) return 'You seem to be offline. Try again when you are back.';
  // Blocked, rate limited or bad input: the server's message says what to do.
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return error.message;
  return 'That did not send. Please try again.';
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** A message, or a line about the match, in time order. */
type Entry = { at: string; message: ChatMessage; note?: never } | { at: string; note: MatchNote; message?: never };

function entriesOf(messages: ChatMessage[], notes: MatchNote[]): Entry[] {
  const entries: Entry[] = [
    ...messages.map((message) => ({ at: message.createdAt, message })),
    ...notes.map((note) => ({ at: note.at, note })),
  ];
  // Both are ISO times from the server's clock, so they compare as text.
  return entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** Tints from the board's own colours. A fan keeps theirs, since it is worked out from their id. */
const TINTS = ['bg-board text-chalk', 'bg-leather text-white', 'bg-boundary text-ink', 'bg-muted text-white', 'bg-ink text-chalk'];
const tintOf = (userId: string) => TINTS[[...userId].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TINTS.length]!;

interface MessageRowProps {
  message: ChatMessage;
  mine: boolean;
  /** The message above is from the same fan, so the name is not said again. */
  follows: boolean;
  rank: number | undefined;
}

function MessageRow({ message, mine, follows, rank }: MessageRowProps) {
  return (
    <li className={`flex gap-2.5 ${follows ? 'pt-0.5' : 'pt-2.5'}`}>
      <span
        aria-hidden="true"
        className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${follows ? 'invisible h-0' : tintOf(message.userId)}`}
      >
        {[...message.name][0]?.toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        {!follows && (
          <p className="flex items-baseline gap-2 text-sm">
            <span className="max-w-48 truncate font-semibold">{message.name}</span>
            {mine && <span className="text-xs text-muted">(you)</span>}
            {rank && <span className="shrink-0 rounded-sm bg-boundary px-1 text-xs font-semibold text-ink">{`#${rank}`}<span className="sr-only"> on the leaderboard</span></span>}
            <time dateTime={message.createdAt} className="text-xs text-muted tabular-nums">
              {timeOf(message.createdAt)}
            </time>
          </p>
        )}
        {/* Plain text: React escapes it, so a message can never become markup. */}
        <p className="max-w-[65ch] break-words">{message.text}</p>
      </div>
    </li>
  );
}

const NOTE_EDGE: Record<MatchNote['kind'], string> = {
  wicket: 'border-leather',
  six: 'border-boundary',
  innings: 'border-board',
  winner: 'border-boundary bg-white',
};

function NoteRow({ note }: { note: MatchNote }) {
  return (
    <li className={`mt-2.5 border-l-4 py-1 pl-3 text-sm font-semibold ${NOTE_EDGE[note.kind]}`}>
      {note.kind === 'winner' && <span aria-hidden="true">🏆 </span>}
      {note.text}
    </li>
  );
}

interface MessagesProps {
  entries: Entry[];
  myId: string | undefined;
  active: boolean;
  ranks: ReadonlyMap<string, number>;
}

function Messages({ entries, myId, active, ranks }: MessagesProps) {
  const boxRef = useRef<HTMLOListElement>(null);
  const [pinned, setPinned] = useState(true);
  const last = entries.at(-1);
  const lastId = last?.message?.id ?? last?.note?.id;
  const lastIsMine = !!last?.message && last.message.userId === myId;

  // Follows new messages while the fan is at the bottom, and always after they post one themselves.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box && active && (pinned || lastIsMine)) box.scrollTop = box.scrollHeight;
  }, [lastId, lastIsMine, pinned, active]);

  const onScroll = () => {
    const box = boxRef.current;
    if (box) setPinned(box.scrollHeight - box.scrollTop - box.clientHeight <= BOTTOM_SLACK_PX);
  };

  if (entries.length === 0) {
    return <p className="flex-1 py-4 text-muted">No messages yet. Say hello to the other fans.</p>;
  }
  return (
    <ol
      ref={boxRef}
      aria-label="Chat messages"
      // Scrollable, so keyboard users must be able to reach it. Not a live region: a busy chat read aloud
      // message by message would drown out everything else.
      tabIndex={0}
      onScroll={onScroll}
      // Relative, so the sr-only labels inside are clipped by this box and cannot stretch the page.
      className="relative min-h-0 flex-1 overflow-y-auto focus-visible:-outline-offset-2 lg:max-h-80"
    >
      {entries.map(({ message, note }, i) =>
        note ? (
          <NoteRow key={note.id} note={note} />
        ) : (
          <MessageRow
            key={message.id}
            message={message}
            mine={message.userId === myId}
            follows={entries[i - 1]?.message?.userId === message.userId}
            rank={ranks.get(message.userId)}
          />
        ),
      )}
    </ol>
  );
}

const NO_NOTES: MatchNote[] = [];
const NO_CHEERS: FloatingCheer[] = [];
const NO_RANKS: ReadonlyMap<string, number> = new Map();

interface ChatPanelProps {
  matchId: string;
  /** Offer the login form here when logged out. False when another panel on screen already shows one. */
  signInHere?: boolean;
  /** False while its tab is hidden. A hidden box cannot scroll, so it catches up when shown again. */
  active?: boolean;
  /** What happened in the match, shown among the messages. */
  notes?: MatchNote[];
  /** Leaders' places on the leaderboard by user id, shown beside their names. */
  ranks?: ReadonlyMap<string, number>;
  cheers?: FloatingCheer[];
  onCheerDone?: (id: number) => void;
  /** Short name of the side batting, for the ready-made lines. */
  battingTeam?: string;
}

/**
 * The match's fan chat: everyone can read it, signed-in fans can post and cheer. Messages are checked before
 * posting. Wickets, sixes and the leaderboard's winner appear among them.
 */
export function ChatPanel({
  matchId,
  signInHere = true,
  active = true,
  notes = NO_NOTES,
  ranks = NO_RANKS,
  cheers = NO_CHEERS,
  onCheerDone = () => {},
  battingTeam,
}: ChatPanelProps) {
  const { user } = useAuth();
  const chat = useChat(matchId);
  const send = useSendChat(matchId);
  const cheer = useCheer(matchId);
  const [text, setText] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const inputId = useId();
  const errorId = useId();
  const messages = chat.data?.messages;
  const entries = useMemo(() => entriesOf(messages ?? [], notes), [messages, notes]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || send.isPending) return;
    // The text stays in the box until it is posted, so a blocked message can be rephrased.
    send.mutate(trimmed, { onSuccess: () => setText('') });
  };

  const left = MAX_CHAT_CHARS - text.length;
  const lines = quickLines(notes.findLast((n) => n.kind !== 'winner'), battingTeam);

  if (!user && signInHere && signingIn) {
    return (
      <div className="flex flex-col gap-2">
        <AuthForm intro="Log in to chat with the other fans." />
        <button type="button" onClick={() => setSigningIn(false)} className="min-h-11 self-start text-sm underline underline-offset-2">
          Back to the chat
        </button>
      </div>
    );
  }

  return (
    <section aria-labelledby="chat-title" className="relative flex min-h-0 flex-1 flex-col gap-2 lg:gap-3">
      {/* On a phone the tab above already says Chat, and the messages need the room. */}
      <h2 id="chat-title" className="sr-only text-lg font-semibold lg:not-sr-only">
        Fan chat
      </h2>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {chat.isPending ? (
          <div role="status" aria-label="Loading the chat" className="flex flex-col gap-3 py-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-1">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-5 w-3/4" />
              </div>
            ))}
          </div>
        ) : chat.isError ? (
          <ErrorState message="The chat did not load." onRetry={() => void chat.refetch()} />
        ) : (
          <Messages entries={entries} myId={user?.id} active={active} ranks={ranks} />
        )}
        <CheerStream cheers={cheers} onDone={onCheerDone} />
      </div>

      {user ? (
        <form onSubmit={onSubmit} className="flex shrink-0 flex-col gap-1">
          <div role="group" aria-label="Quick replies" className="-mx-1 flex gap-1 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]">
            <CheerButtons onCheer={(c) => cheer.mutate(c)} />
            {lines.map((line) => (
              <button
                key={line}
                type="button"
                onClick={() => send.mutate(line)}
                disabled={send.isPending}
                className="min-h-11 shrink-0 rounded-sm border border-rule bg-white px-3 text-sm whitespace-nowrap hover:border-ink disabled:opacity-50"
              >
                {line}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <label htmlFor={inputId} className="sr-only">
              Your message
            </label>
            <input
              id={inputId}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (send.isError) send.reset();
              }}
              maxLength={MAX_CHAT_CHARS}
              placeholder="Say something to the other fans"
              autoComplete="off"
              aria-describedby={send.isError ? errorId : undefined}
              aria-invalid={send.isError || undefined}
              className="min-h-11 min-w-0 flex-1 rounded-sm border border-muted/50 bg-white px-3 text-ink placeholder:text-muted focus-visible:border-ink"
            />
            <button
              type="submit"
              disabled={send.isPending || !text.trim()}
              className="min-h-11 rounded-sm bg-board px-4 font-semibold text-chalk hover:bg-board-deep disabled:opacity-50"
            >
              {send.isPending ? 'Sending…' : 'Send'}
            </button>
          </div>
          {left <= COUNT_FROM && <p className="text-xs text-muted tabular-nums">{`${left} characters left`}</p>}
          {send.isError ? (
            <p id={errorId} role="alert" className="text-sm text-leather">
              {errorText(send.error)}
            </p>
          ) : (
            cheer.isError && (
              <p role="alert" className="text-sm text-leather">
                {cheer.error instanceof ApiError && cheer.error.status === 429 ? cheer.error.message : 'That cheer did not go. Please try again.'}
              </p>
            )
          )}
        </form>
      ) : signInHere ? (
        <button
          type="button"
          onClick={() => setSigningIn(true)}
          className="min-h-11 shrink-0 rounded-sm bg-board px-4 font-semibold text-chalk hover:bg-board-deep"
        >
          Log in to chat and cheer
        </button>
      ) : (
        <p className="text-sm text-muted">Log in to chat with the other fans.</p>
      )}
    </section>
  );
}
