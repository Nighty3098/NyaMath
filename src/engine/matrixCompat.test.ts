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

describe('Mathcad matrix compat', () => {
  it('augment: вектор-столбец + вектор → 4×2', () => {
    const out = recalculateAll([
      block('b1', 0, 'A := [1; 2; 3; 4]'),
      block('b2', 60, 'B := [5, 6, 7, 8]'),
      block('b3', 120, 'augment(A, B) ='),
    ]);
    expect(out.blocks.b3?.error).toBeNull();
    const m = out.blocks.b3?.resultValue as { size: () => number[] };
    expect(m.size()).toEqual([4, 2]);
  });

  it('stack: два вектора кладутся столбцом', () => {
    const out = recalculateAll([
      block('b1', 0, 'stack([1, 2], [3, 4]) ='),
    ]);
    expect(out.blocks.b1?.error).toBeNull();
    const m = out.blocks.b1?.resultValue as { size: () => number[] };
    expect(m.size()).toEqual([4, 1]);
  });
});
