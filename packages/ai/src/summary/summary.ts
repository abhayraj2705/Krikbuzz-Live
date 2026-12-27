import type { Highlight, InningsHighlights } from '@krikbuzz/cricket';
import type { LlmClient } from '../llm.ts';

export const SUMMARY_TIMEOUT_MS = 8000;
const MAX_CHARS = 160;
const MAX_TOKENS = 300;

const ordinal = (n: number) => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "4.0" reads "4 overs", "3.2" reads "3.2 overs", "1.0" reads "1 over". */
const oversWords = (overs: string) => {
  const whole = overs.endsWith('.0') ? overs.slice(0, -2) : overs;
  return `${whole} ${whole === '1' ? 'over' : 'overs'}`;
};

function templateLine(h: Highlight): string {
  switch (h.kind) {
    case 'batter': {
      const sixes = `${h.sixes} ${h.sixes === 1 ? 'six' : 'sixes'}`;
      const hits = h.sixes > 0 ? `, with ${sixes}` : h.fours > 0 ? `, with ${plural(h.fours, 'four')}` : '';
      return `${h.name} top-scored with ${h.runs} off ${plural(h.balls, 'ball')}${hits}.`;
    }
    case 'bowler':
      return h.wickets > 0
        ? `${h.name} took ${h.wickets} for ${h.runs} in ${oversWords(h.overs)}.`
        : `${h.name} was the tightest, ${plural(h.runs, 'run')} from ${oversWords(h.overs)}.`;
    case 'over':
      return `The ${ordinal(h.over)} over, from ${h.bowlerName}, went for ${h.runs}.`;
  }
}

/** The three highlights in plain words, with their exact figures. Used as they are when the AI cannot help. */
export const templateLines = (summary: InningsHighlights): string[] => summary.highlights.map(templateLine);

const namesIn = (h: Highlight) => [h.kind === 'over' ? h.bowlerName : h.name];

/** Words that state a figure. An AI line may use one only if its template line does. */
const NUMBER_WORDS = new Set(
  (
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen ' +
    'seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand ' +
    'fours sixes first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth ' +
    'once twice thrice century half-century ton double treble hat-trick maiden maidens dozen'
  ).split(' '),
);

/** Common words that may open a sentence, so their capital letter does not make them a name. */
const STARTERS = new Set(
  (
    'a an the and but so then what that this these those there it its his he they their with from in on at by for ' +
    'after before when while not no yes top best pick big huge costly expensive tight tidy brilliant superb ' +
    'great quite some all only just even still meanwhile later earlier early late one'
  ).split(' '),
);

const numbers = (line: string) => (line.match(/\d+(?:\.\d+)?/g) ?? []).sort();
const lowerWords = (line: string) => new Set(line.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) ?? []);
const parts = (names: string[]) => names.flatMap((n) => n.split(/[\s.]+/).filter((p) => p.length > 1));
const surname = (name: string) => name.split(/[\s.]+/).filter(Boolean).at(-1) ?? name;
const hasWord = (line: string, word: string) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(line);

export interface LineNames {
  /** The players this line is about: it must name them, by surname at least. */
  names: string[];
  /** Team names and short names it may use. */
  teams: string[];
  /** Every player in both teams. No other player may appear. */
  roster: string[];
}

/**
 * Checks an AI line against the template line it rewords. Null when it passes, or why it does not. It must keep
 * exactly the template's figures, add no figure in words, name the same players and no others, and stay short.
 */
export function checkSummaryLine(raw: string, template: string, allowed: LineNames): string | null {
  const line = raw.trim();
  if (!line) return 'empty';
  if (line.length > MAX_CHARS) return 'too long';
  if (/[\r\n]/.test(line)) return 'more than one line';
  if (numbers(line).join(' ') !== numbers(template).join(' ')) return `figures ${numbers(line).join(',')} instead of ${numbers(template).join(',')}`;

  const templateWords = lowerWords(template);
  for (const w of lowerWords(line)) if (NUMBER_WORDS.has(w) && !templateWords.has(w)) return `the figure word "${w}"`;

  for (const name of allowed.names) if (!hasWord(line, surname(name))) return `leaves out ${surname(name)}`;
  const own = new Set(parts([...allowed.names, ...allowed.teams]).map((p) => p.toLowerCase()));
  for (const other of parts(allowed.roster)) {
    if (!own.has(other.toLowerCase()) && hasWord(line, other)) return `names ${other}, who is not in this highlight`;
  }
  // A capitalised word must be one of the names given, so no player or team can be invented. At the start of
  // a sentence it may also be a common word, such as "The" or "What".
  for (const match of line.matchAll(/[A-Z][a-zA-Z'’-]+/g)) {
    const word = match[0].replace(/['’]s?$/, ''); // Menon's, Monsoons'
    if (own.has(word.toLowerCase())) continue;
    const before = line.slice(0, match.index).trimEnd();
    const startsSentence = before === '' || /[.!?:;]$/.test(before);
    if (!(startsSentence && STARTERS.has(word.toLowerCase()))) return `names ${word}, who was not given`;
  }
  return null;
}

const SYSTEM = `You write the innings summary for a live T20 cricket app.
You get three facts about one innings as json. Reword each one as a lively line, at most 25 words.
Rules:
- Keep every number exactly as given, in digits. Add no other number, figure or record, in digits or words.
- Mention the same players, by surname at least. Mention no one else.
- Invent nothing: no crowd, no weather, no history, no comparisons.
- Plain text, no emoji, no quotes.
Reply with json only, in this form: {"lines":["first line","second line","third line"]}`;

export interface WrittenSummary {
  /** One line per highlight, in order. */
  lines: string[];
  /** ai when at least one line is the AI's; the rest are template lines. */
  source: 'ai' | 'template';
}

export interface SummaryWriterOptions {
  /** Null: template lines only. */
  llm: LlmClient | null;
  /** Every player in both teams, so an AI line naming anyone else is refused. */
  roster: string[];
  timeoutMs?: number;
  log?: (message: string) => void;
}

/**
 * Words the summary. The server chose the highlights and their figures; the AI may only reword the template
 * lines, and each of its lines is checked against its template line. A failed call, a reply that is not
 * three lines, or a line that fails the checks leaves the template line. Never throws.
 */
export function createSummaryWriter({ llm, roster, timeoutMs = SUMMARY_TIMEOUT_MS, log = () => {} }: SummaryWriterOptions) {
  return {
    async write(summary: InningsHighlights): Promise<WrittenSummary> {
      const template = templateLines(summary);
      if (!llm) return { lines: template, source: 'template' };
      const teams = [summary.battingTeam.name, summary.battingTeam.shortName];
      let reply: unknown;
      try {
        const text = await llm.complete({
          system: SYSTEM,
          user: JSON.stringify({ team: summary.battingTeam.name, facts: template }),
          json: true,
          maxTokens: MAX_TOKENS,
          timeoutMs,
          temperature: 0.8,
        });
        reply = JSON.parse(text);
      } catch (error) {
        log(`Innings summary uses the template: ${(error as Error).message}`);
        return { lines: template, source: 'template' };
      }
      const lines = (reply as { lines?: unknown } | null)?.lines;
      if (!Array.isArray(lines) || lines.length !== template.length || !lines.every((l) => typeof l === 'string')) {
        log('Innings summary uses the template: the reply was not three lines');
        return { lines: template, source: 'template' };
      }
      let fromAi = 0;
      const checked = template.map((fallback, i) => {
        const problem = checkSummaryLine(lines[i] as string, fallback, { names: namesIn(summary.highlights[i]!), teams, roster });
        if (problem) {
          log(`Innings summary line ${i + 1} uses the template: ${problem}`);
          return fallback;
        }
        fromAi++;
        return (lines[i] as string).trim();
      });
      return { lines: checked, source: fromAi > 0 ? 'ai' : 'template' };
    },
  };
}
