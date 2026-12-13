import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../engine/dependencies';
import { formModel } from './inputForm';

function block(id: string, y: number, patch: Partial<MathBlockData> = {}): MathBlockData {
  return {
    id,
    x: 80,
    y,
    rawInput: '',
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
    ...patch,
  };
}

describe('inputForm: модель', () => {
  it('слайдеры и числовые присваивания попадают во входы', () => {
    const { inputs } = formModel({
      a: block('a', 0, { rawInput: 'L := 10', definedVar: 'L', resultStr: '10' }),
      b: block('b', 60, { rawInput: 'f := 2.5e9 Hz', definedVar: 'f', resultStr: '2.5e9 Hz' }),
      c: block('c', 120, {
        kind: 'slider',
        sliderVar: 'k',
        sliderVal: 3,
        sliderMin: 0,
        sliderMax: 10,
      }),
    });
    expect(inputs.map((x) => [x.name, x.value, x.unit])).toEqual([
      ['L', 10, ''],
      ['f', 2.5e9, 'Hz'],
      ['k', 3, ''],
    ]);
  });

  it('выражения, функции, матрицы и константы — не входы', () => {
    const { inputs } = formModel({
      a: block('a', 0, { rawInput: 'x := y + 1', definedVar: 'x' }),
      b: block('b', 60, { rawInput: 'g(t) := t^2', definedVar: 'g' }),
      c: block('c', 120, { rawInput: 'M := [1, 2; 3, 4]', definedVar: 'M' }),
      d: block('d', 180, { rawInput: 'pi := 3.14', definedVar: 'pi' }),
      e: block('e', 240, { rawInput: 'z := 5 + 1', definedVar: 'z' }),
    });
    expect(inputs).toEqual([]);
  });

  it('выходы: результаты, кроме входов; дубли по имени схлопываются', () => {
    const { inputs, outputs } = formModel({
      a: block('a', 0, { rawInput: 'L := 10', definedVar: 'L', resultStr: '10' }),
      b: block('b', 60, {
        rawInput: 'S := L^2',
        definedVar: 'S',
        resultStr: '100',
      }),
      c: block('c', 120, { rawInput: 'S =', isOutput: true, resultStr: '100' }),
      d: block('d', 180, {
        rawInput: 'y := sin(1)',
        definedVar: 'y',
        resultStr: '0.841',
      }),
    });
    expect(inputs.map((x) => x.name)).toEqual(['L']);
    expect(outputs.map((x) => [x.label, x.value])).toEqual([
      ['S', '100'],
      ['y', '0.841'],
    ]);
  });

  it('отключённые блоки не попадают ни туда, ни туда', () => {
    const { inputs, outputs } = formModel({
      a: block('a', 0, {
        rawInput: 'L := 10',
        definedVar: 'L',
        resultStr: '10',
        disabled: true,
      }),
      b: block('b', 60, { rawInput: 'x =', isOutput: true, resultStr: '1', disabled: true }),
    });
    expect(inputs).toEqual([]);
    expect(outputs).toEqual([]);
  });
});
