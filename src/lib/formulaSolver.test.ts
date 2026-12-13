import { describe, expect, it } from 'vitest';
import { equationOf, parseSolutionSet, solveFormula } from './formulaSolver';

describe('formulaSolver: разбор', () => {
  it('присваивание, равенство, голое выражение, последняя строка', () => {
    expect(equationOf('F := m*a')).toMatchObject({ lhs: 'F', rhs: 'm*a' });
    expect(equationOf('v = s/t')).toMatchObject({ lhs: 'v', rhs: 's/t' });
    expect(equationOf('x^2 - 4')).toMatchObject({ lhs: 'x^2 - 4', rhs: '0' });
    expect(equationOf('a := 1\nF := m*a')).toMatchObject({ lhs: 'F', rhs: 'm*a' });
    expect(equationOf('// только комментарий')).toBeNull();
  });

  it('множество решений nerdamer', () => {
    expect(parseSolutionSet('{2, -2}')).toEqual(['2', '-2']);
    expect(parseSolutionSet('{}')).toEqual([]);
    expect(parseSolutionSet('F*a^-1')).toEqual(['F*a^-1']);
  });
});

describe('formulaSolver: решение', () => {
  it('решает относительно разных переменных', () => {
    expect(solveFormula('F := m*a', 'F', { m: 2, a: 3 }).value).toBe(6);
    expect(solveFormula('F := m*a', 'm', { F: 6, a: 3 }).value).toBe(2);
    expect(solveFormula('v = s/t', 't', { v: 10, s: 50 }).value).toBe(5);
  });

  it('квадратное уравнение: несколько решений', () => {
    const r = solveFormula('x^2 = 4', 'x', {});
    expect(r.values.sort((a, b) => a - b)).toEqual([-2, 2]);
  });

  it('численный fallback, когда символьно не выходит', () => {
    const r = solveFormula('x^3 - x - 1 = 0', 'x', {});
    expect(r.ok).toBe(true);
    expect(r.value).toBeCloseTo(1.324718, 4);
  });

  it('нерешаемое → ошибка без исключения', () => {
    const r = solveFormula('F := m*a', 'zzz', { m: 2, a: 3 });
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });
});
