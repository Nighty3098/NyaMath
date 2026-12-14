import { describe, expect, it } from 'vitest';
import { evaluate as meval, simplify as msimplify } from 'mathjs';
import { createBaseScope, evaluateLine } from './mathEngine';

function calc(src: string): string {
  const r = evaluateLine(src, createBaseScope());
  if (r.error) throw new Error(r.error);
  return String(r.value);
}

describe('symbolic packs: simplify/expand/sderiv/sfactor', () => {
  it('simplify сокращает дроби и тригонометрические тождества', () => {
    expect(msimplify(calc('simplify("(x^2-1)/(x-1)")')).toString()).toBe(
      msimplify('x+1').toString(),
    );
    expect(calc('simplify("sin(x)^2+cos(x)^2")')).toBe('1');
  });

  it('expand раскрывает скобки', () => {
    const out = calc('expand("(x+1)^2")');
    expect(Number(meval(out, { x: 2 }))).toBe(9);
  });

  it('sderiv берёт производную сложной функции', () => {
    const out = calc('sderiv("sin(x^2)", "x")');
    expect(Number(meval(out, { x: 1 }))).toBeCloseTo(2 * Math.cos(1), 10);
  });

  it('sfactor раскладывает на множители с рациональными корнями', () => {
    const out = calc('sfactor("2*x^2-3*x+1", "x")');
    expect(Number(meval(out, { x: 2 }))).toBeCloseTo(3, 10);
  });

  it('невалидный ввод → ошибка, а не тихий мусор', () => {
    const r = evaluateLine('simplify(123) =', createBaseScope());
    expect(r.error).not.toBeNull();
  });

  it('slimit/sseries/slaplace/sinvlaplace/ssolve доступны из листа', () => {
    expect(calc('slimit("sin(x)/x", "x", "0")')).toBe('1');
    expect(calc('sseries("sin(x)", "x", "0", 5)')).toContain('x');
    expect(calc('slaplace("sin(t)", "t", "s")')).toBeTruthy();
    expect(calc('sinvlaplace("1/(s^2+1)", "s", "t")')).toBeTruthy();
    const r = evaluateLine('ssolve("x^2-5*x+6", "x")', createBaseScope());
    expect(r.error).toBeNull();
  });
});
