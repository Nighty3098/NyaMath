import { describe, expect, it } from 'vitest';
import { decimateIndices } from './downsample';

describe('decimateIndices', () => {
  it('короткая серия не меняется', () => {
    expect(decimateIndices([1, 2, 3], 10)).toEqual([0, 1, 2]);
    expect(decimateIndices([], 10)).toEqual([]);
  });

  it('max <= 0 — без ограничения', () => {
    expect(decimateIndices([1, 2, 3, 4], 0)).toEqual([0, 1, 2, 3]);
  });

  it('сохраняет первый/последний и узкий пик', () => {
    const n = 10000;
    const ys = Array.from({ length: n }, () => 0);
    ys[5432] = 100;
    const keep = decimateIndices(ys, 400);
    expect(keep[0]).toBe(0);
    expect(keep[keep.length - 1]).toBe(n - 1);
    expect(keep).toContain(5432);
  });

  it('длина ограничена и индексы возрастают', () => {
    const ys = Array.from({ length: 50000 }, (_, k) => Math.sin(k / 50) + (k % 97) / 100);
    const keep = decimateIndices(ys, 1000);
    expect(keep.length).toBeLessThanOrEqual(1002);
    for (let i = 1; i < keep.length; i++) expect(keep[i]).toBeGreaterThan(keep[i - 1] as number);
  });
});
