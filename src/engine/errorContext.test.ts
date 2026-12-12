import { describe, expect, it } from 'vitest';
import { recalculateAll, type MathBlockData } from './dependencies';

function block(id: string, y: number, rawInput: string): MathBlockData {
  return {
    id,
    x: 80,
    y,
    rawInput,
    displayLatex: '',
    resultStr: '',
    resultLatex: '',
    resultValue: null,
    error: null,
    dependencies: [],
    definedVar: null,
    isOutput: false,
    kind: 'math',
    plotPreview: null,
  };
}

describe('ошибки в контексте и частичный результат', () => {
  it('многострочный блок: номер первой ошибочной строки', () => {
    const b = recalculateAll([block('a', 0, 'p := 5\nq := nope\np + q =')]).blocks.a!;
    expect(b.error).toContain('Строка 2');
    // вторая ошибка — следствие первой, её не показываем
    expect(b.error).not.toContain('Строка 3');
    expect(b.resultStr).toBe('5');
  });

  it('однострочная ошибка без префикса строки', () => {
    const b = recalculateAll([block('a', 0, 'nope + 1 =')]).blocks.a!;
    expect(b.error).toBeTruthy();
    expect(b.error).not.toContain('Строка');
  });

  it('частичный результат: вывод до ошибки сохраняется', () => {
    const b = recalculateAll([block('a', 0, '2 + 3 =\nnope =')]).blocks.a!;
    expect(b.error).not.toBeNull();
    expect(b.resultStr).toBe('5');
  });
});
