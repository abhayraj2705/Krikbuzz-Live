import { type ChatMessage, MAX_CHAT_CHARS } from '@krikbuzz/contracts';
import { type FormEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../../shared/api/http.ts';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { AuthForm } from '../auth/AuthForm.tsx';
import { useAuth } from '../auth/auth-context.ts';
import { useChat, useSendChat } from './api.ts';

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

function MessageRow({ message, mine }: { message: ChatMessage; mine: boolean }) {
  return (
    <li className="flex flex-col gap-0.5 py-2">
      <p className="flex items-baseline gap-2 text-sm">
        <span className="max-w-48 truncate font-semibold">{message.name}</span>
        {mine && <span className="text-xs text-muted">(you)</span>}
        <time dateTime={message.createdAt} className="text-xs text-muted tabular-nums">
          {timeOf(message.createdAt)}
        </time>
      </p>
      {/* Plain text: React escapes it, so a message can never become markup. */}
      <p className="max-w-[65ch] break-words">{message.text}</p>
    </li>
  );
}

function Messages({ messages, myId, active }: { messages: ChatMessage[]; myId: string | undefined; active: boolean }) {
  const boxRef = useRef<HTMLOListElement>(null);
  const [pinned, setPinned] = useState(true);
  const lastId = messages.at(-1)?.id;
  const lastIsMine = messages.at(-1)?.userId === myId;

  // Follows new messages while the fan is at the bottom, and always after they post one themselves.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box && active && (pinned || lastIsMine)) box.scrollTop = box.scrollHeight;
  }, [lastId, lastIsMine, pinned, active]);

  const onScroll = () => {
    const box = boxRef.current;
    if (box) setPinned(box.scrollHeight - box.scrollTop - box.clientHeight <= BOTTOM_SLACK_PX);
  };

  if (messages.length === 0) {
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
      className="min-h-0 flex-1 divide-y divide-rule overflow-y-auto focus-visible:-outline-offset-2 lg:max-h-80"
    >
      {messages.map((m) => (
        <MessageRow key={m.id} message={m} mine={m.userId === myId} />
      ))}
    </ol>
  );
}

interface ChatPanelProps {
  matchId: string;
  /** Show the login form here when logged out. False when another panel on screen already shows one. */
  signInHere?: boolean;
  /** False while its tab is hidden. A hidden box cannot scroll, so it catches up when shown again. */
  active?: boolean;
}

/** The match's fan chat: everyone can read it, signed-in fans can post. Messages are checked before posting. */
export function ChatPanel({ matchId, signInHere = true, active = true }: ChatPanelProps) {
  const { user } = useAuth();
  const chat = useChat(matchId);
  const send = useSendChat(matchId);
  const [text, setText] = useState('');
  const inputId = useId();
  const errorId = useId();

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || send.isPending) return;
    // The text stays in the box until it is posted, so a blocked message can be rephrased.
    send.mutate(trimmed, { onSuccess: () => setText('') });
  };

  const left = MAX_CHAT_CHARS - text.length;

  return (
    <section aria-labelledby="chat-title" className="flex min-h-0 flex-1 flex-col gap-3">
      <h2 id="chat-title" className="text-lg font-semibold">
        Fan chat
      </h2>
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
        <Messages messages={chat.data.messages} myId={user?.id} active={active} />
      )}

      {user ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-1">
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
          {send.isError && (
            <p id={errorId} role="alert" className="text-sm text-leather">
              {errorText(send.error)}
            </p>
          )}
        </form>
      ) : signInHere ? (
        <AuthForm intro="Log in to chat with the other fans." />
      ) : (
        <p className="text-sm text-muted">Log in to chat with the other fans.</p>
      )}
    </section>
  );
}
