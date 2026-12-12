/**
 * lib/pages — сетка страниц A4 для режима «Страницы» на бесконечном холсте.
 *
 * Холст остаётся свободным (Draft), но поверх него рисуются листы A4 с полями
 * и номерами страниц — как Page View в Mathcad. Содержимое не переливается
 * автоматически: страницы показывают, где закончится печатный лист, чтобы
 * блоки и отчёты было удобно раскладывать заранее.
 */

/** A4 при 96 dpi: 210×297 мм. */
export const A4_PAGE_WIDTH = 794;
export const A4_PAGE_HEIGHT = 1123;
/** Зазор между листами на холсте (мир. px). 0 — листы стыкуются вплотную. */
export const PAGE_GAP = 0;
/** Поля страницы (мир. px) — ориентир для печати. */
export const PAGE_MARGIN = 48;

export interface PageRect {
  /** Индекс в сетке: row * cols + col. */
  index: number;
  /** Номер страницы для подписи (с 1). */
  number: number;
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageGrid {
  cols: number;
  rows: number;
  pages: PageRect[];
}

export interface ContentBounds {
  maxX: number;
  maxY: number;
}

/** Минимум, который нужен от блока для оценки габаритов. */
export interface BoundsItem {
  x: number;
  y: number;
  w?: number | null;
  h?: number | null;
}

/**
 * Габариты содержимого листа: хотя бы одна страница, дальше по самому
 * правому/нижнему блоку. Ширина/высота по умолчанию те же, что у Canvas
 * при центрировании (640) и у типового блока (160).
 */
export function contentBounds(items: BoundsItem[]): ContentBounds {
  let maxX = A4_PAGE_WIDTH;
  let maxY = A4_PAGE_HEIGHT;
  for (const b of items) {
    maxX = Math.max(maxX, b.x + (b.w ?? 640));
    maxY = Math.max(maxY, b.y + (b.h ?? 160));
  }
  return { maxX, maxY };
}

/** Сколько колонок/строк листов покрывают габариты (сетка от 0,0). */
export function pageGridSize(bounds: ContentBounds): { cols: number; rows: number } {
  const stepX = A4_PAGE_WIDTH + PAGE_GAP;
  const stepY = A4_PAGE_HEIGHT + PAGE_GAP;
  // Содержимое ровно на границе листа ещё влезает: -1 перед делением.
  const cols = Math.max(1, Math.floor(Math.max(0, bounds.maxX - 1) / stepX) + 1);
  const rows = Math.max(1, Math.floor(Math.max(0, bounds.maxY - 1) / stepY) + 1);
  return { cols, rows };
}

/** Полная сетка листов с номерами. */
export function pagesForBounds(bounds: ContentBounds): PageGrid {
  const { cols, rows } = pageGridSize(bounds);
  const stepX = A4_PAGE_WIDTH + PAGE_GAP;
  const stepY = A4_PAGE_HEIGHT + PAGE_GAP;
  const pages: PageRect[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const index = row * cols + col;
      pages.push({
        index,
        number: index + 1,
        col,
        row,
        x: col * stepX,
        y: row * stepY,
        w: A4_PAGE_WIDTH,
        h: A4_PAGE_HEIGHT,
      });
    }
  }
  return { cols, rows, pages };
}

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Листы, покрывающие видимую область (сетка A4 без границ). В отличие от
 * pagesForBounds не зависит от содержимого: панорама в любую сторону рисует
 * новые листы. Номера есть только у листов правее/ниже начала координат
 * (строка 0, колонка 0 = страница 1), ширина нумерации задаётся colsForNumbering.
 */
export function pagesInView(view: ViewRect, colsForNumbering = 1, overscan = 0): PageRect[] {
  const stepX = A4_PAGE_WIDTH + PAGE_GAP;
  const stepY = A4_PAGE_HEIGHT + PAGE_GAP;
  const x0 = view.x - overscan;
  const y0 = view.y - overscan;
  const x1 = view.x + Math.max(1, view.w) + overscan;
  const y1 = view.y + Math.max(1, view.h) + overscan;
  const col0 = Math.floor(x0 / stepX);
  const col1 = Math.floor((x1 - 1) / stepX);
  const row0 = Math.floor(y0 / stepY);
  const row1 = Math.floor((y1 - 1) / stepY);
  const cols = Math.max(1, Math.floor(colsForNumbering) || 1);
  const out: PageRect[] = [];
  for (let row = row0; row <= row1; row++) {
    for (let col = col0; col <= col1; col++) {
      const numbered = row >= 0 && col >= 0;
      const index = numbered ? row * cols + col : -1;
      out.push({
        col,
        row,
        index,
        number: numbered ? index + 1 : 0,
        x: col * stepX,
        y: row * stepY,
        w: A4_PAGE_WIDTH,
        h: A4_PAGE_HEIGHT,
      });
    }
  }
  return out;
}

/** Только листы, пересекающие видимую область (+запас на полстраницы). */
export function visiblePages(pages: PageRect[], view: ViewRect, overscan = 0): PageRect[] {
  const x0 = view.x - overscan;
  const y0 = view.y - overscan;
  const x1 = view.x + view.w + overscan;
  const y1 = view.y + view.h + overscan;
  return pages.filter((p) => p.x < x1 && p.x + p.w > x0 && p.y < y1 && p.y + p.h > y0);
}
