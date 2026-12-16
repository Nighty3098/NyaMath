import { describe, expect, it } from 'vitest';
import { createBaseScope, evaluateLine, math, unitToNumber } from './mathEngine';

function calc(src: string): unknown {
  const r = evaluateLine(src, createBaseScope());
  if (r.error) throw new Error(`${src}: ${r.error}`);
  return r.value;
}

describe('units: сохранение и явное снятие', () => {
  it('vectorSum сохраняет единицы', () => {
    expect(String(calc('vectorSum([1 m, 2 m])'))).toBe('3 m');
    expect(calc('magnitude(vectorSum([10 cm, 20 cm]))')).toBeCloseTo(30, 10);
    expect(calc('unitOf(vectorSum([10 cm, 20 cm]))')).toBe('cm');
  });

  it('mathjs-функции и матрицы сохраняют единицы', () => {
    expect(String(calc('mean([1 m, 3 m])'))).toBe('2 m');
    expect(String(calc('sum([1 m, 2 m])'))).toBe('3 m');
    expect(String(calc('[1 m, 2 m] * 2'))).toContain('m');
    expect(String(calc('2 m + 30 cm'))).toBe('2.3 m');
    expect(String(calc('sqrt(4 m^2)'))).toBe('2 m');
  });

  it('magnitude/unitOf явно снимают единицу', () => {
    expect(calc('magnitude(5 m)')).toBe(5);
    expect(calc('unitOf(5 m)')).toBe('m');
    expect(calc('unitOf(5)')).toBe('1');
    expect(calc('unitOf(2 m / s)')).toBe('m / s');
  });

  it('несовместимые размерности → ошибка, а не тихое сложение', () => {
    const r = evaluateLine('1 m + 1 kg =', createBaseScope());
    expect(r.error).not.toBeNull();
  });

  it('нормы сохраняют единицы', () => {
    expect(String(calc('norm1([3 m, -4 m])'))).toBe('7 m');
    expect(String(calc('norm2([3 m, 4 m])'))).toBe('5 m');
    expect(String(calc('normi([3 m, -5 m])'))).toBe('5 m');
  });

  it('функция без поддержки units даёт понятную ошибку, а не теряет единицу', () => {
    const r = evaluateLine('fract(2.5 m) =', createBaseScope());
    expect(r.error).toContain('magnitude');
  });

  it('unitToNumber переводит в SI (для графиков)', () => {
    expect(unitToNumber(math.unit('10 cm'))).toBeCloseTo(0.1, 12);
    expect(unitToNumber(math.unit('1 m'))).toBe(1);
    expect(unitToNumber(math.unit('20 degC'))).toBeCloseTo(293.15, 9);
    expect(unitToNumber(5)).toBe(5);
    expect(unitToNumber('нет')).toBeNull();
  });
});
