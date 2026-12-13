import { describe, expect, it } from 'vitest';
import { formatTick, logTicks, niceTicks } from './plotTicks';

describe('formatTick', () => {
  it('дефолт = старое поведение Plot/Contour', () => {
    expect(formatTick(0)).toBe('0');
    expect(formatTick(2.5)).toBe('2.5');
    expect(formatTick(1500)).toBe((1500).toExponential(0));
    expect(formatTick(0.001)).toBe((0.001).toExponential(0));
  });

  it('опции Plot3d (exp 1 знак) и Sim (пороги 10000/0.001)', () => {
    expect(formatTick(1500, { expDigits: 1 })).toBe((1500).toExponential(1));
    expect(formatTick(5000, { hi: 10000, lo: 0.001 })).toBe('5000');
    expect(formatTick(5000)).toBe((5000).toExponential(0));
    expect(formatTick(NaN)).toBe('—');
  });
});

describe('niceTicks / logTicks', () => {
  it('красивые тики покрывают диапазон', () => {
    const ts = niceTicks(0, 100);
    expect(ts[0]).toBeLessThanOrEqual(0);
    expect(ts[ts.length - 1]).toBeGreaterThanOrEqual(100);
    expect(niceTicks(5, 5)).toEqual([5]);
  });

  it('симметричная ось: ноль ровно 0, без накопленного дрейфа', () => {
    const ts = niceTicks(-1e-10, 1e-10);
    expect(ts).toContain(0);
    expect(ts.some((v) => v !== 0 && Math.abs(v) < 1e-12)).toBe(false);
    expect(ts.map((v) => formatTick(v))).toContain('0');
  });

  it('логарифмические тики 1-2-5', () => {
    expect(logTicks(1, 100)).toContain(50);
    expect(logTicks(1, 100)).toContain(1);
  });
});
