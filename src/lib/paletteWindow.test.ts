import { describe, expect, it } from 'vitest';
import { firstRowAtOrBelow, firstRowBelow, paletteWindow } from './paletteWindow';

// Пять строк высот 10, 20, 30, 10, 20: offsets 0,10,30,60,70,90.
const OFFSETS = [0, 10, 30, 60, 70, 90];

describe('paletteWindow', () => {
  it('firstRowBelow находит первую строку, перекрывающую y', () => {
    expect(firstRowBelow(OFFSETS, -5)).toBe(0);
    expect(firstRowBelow(OFFSETS, 0)).toBe(0);
    expect(firstRowBelow(OFFSETS, 9.9)).toBe(0);
    expect(firstRowBelow(OFFSETS, 10)).toBe(1);
    expect(firstRowBelow(OFFSETS, 29.9)).toBe(1);
    expect(firstRowBelow(OFFSETS, 30)).toBe(2);
    expect(firstRowBelow(OFFSETS, 60)).toBe(3);
    expect(firstRowBelow(OFFSETS, 89.9)).toBe(4);
    expect(firstRowBelow(OFFSETS, 90)).toBe(5);
    expect(firstRowBelow(OFFSETS, 1000)).toBe(5);
  });

  it('firstRowAtOrBelow находит исключающий конец окна', () => {
    expect(firstRowAtOrBelow(OFFSETS, 0, 5)).toBe(0);
    expect(firstRowAtOrBelow(OFFSETS, 1, 5)).toBe(1);
    expect(firstRowAtOrBelow(OFFSETS, 10, 5)).toBe(1);
    expect(firstRowAtOrBelow(OFFSETS, 11, 5)).toBe(2);
    expect(firstRowAtOrBelow(OFFSETS, 90, 5)).toBe(5);
    expect(firstRowAtOrBelow(OFFSETS, 1000, 5)).toBe(5);
  });

  it('возвращает всё окно без прокрутки при большом overscan', () => {
    const w = paletteWindow(OFFSETS, 0, 600, 600);
    expect(w).toEqual({ start: 0, end: 5, topSpacer: 0, bottomSpacer: 0, scrollTop: 0 });
  });

  it('ставит распорки сверху и снизу для середины списка', () => {
    const w = paletteWindow(OFFSETS, 40, 30, 10);
    // окно 30..80: первая строка с нижней границей > 30 — индекс 2 (30..60),
    // конец — первая верхняя граница >= 80 — индекс 5.
    expect(w).toEqual({ start: 2, end: 5, topSpacer: 30, bottomSpacer: 0, scrollTop: 40 });
  });

  it('ограничивает прокрутку снизу и сверху', () => {
    expect(paletteWindow(OFFSETS, -50, 30, 0)).toMatchObject({
      start: 0,
      end: 2,
      topSpacer: 0,
      scrollTop: 0,
    });
    const bottom = paletteWindow(OFFSETS, 500, 30, 0);
    // maxScroll = 90 - 30 = 60; видимая строка 3 (60..70) и 4 (70..90)
    expect(bottom).toEqual({
      start: 3,
      end: 5,
      topSpacer: 60,
      bottomSpacer: 0,
      scrollTop: 60,
    });
    expect(90 - bottom.topSpacer - bottom.bottomSpacer).toBe(30);
  });

  it('работает на пустом списке и нулевой высоте вьюпорта', () => {
    expect(paletteWindow([0], 100, 0, 600)).toEqual({
      start: 0,
      end: 0,
      topSpacer: 0,
      bottomSpacer: 0,
      scrollTop: 0,
    });
    expect(paletteWindow([], 0, 0, 100)).toEqual({
      start: 0,
      end: 0,
      topSpacer: 0,
      bottomSpacer: 0,
      scrollTop: 0,
    });
    const tiny = paletteWindow([0, 20, 40], 0, 0, 0);
    expect(tiny).toEqual({ start: 0, end: 1, topSpacer: 0, bottomSpacer: 20, scrollTop: 0 });
  });

  it('окно всегда покрывает видимую область без дыр', () => {
    for (let st = 0; st <= 80; st += 5) {
      const w = paletteWindow(OFFSETS, st, 20, 0);
      expect(w.topSpacer).toBe(OFFSETS[w.start]);
      expect(w.topSpacer + w.bottomSpacer).toBeLessThanOrEqual(90);
      // суммарная высота окна = total - распорки
      const windowHeight = 90 - w.topSpacer - w.bottomSpacer;
      expect(windowHeight).toBeGreaterThanOrEqual(20);
      expect(w.start).toBeLessThanOrEqual(w.end);
    }
  });
});
