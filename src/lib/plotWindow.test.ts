import { describe, expect, it } from 'vitest';
import { indexToWindow } from './plotWindow';

describe('indexToWindow', () => {
  it('по умолчанию растягивает вектор на окно 0..1', () => {
    expect(indexToWindow(0, 0, 999, 0, 1)).toBe(0);
    expect(indexToWindow(999, 0, 999, 0, 1)).toBe(1);
    expect(indexToWindow(499.5, 0, 999, 0, 1)).toBeCloseTo(0.5, 12);
  });

  it('после панорамы кривая сдвигается вместе с окном', () => {
    expect(indexToWindow(0, 0, 999, -0.1, 0.2)).toBeCloseTo(-0.1, 12);
    expect(indexToWindow(999, 0, 999, -0.1, 0.2)).toBeCloseTo(0.2, 12);
  });

  it('вырожденный диапазон не делит на ноль', () => {
    expect(indexToWindow(5, 5, 5, -1, 1)).toBe(-1);
  });
});
