import { afterEach, describe, expect, it } from 'vitest';
import { createBaseScope, evaluateLine, mcIndex, setOrigin } from './mathEngine';

function calc(expr: string, prelude: string[] = []): unknown {
  const scope = createBaseScope();
  for (const line of prelude) {
    const r = evaluateLine(line, scope);
    if (r.error) throw new Error(`${line}: ${r.error}`);
  }
  const r = evaluateLine(expr, scope);
  if (r.error) throw new Error(`${expr}: ${r.error}`);
  return r.value;
}

afterEach(() => setOrigin(1));

describe('Mathcad-индексация', () => {
  const col = ['A := [10; 20; 30]'];

  it('вектор-столбец: один индекс → элемент (ORIGIN=1)', () => {
    expect(calc('A[1]', col)).toBe(10);
    expect(calc('A[3]', col)).toBe(30);
  });

  it('ORIGIN=0: первый элемент по индексу 0', () => {
    setOrigin(0);
    expect(calc('A[0]', col)).toBe(10);
    expect(calc('A[2]', col)).toBe(30);
  });

  it('вектор-строка: один индекс → элемент', () => {
    expect(calc('R[2]', ['R := [5, 6, 7]'])).toBe(6);
  });

  it('общая матрица: M[i] → строка, M[i][j] и M[i, j] → элемент', () => {
    const m = ['M := [1, 2; 3, 4]'];
    expect(calc('M[2, 1]', m)).toBe(3);
    expect(calc('M[2][1]', m)).toBe(3);
    expect(calc('M[1, 2]', m)).toBe(2);
  });

  it('диапазон индексов уважает ORIGIN', () => {
    const arr = (v: unknown): unknown[] => (v as { toArray: () => unknown[] }).toArray();
    expect(arr(calc('A[2:3] =', col))).toEqual([20, 30]);
    setOrigin(0);
    expect(arr(calc('A[1:2] =', col))).toEqual([20, 30]);
  });

  it('одномерный вектор seq', () => {
    expect(calc('v[2]', ['v := seq(1, 3)'])).toBe(2);
  });

  it('вложенная индексация программы тоже работает', () => {
    const scope = createBaseScope();
    evaluateLine('A := [10; 20; 30]', scope);
    const r = evaluateLine('A[2] * 2 =', scope);
    expect(r.error).toBeNull();
    expect(r.value).toBe(40);
  });

  it('обычный JS-массив индексируется напрямую (быстрый путь)', () => {
    expect(mcIndex([[10], [20], [30]], 2)).toBe(20);
    expect(mcIndex([[10], [20], [30]], 2, 1)).toBe(20);
    expect(mcIndex([[10], [20], [30]], 4)).toBeUndefined();
    expect(mcIndex([5, 6, 7], 2)).toBe(6);
    expect(
      mcIndex(
        [
          [1, 2],
          [3, 4],
        ],
        2,
        1,
      ),
    ).toBe(3);
  });
});
