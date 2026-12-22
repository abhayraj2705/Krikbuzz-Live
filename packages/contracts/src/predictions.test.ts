import { describe, expect, it } from 'vitest';
import { bucketOf, BUCKETS, PredictionBody, pointsFor } from './predictions.ts';

describe('bucketOf', () => {
  it.each([
    [0, '0-5'],
    [5, '0-5'],
    [6, '6-10'],
    [10, '6-10'],
    [11, '11+'],
    [36, '11+'],
  ] as const)('%i runs is %s', (runs, bucket) => {
    expect(bucketOf(runs)).toBe(bucket);
  });
});

describe('pointsFor', () => {
  it('gives 10 for the right bucket', () => {
    for (const bucket of BUCKETS) expect(pointsFor(bucket, bucket === '0-5' ? 3 : bucket === '6-10' ? 8 : 14)).toBe(10);
  });

  it('gives 3 for a neighbouring bucket, on either side', () => {
    expect(pointsFor('0-5', 6)).toBe(3);
    expect(pointsFor('6-10', 5)).toBe(3);
    expect(pointsFor('6-10', 11)).toBe(3);
    expect(pointsFor('11+', 10)).toBe(3);
  });

  it('gives 0 for the bucket two away', () => {
    expect(pointsFor('0-5', 11)).toBe(0);
    expect(pointsFor('11+', 0)).toBe(0);
  });
});

describe('PredictionBody', () => {
  const ok = { innings: 1, over: 5, bucket: '6-10' };

  it('accepts an innings, over and bucket, with an optional loop', () => {
    expect(PredictionBody.parse(ok)).toEqual(ok);
    expect(PredictionBody.parse({ ...ok, loop: 4 })).toEqual({ ...ok, loop: 4 });
  });

  it.each([
    ['an unknown bucket', { ...ok, bucket: '7-9' }],
    ['innings 3', { ...ok, innings: 3 }],
    ['over 0', { ...ok, over: 0 }],
    ['over 21', { ...ok, over: 21 }],
    ['a fractional over', { ...ok, over: 2.5 }],
    ['a numeric string', { ...ok, over: '5' }],
    ['loop 0', { ...ok, loop: 0 }],
    ['a missing bucket', { innings: 1, over: 5 }],
  ])('rejects %s', (_, body) => {
    expect(PredictionBody.safeParse(body).success).toBe(false);
  });
});
