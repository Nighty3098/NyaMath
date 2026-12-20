import { describe, expect, it } from 'vitest';
import { localizeFunctionNames } from './ruAliases';
import { createBaseScope, evaluateLine } from './mathEngine';

describe('русские имена функций', () => {
  it('переписывает только вызовы, регистр не важен', () => {
    expect(localizeFunctionNames('синус(pi/2)')).toBe('sin(pi/2)');
    expect(localizeFunctionNames('Синус(1) + максимум(1, 2)')).toBe('sin(1) + max(1, 2)');
    // без скобок это переменная, а не функция
    expect(localizeFunctionNames('сумма + 1')).toBe('сумма + 1');
    expect(localizeFunctionNames('неизвестная(1)')).toBe('неизвестная(1)');
  });

  it('латинская инженерная нотация: tg/sh/ch/th/ctg/lg/arctg', () => {
    expect(
      localizeFunctionNames('tg(x) + sh(y) + ch(z) + th(w) + ctg(v) + lg(n) + arctg(q)'),
    ).toBe('tan(x) + sinh(y) + cosh(z) + tanh(w) + cot(v) + log10(n) + atan(q)');
  });

  it('движок считает русские вызовы', () => {
    const scope = createBaseScope();
    expect(evaluateLine('синус(pi / 2) =', scope).value).toBeCloseTo(1, 12);
    expect(evaluateLine('корень(9) =', scope).value).toBe(3);
    expect(evaluateLine('сумма([1, 2, 3]) =', scope).value).toBe(6);
    expect(evaluateLine('максимум(1, 5, 3) =', scope).value).toBe(5);
    expect(evaluateLine('ch(0) =', scope).value).toBe(1);
    expect(evaluateLine('lg(100) =', scope).value).toBe(2);
  });
});
