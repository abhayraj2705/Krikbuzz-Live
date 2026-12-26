import { describe, expect, it } from 'vitest';
import { MODERATION_SET } from './moderation-set.ts';
import { screen, wordsOf } from './words.ts';

describe('the labelled moderation set', () => {
  it.each(MODERATION_SET)('%s is %s', (message, label) => {
    const { listed, borderline } = screen(message);
    expect({ listed, borderline }).toEqual({ listed: label === 'listed', borderline: label === 'borderline' });
  });

  it('has enough of each kind to mean something', () => {
    const count = (label: string) => MODERATION_SET.filter(([, l]) => l === label).length;
    expect(MODERATION_SET.length).toBeGreaterThanOrEqual(60);
    expect(count('allow')).toBeGreaterThanOrEqual(25);
    expect(count('listed')).toBeGreaterThanOrEqual(15);
    expect(count('borderline')).toBeGreaterThanOrEqual(8);
  });
});

describe('wordsOf', () => {
  it('reads look-alike characters as letters only inside words', () => {
    expect(wordsOf('sh1t b!tch @ss')).toEqual(['shit', 'bitch', 'as']);
    expect(wordsOf('4 runs, out!!!')).toEqual(['runs', 'out']);
  });

  it('joins letters spelled out one by one, but not one or two', () => {
    expect(wordsOf('f u c k')).toEqual(['fuck']);
    expect(wordsOf('f.u.c.k')).toEqual(['fuck']);
    expect(wordsOf('i am a fan')).toEqual(['i', 'am', 'a', 'fan']);
  });

  it('squeezes repeated letters and folds accents and case', () => {
    expect(wordsOf('FUUUCK Café')).toEqual(['fuck', 'cafe']);
  });
});

describe('screen', () => {
  it('matches whole words, never parts of words', () => {
    for (const ok of ['Gandhi', 'chutney', 'Scunthorpe', 'grapes', 'shiitake', 'cocktail', 'classic', 'hello']) {
      expect(screen(ok)).toEqual({ listed: false, borderline: false });
    }
  });

  it('catches masked words and abusive endings', () => {
    expect(screen('f**k this').listed).toBe(true);
    expect(screen('sh*t').listed).toBe(true);
    expect(screen('fuckface').listed).toBe(true);
    expect(screen('*sigh*').listed).toBe(false);
  });

  it('lets cricket phrases through, but not the same words in abuse', () => {
    expect(screen('death bowling at the death').borderline).toBe(false);
    expect(screen('death to you').borderline).toBe(true);
    expect(screen('killed that ball').borderline).toBe(false);
    expect(screen('I will kill him').borderline).toBe(true);
  });

  it('leaves scripts it cannot read to the AI', () => {
    expect(screen('बहुत बढ़िया').borderline).toBe(true);
    expect(screen('🔥🔥🔥').borderline).toBe(false);
  });
});
