import { z } from 'zod';

export const MAX_CHAT_CHARS = 280;
/** Messages per fan in any 10 seconds. The sixth gets 429. */
export const CHAT_MESSAGES_PER_WINDOW = 5;
export const CHAT_WINDOW_MS = 10_000;

/** One line of text: control characters and runs of spaces or line breaks become a single space. */
export const ChatBody = z.object({
  text: z
    .string()
    // eslint-disable-next-line no-control-regex -- control characters are what this removes
    .transform((s) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1, 'Write a message.').max(MAX_CHAT_CHARS, `Keep it under ${MAX_CHAT_CHARS} characters.`)),
});
export type ChatBody = z.infer<typeof ChatBody>;

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  /** The fan's name when they sent it. */
  name: string;
  text: string;
  /** ISO time. */
  createdAt: string;
}

/** POST /chat, 201. */
export interface ChatPostReply {
  message: ChatMessage;
}

/** GET /chat: the newest messages, oldest first. */
export interface ChatListReply {
  messages: ChatMessage[];
}

/** On the WebSocket: a message just posted to this match's chat. */
export interface ChatEvent {
  type: 'chat';
  message: ChatMessage;
}

/** On the WebSocket: a posted message that a later check flagged. Remove it. */
export interface ChatRetractedEvent {
  type: 'chat_retracted';
  matchId: string;
  id: string;
}
