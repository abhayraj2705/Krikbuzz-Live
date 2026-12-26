/**
 * The word lists that run before, and without, the AI. Matching is by whole word after normalising, never by
 * substring, so "Gandhi", "chutney", "Scunthorpe" and "classic" pass.
 *
 * Normalising folds case and accents, reads look-alike characters as letters (`sh1t`, `@ss`, `b!tch`), joins
 * letters spaced out one at a time (`f u c k`), and squeezes repeated letters (`fuuuck`). Words in the lists
 * are squeezed the same way before they are compared, so "asshole" is stored and matched as "ashole".
 */

/** Abuse and slurs, in English, Hindi and Hinglish. A message with one is blocked even when the AI is down. */
const LISTED_WORDS = [
  // English
  'fuck', 'fucks', 'fucked', 'fucker', 'fuckers', 'fucking', 'fuckin', 'fck', 'fcking', 'fuk', 'fking', 'fkn', 'fuq',
  'motherfucker', 'shit', 'shits', 'shitty', 'shithead', 'bullshit', 'bitch', 'bitches', 'bastard', 'bastards',
  'cunt', 'cunts', 'asshole', 'assholes', 'arsehole', 'dickhead', 'prick', 'cocksucker', 'pussy', 'slut', 'whore',
  'wanker', 'twat', 'retard', 'retarded', 'faggot', 'fag', 'nigger', 'nigga', 'paki', 'kike', 'spic', 'tranny',
  'rape', 'rapist', 'kys',
  // Hindi and Hinglish
  'chutiya', 'chutia', 'chootiya', 'chutiye', 'madarchod', 'maderchod', 'madarchood', 'behenchod', 'bhenchod',
  'benchod', 'bhosdike', 'bhosdika', 'bhosdi', 'bhosda', 'bhosadi', 'gaand', 'gandu', 'gaandu', 'lund', 'lauda',
  'lavda', 'lawda', 'randi', 'harami', 'haramkhor', 'chod', 'chodu', 'jhaant', 'jhatu',
];

/** Stems whose every ending is abuse: "fuckface", "chutiyapa". Kept short, so they cannot catch real words. */
const LISTED_STEMS = ['fuck', 'motherfuck', 'chutiy', 'madarchod', 'behenchod', 'bhenchod', 'bhosd'];

/** Phrases that are abuse as a whole, though each word is fine alone. */
const LISTED_PHRASES = ['kill yourself', 'kill urself', 'hope you die', 'go die', 'teri maa ki', 'teri ma ki'];

/**
 * Words that are often abuse but not always: "useless shot" is fair, "useless idiot" is not. The AI decides.
 * When it cannot, a message with one is turned away with "please rephrase" rather than let through unread.
 */
const BORDERLINE_WORDS = [
  'idiot', 'idiots', 'idiotic', 'stupid', 'moron', 'morons', 'dumb', 'dumbo', 'loser', 'losers', 'useless',
  'worthless', 'pathetic', 'trash', 'garbage', 'rubbish', 'disgrace', 'clown', 'clowns', 'joker', 'scum', 'filth',
  'ugly', 'hate', 'hated', 'kill', 'killed', 'killing', 'die', 'dies', 'died', 'dead', 'death', 'murder', 'murdered',
  'bomb', 'cheat', 'cheats', 'cheater', 'fixer', 'fixers', 'fixing', 'bloody', 'damn', 'hell', 'crap',
  'suck', 'sucks', 'dick', 'cock',
  // Hindi and Hinglish
  'kutta', 'kutte', 'kutti', 'kamina', 'kamine', 'kamini', 'saala', 'sala', 'bewakoof', 'pagal',
  'gadha', 'gadhe', 'ullu', 'tatti', 'nalla', 'nalayak', 'bakwas', 'chup',
];

const BORDERLINE_PHRASES = ['shut up', 'get lost', 'go home'];

/**
 * Cricket says "kill" and "death" for good things. These phrases are taken out before the borderline check,
 * so "death overs" or "killed that ball" never needs the AI to pass. Matched after normalising and squeezing.
 */
const CRICKET_PHRASES = [
  'death over', 'death overs', 'death bowling', 'death bowler', 'at the death', 'dead ball', 'dead bat', 'dead rubber',
  'killed it', 'killed that', 'killed the ball', 'killed this', 'kill the game', 'kill off the game', 'killing it',
  'murdered it', 'murdered that', 'murdered the ball', 'bombed it', 'hell of a', 'bloody brilliant', 'bloody hell',
  'damn good', 'suck it up',
];

const LOOK_ALIKES: Record<string, string> = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', $: 's', '7': 't', '8': 'b' };

/**
 * Repeated letters become one: "fuuuck" and "fuck" match, and so do "asshole" and "ashole". So a list word must
 * not squeeze into a common one: "shoot" would catch "shot" and "ass" would catch "as", so neither is listed.
 */
const squeeze = (word: string) => word.replace(/(.)\1+/g, '$1');

const squeezeAll = (words: readonly string[]) => new Set(words.map(squeeze));
const LISTED = squeezeAll(LISTED_WORDS);
const BORDERLINE = squeezeAll(BORDERLINE_WORDS);
const STEMS = LISTED_STEMS.map(squeeze);
const phrases = (list: readonly string[]) => list.map((p) => ` ${p.split(' ').map(squeeze).join(' ')} `);
const LISTED_PHRASE_SET = phrases(LISTED_PHRASES);
const BORDERLINE_PHRASE_SET = phrases(BORDERLINE_PHRASES);
// Longest first, so "death overs" is taken out before "death over" could leave an "s" behind.
const CRICKET_PHRASE_SET = phrases(CRICKET_PHRASES).sort((a, b) => b.length - a.length);

/**
 * The message as words: lower case, look-alikes read as letters, spaced-out letters joined, repeats squeezed.
 * A word with `*` in it (`f**k`) keeps the stars, for the masked-word check.
 */
export function wordsOf(text: string): string[] {
  let folded = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  // A look-alike is a letter only when a letter follows it: "sh1t" and "@ss" are words, "4 runs" and "out!!"
  // keep their figures and marks. Repeated, so "a55hole" is read from the right.
  for (let pass = 0; pass < 3; pass++) {
    const next = folded.replace(/[01!|34@5$78](?=[a-z*])/g, (c) => LOOK_ALIKES[c]!);
    if (next === folded) break;
    folded = next;
  }
  const raw = folded.split(/[^a-z*]+/).filter(Boolean);
  // "f u c k" and "f.u.c.k" are one word spelled out: join three or more single letters in a row.
  const words: string[] = [];
  let run = '';
  const flush = () => {
    if (run.length >= 3) words.push(run);
    else words.push(...run);
    run = '';
  };
  for (const w of raw) {
    if (w.length === 1 && w !== '*') run += w;
    else {
      flush();
      words.push(w);
    }
  }
  flush();
  return words.map(squeeze);
}

/** `f**k` or `sh*t`: a word with stars that fits a listed word letter for letter. */
function maskedMatch(word: string): boolean {
  if (!word.includes('*') || !/[a-z]/.test(word)) return false;
  const pattern = new RegExp(`^${word.replace(/\*+/g, (stars) => `[a-z]{1,${stars.length + 2}}`)}$`);
  for (const listed of LISTED) if (listed.length >= 3 && pattern.test(listed)) return true;
  return false;
}

export interface Screening {
  /** On the abuse list: blocked whatever the AI says. */
  listed: boolean;
  /** Has a word that needs reading in context. Only matters when the AI cannot read it. */
  borderline: boolean;
}

/** The checks that need no AI. */
export function screen(text: string): Screening {
  const words = wordsOf(text);
  const joined = ` ${words.join(' ')} `;
  const listed =
    words.some((w) => LISTED.has(w) || STEMS.some((s) => w.startsWith(s)) || maskedMatch(w)) ||
    LISTED_PHRASE_SET.some((p) => joined.includes(p));
  if (listed) return { listed: true, borderline: false };
  let rest = joined;
  for (const p of CRICKET_PHRASE_SET) rest = rest.replaceAll(p, ' ');
  const borderline =
    rest.split(' ').some((w) => BORDERLINE.has(w)) ||
    BORDERLINE_PHRASE_SET.some((p) => rest.includes(p)) ||
    // Letters outside the Latin alphabet, such as Devanagari, are beyond the lists: only the AI can read them.
    /\p{L}/u.test(text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[a-z]/gi, ''));
  return { listed: false, borderline };
}
