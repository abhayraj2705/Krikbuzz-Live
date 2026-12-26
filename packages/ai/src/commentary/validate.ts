import type { BallFacts } from '@krikbuzz/cricket';

export type Validation = { ok: true; line: string } | { ok: false; reason: string };

export interface NameLists {
  /** Full names of the striker, non-striker and bowler of this ball. */
  involved: string[];
  /** Every player in both teams. */
  roster: string[];
}

const MAX_CHARS = 160;

const NUMBER_WORDS = new Set(
  (
    'zero one two three five seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen ' +
    'eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million ' +
    'fours sixes first second third fourth fifth sixth seventh eighth ninth tenth once twice thrice ' +
    'century half-century double treble hat-trick'
  ).split(' '),
);

/**
 * Capitalised words that are not names. Anything else capitalised must be a name in the ball, even at the
 * start of a sentence, so "Sharma drives" is caught. The prompt asks lines to open with a name.
 */
const NOT_NAMES = new Set(
  (
    'a an the and but what that this there it its he his him they them oh no yes well so what\'s just ' +
    'another not now then too very how and finally excellent brilliant beautiful lovely glorious superb ' +
    'great good nice huge massive big easy quick sharp tight full short back straight fine tidy smart ' +
    'pushed driven flicked cut pulled swept tucked nudged worked played left defended blocked dabbed ' +
    'steered punched lofted smashed hammered crunched slapped clipped glanced edged beaten missed ' +
    'out bowled caught lbw stumped run wicket six four wide no-ball gone appeal dot clean plumb timber ' +
    'bye byes edge mix-up nobody hard expensive costly untidy cracking direct quick good great taken ' +
    'umpire bowler batter keeper on off leg in at to of for with from up down over through past into'
  ).split(' '),
);

const WICKET = /\b(wicket|out|dismissed|bowled him|clean bowled|castled|timber|caught|lbw|leg before|stumped|run out|gone)\b/i;
const BOUNDARY = /\bboundary\b|\bboundaries\b|\bfence\b|\brope\b/i;
const MAXIMUM = /\bmaximum\b|\bclears?\b.*\b(rope|fence|ropes)\b|\binto the stands\b/i;

/** Fielding positions whose names hold a number word. */
const POSITIONS = /\bthird man\b/gi;

const words = (line: string) => line.toLowerCase().replace(POSITIONS, 'position').match(/[a-z]+(?:-[a-z]+)*/g) ?? [];

/** Name parts players may be called by: "V. Menon" gives "menon" and "v". */
const nameParts = (names: string[]) =>
  new Set(names.flatMap((n) => n.toLowerCase().split(/[\s.]+/).filter(Boolean)));

/**
 * Checks a live commentary line against the ball it describes. The model is given only the ball's data,
 * and anything it adds beyond that is rejected: numbers, names not in the ball, or events that did not
 * happen. A rejected line is simply not used, and the bank line stays.
 */
export function validateLine(raw: string, ball: BallFacts, names: NameLists): Validation {
  const line = raw.trim().replace(/^["'“‘]+|["'”’]+$/g, '').trim();
  if (!line) return { ok: false, reason: 'empty' };
  if (line.length > MAX_CHARS) return { ok: false, reason: 'too long' };
  if (/[\r\n]/.test(line)) return { ok: false, reason: 'more than one line' };
  if (/\d/.test(line)) return { ok: false, reason: 'a digit' };

  const ws = words(line);
  for (const w of ws) {
    if (NUMBER_WORDS.has(w)) return { ok: false, reason: `the number word "${w}"` };
    if (w === 'four' && !(ball.batRuns === 4 && !ball.extraType)) return { ok: false, reason: '"four" without a four' };
    if (w === 'six' && ball.batRuns !== 6) return { ok: false, reason: '"six" without a six' };
  }

  const isFour = ball.batRuns === 4;
  const isSix = ball.batRuns === 6;
  if (BOUNDARY.test(line) && !isFour && !isSix) return { ok: false, reason: 'a boundary that did not happen' };
  if (MAXIMUM.test(line) && !isSix) return { ok: false, reason: 'a maximum that did not happen' };
  if (WICKET.test(line) !== !!ball.wicket) {
    return { ok: false, reason: ball.wicket ? 'the wicket is not mentioned' : 'a wicket that did not happen' };
  }
  // runs counts extras too, so a plain wide has runs 1 but nobody ran. A single is one off the bat, or one bye.
  const ranOne = ball.batRuns === 1 || ((ball.extraType === 'bye' || ball.extraType === 'legbye') && ball.extras === 1);
  if (/\bsingle\b/i.test(line) && !ranOne) return { ok: false, reason: 'a single that did not happen' };
  if (/\b(a|another|called|signals?|signalled)\s+wide\b|\bwide ball\b/i.test(line) && ball.extraType !== 'wide') {
    return { ok: false, reason: 'a wide that did not happen' };
  }
  if (/\bno[- ]ball\b|\boverstep/i.test(line) && ball.extraType !== 'noball') {
    return { ok: false, reason: 'a no-ball that did not happen' };
  }

  // Names: no other player, and no capitalised word that is not a known name part or a common word.
  const allowed = nameParts(names.involved);
  const others = [...nameParts(names.roster)].filter((p) => p.length > 1 && !allowed.has(p));
  for (const w of ws) if (others.includes(w)) return { ok: false, reason: `the player "${w}" is not in this ball` };
  // Capitals inside a word count too, so "McCullum" is checked like any other name.
  for (const token of line.match(/\b[A-Z][A-Za-z'-]*/g) ?? []) {
    const lower = token.toLowerCase().replace(/'s$/, '');
    if (allowed.has(lower) || NOT_NAMES.has(lower)) continue;
    return { ok: false, reason: `the unknown name "${token}"` };
  }
  return { ok: true, line };
}
