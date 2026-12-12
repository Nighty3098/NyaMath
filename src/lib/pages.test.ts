import { describe, expect, it } from 'vitest';
import {
  A4_PAGE_HEIGHT,
  A4_PAGE_WIDTH,
  PAGE_GAP,
  contentBounds,
  pageGridSize,
  pagesForBounds,
  visiblePages,
} from './pages';

describe('pages: габариты и сетка', () => {
  it('пустой лист → минимум одна страница A4', () => {
    expect(contentBounds([])).toEqual({ maxX: A4_PAGE_WIDTH, maxY: A4_PAGE_HEIGHT });
    expect(pagesForBounds(contentBounds([])).pages).toHaveLength(1);
  });

  it('блоки расширяют габариты вправо/вниз', () => {
    const b = contentBounds([{ x: 100, y: 200, w: 800, h: 600 }]);
    expect(b.maxX).toBe(900);
    // минимум один лист A4: 800 меньше высоты страницы
    expect(b.maxY).toBe(A4_PAGE_HEIGHT);
  });

  it('ширина/высота по умолчанию, если размер не задан', () => {
    const b = contentBounds([{ x: 0, y: 0 }]);
    // 640/160 меньше листа, поэтому действует минимум страницы
    expect(b.maxX).toBe(A4_PAGE_WIDTH);
    expect(b.maxY).toBe(A4_PAGE_HEIGHT);
    const wide = contentBounds([{ x: 0, y: 0, w: 700, h: 200 }]);
    expect(wide.maxY).toBe(A4_PAGE_HEIGHT);
  });

  it('вторая колонка начинается после зазора', () => {
    const step = A4_PAGE_WIDTH + PAGE_GAP;
    expect(pageGridSize({ maxX: A4_PAGE_WIDTH, maxY: 1 })).toEqual({ cols: 1, rows: 1 });
    expect(pageGridSize({ maxX: step + 1, maxY: 1 })).toEqual({ cols: 2, rows: 1 });
    expect(pageGridSize({ maxX: 1, maxY: A4_PAGE_HEIGHT + PAGE_GAP + 1 })).toEqual({
      cols: 1,
      rows: 2,
    });
  });

  it('нумерация слева направо, сверху вниз', () => {
    const grid = pagesForBounds({ maxX: (A4_PAGE_WIDTH + PAGE_GAP) * 2 + 1, maxY: 10 });
    expect(grid.cols).toBe(3);
    expect(grid.pages.map((p) => p.number)).toEqual([1, 2, 3]);
    expect(grid.pages[1]!.x).toBe(A4_PAGE_WIDTH + PAGE_GAP);
  });
});

describe('pages: видимость', () => {
  const pages = pagesForBounds({ maxX: 3000, maxY: 3000 }).pages;

  it('фильтрует листы вне вьюпорта', () => {
    const vis = visiblePages(pages, { x: 0, y: 0, w: 800, h: 800 });
    expect(vis.map((p) => p.number)).toEqual([1]);
  });

  it('overscan подхватывает соседний лист', () => {
    const vis = visiblePages(pages, { x: 0, y: 0, w: 900, h: 900 }, 400);
    expect(vis.map((p) => p.number)).toContain(2);
  });

  it('пустой вьюпорт далеко справа → пусто', () => {
    expect(visiblePages(pages, { x: 100_000, y: 0, w: 100, h: 100 })).toEqual([]);
  });
});
