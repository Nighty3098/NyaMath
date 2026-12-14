import { describe, expect, it } from 'vitest';
import { evaluate as mjsEval } from 'mathjs';
import {
  symbolicInverseLaplace,
  symbolicLaplace,
  symbolicLimit,
  symbolicSeries,
  symbolicSolve,
} from './symbolicMore';

const val = (expr: string, vars: Record<string, number> = {}): number =>
  Number(mjsEval(expr, vars));

describe('symbolicMore: предел', () => {
  it('подстановка и Лопиталь', () => {
    expect(symbolicLimit('sin(x)/x', 'x', '0')).toBe('1');
    expect(symbolicLimit('(x^2-1)/(x-1)', 'x', '1')).toBe('2');
    expect(symbolicLimit('(1 - cos(x))/x^2', 'x', '0')).toBe('0.5');
    expect(symbolicLimit('exp(x)', 'x', '0')).toBe('1');
  });

  it('бесконечность и отсутствие предела', () => {
    // двусторонний предел 1/x в нуле не существует
    expect(symbolicLimit('1/x', 'x', '0')).toBe('undefined');
    expect(symbolicLimit('1/x', 'x', 'Infinity')).toBe('0');
  });
});

describe('symbolicMore: ряд Тейлора', () => {
  it('sin(x) до 5-го порядка приближает значение', () => {
    const s = symbolicSeries('sin(x)', 'x', '0', 5);
    expect(val(s, { x: 0.5 })).toBeCloseTo(Math.sin(0.5), 5);
  });

  it('exp(x) до 4-го порядка', () => {
    const s = symbolicSeries('exp(x)', 'x', '0', 4);
    expect(val(s, { x: 0.3 })).toBeCloseTo(Math.exp(0.3), 4);
  });

  it('нулевая функция → 0', () => {
    expect(symbolicSeries('0', 'x', '0', 4)).toBe('0');
  });
});

describe('symbolicMore: Laplace', () => {
  it('базовые пары', () => {
    expect(val(symbolicLaplace('sin(t)', 't', 's'), { s: 2 })).toBeCloseTo(1 / 5, 10);
    expect(val(symbolicLaplace('exp(-3*t)', 't', 's'), { s: 1 })).toBeCloseTo(1 / 4, 10);
    expect(val(symbolicLaplace('t^2', 't', 's'), { s: 2 })).toBeCloseTo(2 / 8, 10);
  });

  it('линейность', () => {
    const L = symbolicLaplace('2*sin(t) + cos(t)', 't', 's');
    expect(val(L, { s: 2 })).toBeCloseTo(4 / 5, 10);
  });

  it('неподдержанное слагаемое → понятная ошибка', () => {
    expect(() => symbolicLaplace('sin(t^2)', 't', 's')).toThrow();
  });
});

describe('symbolicMore: обратный Laplace', () => {
  it('табличные пары', () => {
    expect(val(symbolicInverseLaplace('1/(s^2+1)', 's', 't'), { t: 0.5 })).toBeCloseTo(
      Math.sin(0.5),
      10,
    );
    expect(val(symbolicInverseLaplace('s/(s^2+4)', 's', 't'), { t: 0.3 })).toBeCloseTo(
      Math.cos(0.6),
      10,
    );
    expect(val(symbolicInverseLaplace('1/(s+3)', 's', 't'), { t: 1 })).toBeCloseTo(
      Math.exp(-3),
      10,
    );
    expect(val(symbolicInverseLaplace('1/s^2', 's', 't'), { t: 2 })).toBe(2);
  });
});

describe('symbolicMore: solve', () => {
  it('квадратное уравнение', () => {
    expect(symbolicSolve('x^2 - 5*x + 6', 'x').map(Number).sort()).toEqual([2, 3]);
  });

  it('без решений → пусто', () => {
    expect(symbolicSolve('5', 'x')).toEqual([]);
  });
});
