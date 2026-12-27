import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSaved, save } from './saved.ts';

beforeEach(() => localStorage.clear());

describe('saved replies', () => {
  it('gives back what was saved, with when', () => {
    save('scorecard/demo', { runs: 120 }, 1_000);
    expect(loadSaved('scorecard/demo')).toEqual({ data: { runs: 120 }, at: 1_000 });
  });

  it('has nothing for a key never saved', () => {
    expect(loadSaved('scorecard/other')).toBeNull();
  });

  it('ignores a copy it cannot read', () => {
    localStorage.setItem('krikbuzz:v1:scorecard/demo', '{not json');
    expect(loadSaved('scorecard/demo')).toBeNull();
    localStorage.setItem('krikbuzz:v1:scorecard/demo', JSON.stringify({ data: 1 }));
    expect(loadSaved('scorecard/demo')).toBeNull();
  });

  it('never throws when storage is full or blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => save('matches', { a: 1 }, 1)).not.toThrow();
  });
});
