import { describe, expect, it } from 'vitest';
import { recalculateAll, type MathBlockData } from './dependencies';
import { createBaseScope, evaluateLine } from './mathEngine';

function block(
  id: string,
  kind: MathBlockData['kind'],
  rawInput: string,
  patch: Partial<MathBlockData> = {},
): MathBlockData {
  return {
    id,
    x: 80,
    y: 60 + Number(id.replace(/\D/g, '') || 0) * 40,
    rawInput,
    displayLatex: '',
    resultStr: '',
    resultLatex: '',
    resultValue: null,
    error: null,
    dependencies: [],
    definedVar: null,
    isOutput: false,
    kind,
    plotPreview: null,
    ...patch,
  };
}

describe('program semantics: локальные функции и рекурсия', () => {
  it('локальная функция видна ниже и рекурсирует', () => {
    const out = recalculateAll([
      block('b1', 'program', 'fact(n) := if(n <= 1, 1, n * fact(n - 1))\nfact(5)'),
    ]);
    expect(out.blocks.b1?.error).toBeNull();
    expect(out.blocks.b1?.resultStr).toBe('120');
  });

  it('взаимная рекурсия двух локальных функций', () => {
    const out = recalculateAll([
      block(
        'b1',
        'program',
        'isEven(n) := if(n == 0, 1, isOdd(n - 1))\nisOdd(n) := if(n == 0, 0, isEven(n - 1))\nisEven(10)',
      ),
    ]);
    expect(out.blocks.b1?.error).toBeNull();
    expect(out.blocks.b1?.resultStr).toBe('1');
  });

  it('on error возвращает запасное значение', () => {
    const out = recalculateAll([
      block('b1', 'program', 'x := nope + 1 on error 42\nx'),
    ]);
    expect(out.blocks.b1?.error).toBeNull();
    expect(out.blocks.b1?.resultStr).toBe('42');
  });
});

describe('program semantics: строки', () => {
  function calc(src: string): unknown {
    const r = evaluateLine(src, createBaseScope());
    if (r.error) throw new Error(`${src}: ${r.error}`);
    return r.value;
  }

  it('concat/strlen/substr/search работают', () => {
    expect(calc('concat("ab", "cd")')).toBe('abcd');
    expect(calc('strlen("abcd")')).toBe(4);
    expect(calc('substr("abcd", 1, 2)')).toBe('bc');
    expect(calc('search("abcd", "cd")')).toBe(2);
  });

  it('upper/lower/trim', () => {
    expect(calc('upper("ab")')).toBe('AB');
    expect(calc('lower("CD")')).toBe('cd');
    expect(calc('trim("  x  ")')).toBe('x');
  });

  it('concat массивов остаётся mathjs-поведением', () => {
    const r = evaluateLine('concat([1, 2], [3]) =', createBaseScope());
    expect(r.error).toBeNull();
    expect(String(r.value)).toContain('3');
  });
});

describe('program semantics: матрицы', () => {
  it('stack(V, …) в цикле даёт тот же результат', () => {
    const out = recalculateAll([
      block('b1', 'program', 'V := [1, 2]\nfor i in 1..3\n  V := stack(V, [i, i])\nend\nV'),
    ]);
    expect(out.blocks.b1?.error).toBeNull();
    expect(out.blocks.b1?.resultValue as unknown[]).toEqual([
      [1, 2],
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
  });

  it('алиасинг отключает оптимизацию stack', () => {
    const out = recalculateAll([
      block('b1', 'program', 'V := [1]\nW := V\nV := stack(V, [2])\n[length(W), length(V)]'),
    ]);
    const rv = out.blocks.b1?.resultValue as { toArray?: () => unknown } | unknown[];
    const arr = Array.isArray(rv) ? rv : rv.toArray?.();
    expect(arr).toEqual([1, 2]);
  });

  it('кэш индексных присваиваний не протекает через алиас', () => {
    const out = recalculateAll([
      block('b1', 'program', 'A[1] := 1\nB := A\nA[2] := 2\n[length(B), length(A)]'),
    ]);
    const rv = out.blocks.b1?.resultValue as { toArray?: () => unknown } | unknown[];
    const arr = Array.isArray(rv) ? rv : rv.toArray?.();
    expect(arr).toEqual([1, 2]);
  });
  it('индексное присваивание в вектор-столбец пишет элемент, а не строку', () => {
    const out = recalculateAll([
      block('b1', 'math', 'A := [1; 2; 3]'),
      block('b2', 'program', 'A[2] := 20\nA', { exportName: 'A' }),
      block('b3', 'math', 'A[1] ='),
      block('b4', 'math', 'A[2] ='),
      block('b5', 'math', 'A[3] ='),
    ]);
    expect(out.blocks.b3?.resultStr).toBe('1');
    expect(out.blocks.b4?.resultStr).toBe('20');
    expect(out.blocks.b5?.resultStr).toBe('3');
  });

  it('незаданные элементы вектора инициализируются нулём', () => {
    const out = recalculateAll([
      block('b1', 'program', 'v[3] := 7\nv', { exportName: 'v' }),
      block('b2', 'math', 'v[1] ='),
      block('b3', 'math', 'v[2] ='),
      block('b4', 'math', 'v[3] ='),
    ]);
    expect(out.blocks.b1?.error).toBeNull();
    expect(out.blocks.b2?.resultStr).toBe('0');
    expect(out.blocks.b3?.resultStr).toBe('0');
    expect(out.blocks.b4?.resultStr).toBe('7');
  });

  it('rows/cols и цикл по строкам', () => {
    const out = recalculateAll([
      block('b1', 'math', 'M := [1, 2; 3, 4]'),
      block('b2', 'math', 'rows(M) ='),
      block('b3', 'math', 'cols(M) ='),
      block(
        'b4',
        'program',
        'acc := 0\nfor r in 1..rows(M)\n  acc := acc + M[r][1]\nend\nacc',
      ),
    ]);
    expect(out.blocks.b2?.error).toBeNull();
    expect(out.blocks.b2?.resultStr).toBe('2');
    expect(out.blocks.b3?.resultStr).toBe('2');
    expect(out.blocks.b4?.error).toBeNull();
    expect(out.blocks.b4?.resultStr).toBe('4');
  });
});
