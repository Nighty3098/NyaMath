/**
 * Оконная виртуализация палитры по префиксным offsets (offsets.length = rows + 1).
 * Чистая математика без DOM: строки разной высоты, поэтому границы окна ищутся
 * бинарным поиском по накопленным смещениям, а не делением на фиксированную высоту.
 */
export interface PaletteWindow {
  /** Первая видимая (с учётом overscan) строка. */
  start: number;
  /** Первая строка после окна (исключающий конец). */
  end: number;
  /** Высота-распорка над окном. */
  topSpacer: number;
  /** Высота-распорка под окном. */
  bottomSpacer: number;
  /** Ограниченный сверху прокруткой позиции (для sticky-заголовка). */
  scrollTop: number;
}

/** Первая строка, нижняя граница которой > y (offsets по возрастанию). */
export function firstRowBelow(offsets: readonly number[], y: number): number {
  const rowCount = Math.max(0, offsets.length - 1);
  let lo = 0;
  let hi = rowCount;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Первая строка, верхняя граница которой >= y (исключающий конец окна). */
export function firstRowAtOrBelow(offsets: readonly number[], y: number, rowCount: number): number {
  let lo = 0;
  let hi = rowCount;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] < y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Окно строк для текущей прокрутки. Высота вьюпорта не меньше 1px, чтобы
 * на скрытой/нулевой панели всё равно смонтировать стартовые строки.
 */
export function paletteWindow(
  offsets: readonly number[],
  scrollTop: number,
  viewportH: number,
  overscan: number,
): PaletteWindow {
  const rowCount = Math.max(0, offsets.length - 1);
  const total = offsets[rowCount] ?? 0;
  const h = Math.max(1, viewportH);
  const maxScroll = Math.max(0, total - h);
  const st = Math.min(Math.max(0, scrollTop), maxScroll);
  const start = Math.min(rowCount, firstRowBelow(offsets, Math.max(0, st - overscan)));
  const end = Math.max(
    start,
    Math.min(rowCount, firstRowAtOrBelow(offsets, st + h + overscan, rowCount)),
  );
  return {
    start,
    end,
    topSpacer: offsets[start] ?? 0,
    bottomSpacer: Math.max(0, total - (offsets[end] ?? total)),
    scrollTop: st,
  };
}
