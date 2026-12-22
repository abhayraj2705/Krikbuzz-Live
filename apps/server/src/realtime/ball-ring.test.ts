import { describe, expect, it } from 'vitest';
import { BallRing } from './ball-ring.ts';

const entry = (seq: number) => ({ seq, json: `{"seq":${seq}}` });

describe('BallRing', () => {
  it('starts empty with its head just before the window', () => {
    const ring = new BallRing(10);
    expect(ring.head).toBe(9);
    expect(ring.oldestSeq).toBe(10);
    expect(ring.after(9, 5)).toEqual([]);
  });

  it('appends only the next seq', () => {
    const ring = new BallRing(1);
    expect(ring.append(entry(1))).toBe(true);
    expect(ring.append(entry(3))).toBe(false);
    expect(ring.append(entry(1))).toBe(false);
    expect(ring.append(entry(2))).toBe(true);
    expect(ring.head).toBe(2);
  });

  it('returns balls after a cursor, up to a limit', () => {
    const ring = new BallRing(5);
    for (let seq = 5; seq <= 12; seq++) ring.append(entry(seq));
    expect(ring.after(4, 3).map((b) => b.seq)).toEqual([5, 6, 7]);
    expect(ring.after(9, 10).map((b) => b.seq)).toEqual([10, 11, 12]);
    expect(ring.after(12, 10)).toEqual([]);
  });

  it('drops balls older than a new window start', () => {
    const ring = new BallRing(1);
    for (let seq = 1; seq <= 6; seq++) ring.append(entry(seq));
    ring.trimBefore(4);
    expect(ring.oldestSeq).toBe(4);
    expect(ring.after(0, 10).map((b) => b.seq)).toEqual([4, 5, 6]);
    ring.trimBefore(2); // never moves backwards
    expect(ring.oldestSeq).toBe(4);
  });

  it('updates a held ball, and only a held one', () => {
    const ring = new BallRing(5);
    for (let seq = 5; seq <= 7; seq++) ring.append(entry(seq));
    expect(ring.update(6, (json) => json.replace('6', '"six"'))).toBe(true);
    expect(ring.after(5, 1)[0]!.json).toBe('{"seq":"six"}');
    expect(ring.update(4, (json) => json)).toBe(false);
    expect(ring.update(8, (json) => json)).toBe(false);
    ring.trimBefore(7);
    expect(ring.update(6, (json) => json)).toBe(false);
    expect(ring.update(7, () => '{}')).toBe(true);
  });

  it('keeps head when trimmed past it', () => {
    const ring = new BallRing(1);
    ring.append(entry(1));
    ring.trimBefore(5);
    expect(ring.head).toBe(4);
    expect(ring.append(entry(5))).toBe(true);
  });
});
