import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../engine/dependencies';
import {
  plotBlockPatch,
  plotBlockToCode,
  plot3dBlockToCode,
  contourBlockToCode,
  programBlockToCode,
} from './plotCode';

let n = 0;
function plotBlock(patch: Partial<MathBlockData> = {}): MathBlockData {
  return {
    id: `pc${n++}`,
    x: 80,
    y: 60,
    rawInput: 'plot',
    displayLatex: '',
    resultStr: '',
    resultLatex: '',
    resultValue: null,
    error: null,
    dependencies: [],
    definedVar: null,
    isOutput: false,
    kind: 'plot',
    plotPreview: null,
    plotFn: 'sin(x); cos(x/2)',
    plotXmin: -10,
    plotXmax: 10,
    ...patch,
  };
}

/** Show Code: настройки графика текстом 1:1 + патч дублирования. */
describe('plotCode', () => {
  it('код содержит выражение, диапазон и опции', () => {
    const code = plotBlockToCode(
      plotBlock({
        plotTitle: 'Demo',
        plotXLabel: 't',
        plotXUnit: 's',
        plotErr: '0.1',
      }),
    );
    expect(code).toContain('expression: sin(x); cos(x/2)');
    expect(code).toContain('x: [-10, 10]');
    expect(code).toContain('projection: xy | trace: line | logx: off');
    expect(code).toContain('grid: on | legend: on');
    expect(code).toContain('title: Demo');
    expect(code).toContain('xlabel: t [s]');
    expect(code).toContain('0.1');
  });

  it('polar/bar/logx отражаются в коде', () => {
    const code = plotBlockToCode(
      plotBlock({
        plotProj: 'polar',
        plotTrace: 'bar',
        plotLogx: true,
        plotGrid: false,
      }),
    );
    expect(code).toContain('projection: polar | trace: bar | logx: on');
    expect(code).toContain('grid: off');
  });

  it('пустое выражение падает в sin(x)', () => {
    expect(plotBlockToCode(plotBlock({ plotFn: '   ' }))).toContain('expression: sin(x)');
  });

  it('en-вариант без русского', () => {
    const code = plotBlockToCode(plotBlock(), 'en');
    expect(code).toContain('// NyaMath plot: paste');
    expect(code).not.toContain('вставь');
  });

  it('plotBlockPatch: только заполненные поля', () => {
    const p = plotBlockPatch(plotBlock({ plotTitle: 'T', w: 500 }));
    expect(p.plotFn).toBe('sin(x); cos(x/2)');
    expect(p.plotTitle).toBe('T');
    expect(p.w).toBe(500);
    expect(p.plotErr).toBeUndefined();
    expect(p.plotYmin).toBeUndefined();
  });

  it('y2 и paper отражаются в коде и патче', () => {
    const b = plotBlock({ plotY2Fn: '0.001*sin(x)', plotY2Label: 'psi', plotPaper: true });
    const code = plotBlockToCode(b);
    expect(code).toContain('y2: 0.001*sin(x) (psi)');
    expect(code).toContain('paper');
    const p = plotBlockPatch(b);
    expect(p.plotY2Fn).toBe('0.001*sin(x)');
    expect(p.plotY2Label).toBe('psi');
    expect(p.plotPaper).toBe(true);
  });
});

describe('blockCode: 3D / contour / program', () => {
  it('3D: выражение, диапазоны, режим, разрешение, каркас', () => {
    const code = plot3dBlockToCode(
      plotBlock({
        kind: 'plot3d',
        plotXmin: -1,
        plotXmax: 1,
        plotYmin: -2,
        plotYmax: 2,
        plotMode: 'surface',
        plotResolution: 64,
        plotWireframe: true,
      }),
    );
    expect(code).toContain('expression: sin(x); cos(x/2)');
    expect(code).toContain('x: [-1, 1]');
    expect(code).toContain('y: [-2, 2]');
    expect(code).toContain('mode: surface | resolution: 64 | wireframe: on');
  });

  it('contour: диапазоны, разрешение, сетка и заголовок', () => {
    const code = contourBlockToCode(
      plotBlock({ kind: 'contour', plotGrid: false, plotTitle: 'Поле', plotResolution: 32 }),
    );
    expect(code).toContain('resolution: 32 | grid: off');
    expect(code).toContain('title: Поле');
  });

  it('program: сигнатура экспорта, исходник и результат', () => {
    const code = programBlockToCode(
      plotBlock({
        kind: 'program',
        rawInput: 'x := 2\nx^3',
        exportName: 'cube',
        programParams: ['x'],
        resultStr: '8',
      }),
    );
    expect(code).toContain('cube(x) :=');
    expect(code).toContain('x := 2\nx^3');
    expect(code).toContain('результат: 8');
  });

  it('program без exportName подсказывает про локальный результат', () => {
    const code = programBlockToCode(plotBlock({ kind: 'program', rawInput: '1+1' }), 'en');
    expect(code).toContain('no exportName');
  });
});
