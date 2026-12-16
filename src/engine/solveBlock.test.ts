import { describe, expect, it } from 'vitest';
import { blockDefs, recalculateAll, type MathBlockData } from './dependencies';
import { parseSolveBlock } from './solveBlock';
import { collectDefLines } from './workerProtocol';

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

function sheet(lines: string[]) {
  return recalculateAll(lines.map((raw, k) => block(`b${k}`, k * 64, raw)));
}

/** Прелюдия отдельными блоками + один многострочный solve-блок. */
function solveSheet(prelude: string[], solve: string) {
  return sheet([...prelude, solve]);
}

describe('solve blocks: разбор', () => {
  it('Find с ограничениями', () => {
    const pb = parseSolveBlock('Given\nx^2 + y^2 = 4\nx - y = 1\nFind(x, y)');
    expect(pb).toMatchObject({ kind: 'find', vars: ['x', 'y'] });
    expect(pb?.constraints).toHaveLength(2);
  });

  it('Minimize: цель и переменные', () => {
    const pb = parseSolveBlock('Given\nx + y = 3\nMinimize(x^2 + y^2, x, y)');
    expect(pb).toMatchObject({ kind: 'minimize', objective: 'x^2 + y^2', vars: ['x', 'y'] });
  });

  it('Odesolve с присваиванием', () => {
    const pb = parseSolveBlock("Given\ny' = 1\ny(0) = 1\ny := Odesolve(t, 5)");
    expect(pb).toMatchObject({ kind: 'odesolve', vars: ['y'], odeVar: 't', odeEnd: '5' });
  });

  it('обычная формула → null', () => {
    expect(parseSolveBlock('x := 5')).toBeNull();
    expect(parseSolveBlock('Givenness := 1')).toBeNull();
  });
});

describe('solve blocks: расчёт', () => {
  it('Find решает систему', () => {
    const res = solveSheet(['x := 1', 'y := 1'], 'Given\nx^2 + y^2 = 4\nx - y = 1\nFind(x, y)');
    const x = res.scope.x as number;
    const y = res.scope.y as number;
    console.log('FD', res.blocks['b2']?.error, res.blocks['b2']?.resultStr, x, y);
    expect(x - y).toBeCloseTo(1, 6);
    expect(x * x + y * y).toBeCloseTo(4, 6);
  });

  it('Minimize находит минимум', () => {
    const res = solveSheet(['x := 0', 'y := 0'], 'Given\nMinimize((x - 2)^2 + (y + 1)^2, x, y)');
    console.log(
      'MD',
      res.blocks['b2']?.error,
      res.blocks['b2']?.resultStr,
      res.scope.x,
      res.scope.y,
    );
    expect(res.scope.x as number).toBeCloseTo(2, 3);
    expect(res.scope.y as number).toBeCloseTo(-1, 3);
  });

  it('неравенства как ограничения', () => {
    const res = solveSheet(
      ['x := 0', 'y := 0'],
      'Given\nx + y <= 2\nx >= 1\ny >= 1\nMinimize(x + y, x, y)',
    );
    const x = res.scope.x as number;
    const y = res.scope.y as number;
    expect(x).toBeGreaterThanOrEqual(1 - 1e-6);
    expect(y).toBeGreaterThanOrEqual(1 - 1e-6);
    expect(x + y).toBeLessThanOrEqual(2 + 1e-6);
  });

  it('solve-блок определяет все переменные для порядка блоков', () => {
    const b = block('s', 0, 'Given\nx + y = 3\nFind(x, y)');
    expect(blockDefs(b)).toEqual(['x', 'y']);
  });

  it("Odesolve решает y' = -y: таблица и функция", () => {
    const res = solveSheet([], "Given\ny'(t) = -y(t)\ny(0) = 1\ny := Odesolve(t, 1, 200)");
    const rows = (res.scope.yTable as { toArray: () => number[][] }).toArray();
    expect(rows).toHaveLength(201);
    expect(rows[rows.length - 1]![1] as number).toBeCloseTo(Math.exp(-1), 3);
    const fn = res.scope.y as (x: number) => number;
    expect(fn(1)).toBeCloseTo(Math.exp(-1), 2);
  });

  it('Odesolve-функция доступна следующим блокам', () => {
    const out = recalculateAll([
      block('s', 0, "Given\ny'(t) = -y(t)\ny(0) = 1\ny := Odesolve(t, 1, 200)"),
      block('o', 64, 'y(1) ='),
    ]);
    expect(Number(out.blocks.o?.resultStr)).toBeCloseTo(Math.exp(-1), 3);
  });

  it('Odesolve решает систему', () => {
    const res = solveSheet(
      [],
      "Given\nx'(t) = -y(t)\ny'(t) = x(t)\nx(0) = 1\ny(0) = 0\nsol := Odesolve(t, 1, 400)",
    );
    const rows = (res.scope.solTable as { toArray: () => number[][] }).toArray();
    const last = rows[rows.length - 1]!;
    expect(last[1] as number).toBeCloseTo(Math.cos(1), 2);
    expect(last[2] as number).toBeCloseTo(Math.sin(1), 2);
  });

  it('Odesolve отклоняет уравнения выше первого порядка', () => {
    const res = solveSheet([], "Given\ny''(t) = -y(t)\ny(0) = 1\ny := Odesolve(t, 1)");
    expect(res.blocks.b0?.error).toContain('порядок');
  });

  it('collectDefLines восстанавливает функцию Odesolve на главном потоке', () => {
    const lines = collectDefLines([
      block('s', 0, "Given\ny'(t) = -y(t)\ny(0) = 1\ny := Odesolve(t, 1, 100)"),
    ]);
    expect(lines).toContain('y(t) := linterp(t, __odeT_y, __odeV_y)');
  });

  it('solve-блок с units: результат в исходных единицах', () => {
    const res = solveSheet(['x := 1 m', 'y := 1 m'], 'Given\nx + y = 3 m\nx - y = 1 m\nFind(x, y)');
    const x = res.scope.x as { toNumber: (u?: string) => number; formatUnits: () => string };
    const y = res.scope.y as { toNumber: (u?: string) => number };
    expect(x.formatUnits()).toBe('m');
    expect(x.toNumber('m')).toBeCloseTo(2, 6);
    expect(y.toNumber('m')).toBeCloseTo(1, 6);
  });

  it('solve-блок с units: 100 cm не превращается в 1 cm', () => {
    const res = solveSheet(['x := 100 cm'], 'Given\nx = 1 m\nFind(x)');
    const x = res.scope.x as { toNumber: (u?: string) => number; formatUnits: () => string };
    expect(x.formatUnits()).toBe('cm');
    expect(x.toNumber('cm')).toBeCloseTo(100, 6);
  });
});
