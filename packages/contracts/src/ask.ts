import { z } from 'zod';

export const MAX_QUESTION_CHARS = 300;

export const AskBody = z.object({
  question: z.string().trim().min(1, 'Ask a question.').max(MAX_QUESTION_CHARS, `Keep it under ${MAX_QUESTION_CHARS} characters.`),
});
export type AskBody = z.infer<typeof AskBody>;

/** A refusal is still a 200: the question was fine, the match data just cannot answer it. */
export interface AskReply {
  answer: string;
  refused: boolean;
  reason?: 'unsupported' | 'unknown_player' | 'unavailable';
  /** The answer is true as of this ball. */
  asOfSeq: number;
  /** The batting side's overs at that ball, like "6.4". */
  asOfOver: string;
  /** Who read the question: the AI model, or the keyword fallback. Every figure comes from the match either way. */
  via: 'ai' | 'keywords';
}
