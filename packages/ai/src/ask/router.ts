import { type Intent, type IntentName, MAX_INTENTS } from './intents.ts';

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, first: 1, second: 2, third: 3, last: 0,
};

const NUMBER = Object.keys(NUMBER_WORDS).filter((w) => w !== 'last').join('|');

/** Keyword rules, most specific first. The first rules that match decide the intents. */
const RULES: [IntentName, RegExp][] = [
  ['chase', /\b(need|needs|required|require|chas(e|ing)|target|to win|asking rate)\b/],
  ['run_rate', /\b(run ?rate|rpo|rr|scoring rate|runs an over|runs per over)\b/],
  ['top_scorer', /\b(top|highest|leading|best) (run ?)?scorer|\bmost runs\b|\btop score\b|\bhighest score\b/],
  ['best_bowler', /\bbest bowl|\bmost wickets\b|\btop wicket|\bleading wicket|\bbest figures\b|\bbowling best\b/],
  ['fall_of_wickets', /\bfall of wickets?\b|\bfow\b|\bwickets fell\b|\bwhen did the wickets\b|\bhow did the wickets\b/],
  ['last_wicket', /\b(last|latest|recent|previous) (wicket|dismissal|out)\b|\bwho (got|was|is) out\b|\bwho fell\b|\bjust got out\b/],
  ['extras', /\bextras?\b|\bwides\b|\bno[- ]?balls\b|\bleg ?byes\b|\bbyes\b/],
  ['boundaries', /\bboundar(y|ies)\b|\bfours\b|\bsixes\b|\bmaximums\b|\b4s\b|\b6s\b/],
  ['at_crease', /\bat the crease\b|\bwho('s| is) (batting|bowling|in|on strike)\b|\bon strike\b|\bstriker\b|\bwho are (batting|in)\b|\bcurrent (batters|batsmen|bowler)\b/],
  ['over_summary', new RegExp(`\\b(this|last|that|previous|current) over\\b|\\bover (\\d+|${NUMBER})\\b|\\b(\\d+(st|nd|rd|th)?|${NUMBER}) over\\b`)],
  ['recent_balls', /\b(last|recent|previous) (few )?(\d+ |[a-z]+ )?balls?\b|\bball by ball\b|\bwhat (just )?happened\b|\blast deliver/],
  ['score', /\bscore\b|\btotal\b|\bwickets (down|lost|fallen)\b/],
];

/** Vague ways to ask for the score, used only when nothing more specific matched. */
const LOOSE_SCORE = /\bhow many runs\b|\bhow (are|is) .* doing\b|\bwhat'?s the situation\b|\bwhere are we\b/;

const PLAYER_STAT = /\b(bowl(ing|ed|er)?|wickets?|economy|figures|overs bowled|spell)\b/;

function inningsOf(q: string): 1 | 2 | undefined {
  if (/\b(first|1st) innings\b/.test(q)) return 1;
  if (/\b(second|2nd) innings\b/.test(q)) return 2;
  return undefined;
}

function overOf(q: string): number | undefined {
  for (const pattern of [/\bover (\d+|[a-z]+)\b/g, /\b(\d+|[a-z]+)(?:st|nd|rd|th)? over\b/g]) {
    for (const m of q.matchAll(pattern)) {
      const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUMBER_WORDS[m[1]!];
      if (n && n >= 1 && n <= 50) return n;
    }
  }
  return undefined;
}

function countOf(q: string): number | undefined {
  const m = q.match(/\b(?:last|recent|previous) (\d+|[a-z]+) balls?\b/);
  if (!m) return undefined;
  const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUMBER_WORDS[m[1]!];
  return n && n >= 1 && n <= 36 ? n : undefined;
}

/** Players named in the question, by full name or surname, in the order they appear. */
export function playersIn(question: string, roster: readonly string[]): string[] {
  const q = question.toLowerCase();
  const found: { name: string; at: number }[] = [];
  for (const name of roster) {
    const full = name.toLowerCase();
    const last = full.split(/\s+/).at(-1)!;
    const at = [full, last].map((n) => q.search(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`))).find((i) => i >= 0);
    if (at !== undefined) found.push({ name, at });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.name);
}

/**
 * The fallback when the model is slow, down or not configured: keywords and player names. It handles the
 * common phrasings; the model handles the rest. An empty result means unsupported.
 */
export function routeByKeywords(question: string, roster: readonly string[]): Intent[] {
  const q = question.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');
  const innings = inningsOf(q);
  const players = playersIn(q, roster);
  const intents: Intent[] = [];
  const add = (intent: Intent) => {
    if (intents.length < MAX_INTENTS) intents.push(intent);
  };

  for (const player of players) {
    if (/\bboundar|\bfours\b|\bsixes\b/.test(q)) add({ intent: 'boundaries', player });
    else add({ intent: PLAYER_STAT.test(q) ? 'bowler_stats' : 'batter_stats', player });
  }
  if (players.length > 0) return intents;

  // Each match is blanked out, so "highest score" is not also read as "score". Blanking keeps the length, so
  // positions still point into the question, and answers come in the order the fan asked.
  let rest = q;
  const at = new Map<Intent, number>();
  for (const [intent, pattern] of RULES) {
    const found = rest.search(pattern);
    if (found < 0) continue;
    rest = rest.replace(new RegExp(pattern.source, 'g'), (m) => ' '.repeat(m.length));
    if (intent === 'score' && intents.some((i) => i.intent === 'chase')) continue;
    if (intent === 'recent_balls' && intents.some((i) => i.intent === 'over_summary')) continue;
    const params: Intent = { intent };
    if (innings && ['score', 'run_rate', 'top_scorer', 'best_bowler', 'fall_of_wickets', 'boundaries', 'extras', 'over_summary'].includes(intent)) {
      params.innings = innings;
    }
    if (intent === 'over_summary') {
      const over = overOf(q);
      if (over) params.over = over;
    }
    if (intent === 'recent_balls') {
      const count = countOf(q);
      if (count) params.count = count;
    }
    at.set(params, found);
    add(params);
  }
  intents.sort((a, b) => at.get(a)! - at.get(b)!);
  if (intents.length === 0 && LOOSE_SCORE.test(q)) add(innings ? { intent: 'score', innings } : { intent: 'score' });
  return intents;
}
