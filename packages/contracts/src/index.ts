import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const SignupBody = z.object({
  email,
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(50),
});

export const LoginBody = z.object({
  email,
  password: z.string().min(1).max(128),
});

export type Role = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface AuthReply {
  token: string;
  user: PublicUser;
}

export interface ErrorReply {
  error: { code: string; message: string };
}

// ---- Matches. The server's replies are checked against these types, and the web app reads them.

export interface Score {
  runs: number;
  wickets: number;
  /** Legal balls only. */
  legalBalls: number;
  /** Such as "14.4". */
  overs: string;
  runRate: number;
  target: number | null;
}

export interface OverKey {
  loop: number;
  innings: number;
  /** Counted from 1: over 1 is balls 0.1 to 0.6. */
  over: number;
}

export interface MatchListItem {
  id: string;
  name: string;
  status: 'live';
  teams: { id: string; name: string; shortName: string }[];
  lastSeq: number;
  loop: number;
  innings: number;
  battingTeamId: string;
  score: Score;
  nextOver: OverKey;
  complete: boolean;
  result: { winnerTeamId: string | null; text: string } | null;
}

export interface MatchesReply {
  matches: MatchListItem[];
}
