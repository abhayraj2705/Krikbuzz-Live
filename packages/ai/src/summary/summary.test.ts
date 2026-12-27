import type { InningsHighlights } from '@krikbuzz/cricket';
import { describe, expect, it } from 'vitest';
import { LlmError, type ChatRequest, type LlmClient } from '../llm.ts';
import { checkSummaryLine, createSummaryWriter, templateLines } from './summary.ts';

const summary: InningsHighlights = {
  innings: 1,
  battingTeam: { id: 'mum', name: 'Mumbai Monsoons', shortName: 'MUM' },
  score: { runs: 173, wickets: 3, legalBalls: 120, overs: '20.0', runRate: 8.65, target: null },
  highlights: [
    { kind: 'batter', playerId: 'p1', name: 'V. Menon', runs: 68, balls: 41, fours: 5, sixes: 4 },
    { kind: 'bowler', playerId: 'q6', name: 'K. Iqbal', wickets: 2, runs: 24, overs: '4.0' },
    { kind: 'over', over: 18, runs: 21, bowlerId: 'q3', bowlerName: 'S. Pillai' },
  ],
};

const roster = ['V. Menon', 'R. Shah', 'K. Iqbal', 'S. Pillai', 'A. Rao'];

function fakeLlm(reply: string | (() => Promise<string>)): LlmClient & { requests: ChatRequest[] } {
  const requests: ChatRequest[] = [];
  return {
    provider: 'deepseek',
    model: 'test',
    requests,
    complete: (request) => {
      requests.push(request);
      return typeof reply === 'string' ? Promise.resolve(reply) : reply();
    },
  };
}

describe('templateLines', () => {
  it('states each highlight with its exact figures', () => {
    expect(templateLines(summary)).toEqual([
      'V. Menon top-scored with 68 off 41 balls, with 4 sixes.',
      'K. Iqbal took 2 for 24 in 4 overs.',
      'The 18th over, from S. Pillai, went for 21.',
    ]);
  });

  it('names the tightest bowler when nobody took a wicket, and reads one over as one', () => {
    const quiet: InningsHighlights = {
      ...summary,
      highlights: [
        { kind: 'batter', playerId: 'p1', name: 'V. Menon', runs: 30, balls: 25, fours: 1, sixes: 0 },
        { kind: 'bowler', playerId: 'q6', name: 'K. Iqbal', wickets: 0, runs: 4, overs: '1.0' },
        { kind: 'over', over: 1, runs: 12, bowlerId: 'q3', bowlerName: 'S. Pillai' },
      ],
    };
    expect(templateLines(quiet)).toEqual([
      'V. Menon top-scored with 30 off 25 balls, with 1 four.',
      'K. Iqbal was the tightest, 4 runs from 1 over.',
      'The 1st over, from S. Pillai, went for 12.',
    ]);
  });
});

describe('checkSummaryLine', () => {
  const template = 'V. Menon top-scored with 68 off 41 balls, with 4 sixes.';
  const allowed = { names: ['V. Menon'], teams: ['Mumbai Monsoons', 'MUM'], roster };

  it('accepts a rewording that keeps every figure', () => {
    expect(checkSummaryLine('Menon led the way, 68 from just 41 balls and 4 sixes along the way.', template, allowed)).toBeNull();
  });

  it('rejects a changed, added or missing figure', () => {
    expect(checkSummaryLine('Menon blasted 69 off 41 balls with 4 sixes.', template, allowed)).toMatch(/figures/);
    expect(checkSummaryLine('Menon made 68 off 41 with 4 sixes and 5 fours.', template, allowed)).toMatch(/figures/);
    expect(checkSummaryLine('Menon made 68 with 4 sixes.', template, allowed)).toMatch(/figures/);
  });

  it('rejects a figure in words, such as a fifty, that the template does not have', () => {
    expect(checkSummaryLine('Menon reached fifty, 68 off 41 balls with 4 sixes.', template, allowed)).toMatch(/fifty/);
  });

  it('rejects another player, or a name it was not given', () => {
    expect(checkSummaryLine('Menon and Shah: 68 off 41 balls, 4 sixes.', template, allowed)).toMatch(/Shah/);
    expect(checkSummaryLine('Menon, like Dhoni, made 68 off 41 balls with 4 sixes.', template, allowed)).toMatch(/Dhoni/);
  });

  it('allows a common word to open a sentence, but not an invented name', () => {
    expect(checkSummaryLine('What a knock! The man of the hour, Menon, made 68 off 41 balls with 4 sixes.', template, allowed)).toBeNull();
    expect(checkSummaryLine('What a knock! Kohli would be proud: Menon made 68 off 41 balls with 4 sixes.', template, allowed)).toMatch(/Kohli/);
  });

  it("accepts a given name in the possessive, such as Menon's or the Monsoons'", () => {
    expect(checkSummaryLine("Menon's 68 off 41 balls, with 4 sixes, carried the Monsoons' innings.", template, allowed)).toBeNull();
    expect(checkSummaryLine('Menon’s 68 off 41 balls, with 4 sixes, led the way.', template, allowed)).toBeNull();
    expect(checkSummaryLine("Menon's 68 off 41 balls, with 4 sixes, outshone Shah's effort.", template, allowed)).toMatch(/Shah/);
  });

  it('rejects a line that leaves out who did it, or runs long', () => {
    expect(checkSummaryLine('Top score: 68 off 41 balls with 4 sixes.', template, allowed)).toMatch(/Menon/);
    expect(checkSummaryLine(`Menon made 68 off 41 balls with 4 sixes ${'and kept going '.repeat(12)}.`, template, allowed)).toMatch(/long/);
  });
});

describe('createSummaryWriter', () => {
  it('uses the AI lines when every one passes the checks', async () => {
    const llm = fakeLlm(
      JSON.stringify({
        lines: [
          'Menon lit up the innings: 68 off 41 balls, 4 sixes in all.',
          'Iqbal was the pick of the attack, 2 for 24 in his 4 overs.',
          'Pillai will want to forget the 18th over, which went for 21.',
        ],
      }),
    );
    const writer = createSummaryWriter({ llm, roster });
    const written = await writer.write(summary);
    expect(written.source).toBe('ai');
    expect(written.lines[0]).toBe('Menon lit up the innings: 68 off 41 balls, 4 sixes in all.');
    expect(llm.requests[0]!.json).toBe(true);
    // The model sees the template lines and nothing it could add to.
    expect(llm.requests[0]!.user).toContain('V. Menon top-scored with 68 off 41 balls');
  });

  it('keeps the template line for any AI line that fails, and says so', async () => {
    const llm = fakeLlm(
      JSON.stringify({
        lines: [
          'Menon lit up the innings: 68 off 41 balls, 4 sixes in all.',
          'Iqbal took 3 for 24.', // wrong
          'Pillai went for 21 in the 18th over.',
        ],
      }),
    );
    const written = await createSummaryWriter({ llm, roster }).write(summary);
    expect(written.source).toBe('ai');
    expect(written.lines).toEqual([
      'Menon lit up the innings: 68 off 41 balls, 4 sixes in all.',
      'K. Iqbal took 2 for 24 in 4 overs.',
      'Pillai went for 21 in the 18th over.',
    ]);
  });

  it('uses the template when the AI call fails, times out or replies with nonsense', async () => {
    for (const llm of [
      fakeLlm(() => Promise.reject(new LlmError('timeout', 'slow'))),
      fakeLlm('not json'),
      fakeLlm(JSON.stringify({ lines: ['just one'] })),
      fakeLlm(JSON.stringify({ lines: [1, 2, 3] })),
    ]) {
      const written = await createSummaryWriter({ llm, roster }).write(summary);
      expect(written).toEqual({ lines: templateLines(summary), source: 'template' });
    }
  });

  it('uses the template with no AI at all', async () => {
    expect(await createSummaryWriter({ llm: null, roster }).write(summary)).toEqual({ lines: templateLines(summary), source: 'template' });
  });
});
