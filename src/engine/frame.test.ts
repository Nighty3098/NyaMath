import { afterEach, describe, expect, it } from 'vitest';
import { createBaseScope, evaluateLine, setFrame } from './mathEngine';

afterEach(() => setFrame(0));

describe('FRAME анимации', () => {
  it('FRAME попадает в scope и участвует в расчёте', () => {
    setFrame(7);
    const scope = createBaseScope();
    expect(scope.FRAME).toBe(7);
    const r = evaluateLine('FRAME * 2 =', scope);
    expect(r.error).toBeNull();
    expect(r.value).toBe(14);
  });

  it('отрицательные и дробные кадры нормализуются', () => {
    setFrame(-3);
    expect(createBaseScope().FRAME).toBe(0);
    setFrame(2.9);
    expect(createBaseScope().FRAME).toBe(2);
  });
});
