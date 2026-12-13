/**
 * lib/plotWindow — привязка индексов векторной серии к текущему окну X.
 *
 * Векторный график рисует элементы массива по индексу. Если индексы не
 * зависят от xmin/xmax, панорама и зум двигают только сетку. Эта функция
 * раскладывает индексы в окно, поэтому кривая и оси двигаются вместе.
 */
export function indexToWindow(
  index: number,
  first: number,
  last: number,
  xmin: number,
  xmax: number,
): number {
  if (!(last > first)) return xmin;
  return xmin + ((index - first) / (last - first)) * (xmax - xmin);
}
