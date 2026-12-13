import { describe, expect, it } from 'vitest';
import { createBaseScope } from '../engine/mathEngine';
import { evaluateExample } from './exampleEval';

describe('evaluateExample', () => {
  it('одна строка', () => {
    expect(evaluateExample('2 + 3', {}).result).toBe('5');
  });

  it('многострочный пример: последнее значение', () => {
    expect(evaluateExample('a := 2\na^3', {}).result).toBe('8');
  });

  it('комментарии пропускаются', () => {
    expect(evaluateExample('// шаг\nx := 4\nx * 2', {}).result).toBe('8');
  });

  it('ошибка возвращается, а не бросается', () => {
    const r = evaluateExample('nope + 1', {});
    expect(r.error).toBeTruthy();
    expect(r.result).toBe('');
  });

  it('видит scope документа', () => {
    const scope = createBaseScope();
    scope.L = 10;
    expect(evaluateExample('L * 2', scope).result).toBe('20');
  });
});
