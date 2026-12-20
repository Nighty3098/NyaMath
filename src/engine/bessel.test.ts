import { describe, expect, it } from 'vitest';
import { createBaseScope, evaluateLine } from './mathEngine';

const val = (src: string): number => {
  const r = evaluateLine(src, createBaseScope());
  if (r.error) throw new Error(`${src}: ${r.error}`);
  return Number(r.value);
};

describe('Bessel J_n / I_n', () => {
  it('J_0/J_1 в нуле и известные значения', () => {
    expect(val('J_n(0, 0) =')).toBe(1);
    expect(val('J_n(1, 0) =')).toBe(0);
    expect(val('J_n(1, 2) =')).toBeCloseTo(0.5767248077568734, 10);
    expect(val('J_n(2, 3) =')).toBeCloseTo(0.4860912605858911, 10);
  });

  it('нуль J_0', () => {
    expect(Math.abs(val('J_n(0, 2.4048255577) ='))).toBeLessThan(1e-8);
  });

  it('I_n', () => {
    expect(val('I_n(0, 0) =')).toBe(1);
    expect(val('I_n(0, 1) =')).toBeCloseTo(1.2660658777520084, 10);
    expect(val('I_n(1, 2) =')).toBeCloseTo(1.590636854637329, 10);
  });

  it('Y_n и K_n', () => {
    expect(val('Y_n(0, 1) =')).toBeCloseTo(0.08825696421567697, 5);
    expect(val('Y_n(1, 1) =')).toBeCloseTo(-0.7812128213002887, 5);
    expect(val('K_n(0, 1) =')).toBeCloseTo(0.42102443824070834, 5);
    expect(val('K_n(1, 1) =')).toBeCloseTo(0.6019072301972346, 5);
    expect(val('K_n(2, 1) =')).toBeCloseTo(1.6248388986351774, 5);
  });

  it('K_n/Y_n при x ≤ 0 → ошибка', () => {
    expect(evaluateLine('K_n(0, 0) =', createBaseScope()).error).not.toBeNull();
    expect(evaluateLine('Y_n(0, -1) =', createBaseScope()).error).not.toBeNull();
  });

  it('отрицательный порядок → ошибка', () => {
    expect(evaluateLine('J_n(-1, 1) =', createBaseScope()).error).not.toBeNull();
  });
});
