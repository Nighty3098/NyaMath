import { describe, expect, it } from 'vitest';
import { createBaseScope, evaluateLine, math } from './mathEngine';

function complexVec(src: string): Array<{ re: number; im: number }> {
  const r = evaluateLine(src, createBaseScope());
  if (r.error) throw new Error(`${src}: ${r.error}`);
  const m = r.value as { toArray: () => unknown[] };
  return m.toArray().flat() as Array<{ re: number; im: number }>;
}

describe('dft/idft', () => {
  it('импульс [1, 0, 0, 0] → все единицы', () => {
    const out = complexVec('dft([1, 0, 0, 0]) =');
    expect(out.map((z) => Number(z.re.toFixed(12)))).toEqual([1, 1, 1, 1]);
  });

  it('n=3 (не степень двойки, Bluestein) совпадает с прямым ДПФ', () => {
    const x = [1, 2, 3];
    const out = complexVec('dft([1, 2, 3]) =');
    for (let k = 0; k < 3; k++) {
      const re = x.reduce((s, xm, m) => s + xm * Math.cos((-2 * Math.PI * k * m) / 3), 0);
      const im = x.reduce((s, xm, m) => s + xm * Math.sin((-2 * Math.PI * k * m) / 3), 0);
      expect(out[k]!.re).toBeCloseTo(re, 9);
      expect(out[k]!.im).toBeCloseTo(im, 9);
    }
  });

  it('idft(dft(x)) возвращает исходный сигнал', () => {
    const out = complexVec('idft(dft([1, 2, 3, 4, 5])) =');
    [1, 2, 3, 4, 5].forEach((v, k) => expect(out[k]!.re).toBeCloseTo(v, 9));
  });

  it('большой не-степенной размер (50000) не падает и находит пик', () => {
    const n = 50000;
    const scope = createBaseScope();
    scope.x = math.matrix(
      Array.from({ length: n }, (_, k) => Math.sin((2 * Math.PI * 5 * k) / n)),
    );
    const r = evaluateLine('dft(x) =', scope);
    expect(r.error).toBeNull();
    const out = (r.value as { toArray: () => unknown[] }).toArray().flat() as Array<{
      re: number;
      im: number;
    }>;
    expect(out).toHaveLength(n);
    const peak = Math.hypot(out[5]!.re, out[5]!.im);
    expect(peak / 1).toBeCloseTo(n / 2, -1);
  }, 60_000);
});
