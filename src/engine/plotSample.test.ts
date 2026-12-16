import { describe, expect, it } from 'vitest';
import { samplePlotBlock } from './plotSample';
import { createBaseScope, math } from './mathEngine';

describe('samplePlotBlock: комплексные значения', () => {
  it('строит модуль, а не вещественную часть', () => {
    const scope = createBaseScope();
    scope.v = math.matrix([math.complex(3, 4), math.complex(0, 2)]);
    const s = samplePlotBlock('v[1 + floor(x * (length(v) - 1))]', scope, 0, 1, 5);
    const ys = (s?.series[0]?.ys ?? []).filter((y): y is number => typeof y === 'number');
    expect(Math.max(...ys)).toBeCloseTo(5, 10);
    expect(ys.every((y) => y >= 0)).toBe(true);
  });

  it('вектор без x строится по всем элементам, а не 60 точкам', () => {
    const scope = createBaseScope();
    scope.v = math.matrix([1, 4, 9, 16]);
    const s = samplePlotBlock('v', scope, 0, 1, 10);
    expect(s?.series[0]?.indexMode).toBe(true);
    expect(s?.series[0]?.ys).toEqual([1, 4, 9, 16]);
    // неотрицательные данные: ось не уходит ниже нуля
    expect(s?.ymin).toBeGreaterThanOrEqual(0);
  });

  it('смешанные единицы в одной серии приводятся к SI', () => {
    const scope = createBaseScope();
    scope.v = [math.unit('10 cm'), math.unit('1 m')];
    const s = samplePlotBlock('v', scope, 0, 1, 10);
    const ys = (s?.series[0]?.ys ?? []).map((y) => Number(y));
    expect(ys[0]).toBeCloseTo(0.1, 12);
    expect(ys[1]).toBe(1);
    // обе точки в SI-метрах → авто-подпись оси
    expect(s?.yUnit).toBe('m');
  });
});
