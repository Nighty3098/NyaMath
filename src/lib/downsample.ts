/**
 * lib/downsample — прореживание больших серий для отрисовки.
 *
 * min/max-конверт по бакетам: в каждом бакете сохраняются точки минимума и
 * максимума, поэтому узкие пики (спектры, импульсы) не теряются, в отличие
 * от равномерного шага. Индексы возвращаются в исходном порядке.
 */
export function decimateIndices(ys: readonly number[], maxPoints: number): number[] {
  const n = ys.length;
  const all = Array.from({ length: n }, (_, i) => i);
  if (!(maxPoints > 0) || n <= maxPoints) return all;
  const buckets = Math.max(1, Math.floor(maxPoints / 2));
  const out: number[] = [];
  const push = (i: number): void => {
    if (i >= 0 && out[out.length - 1] !== i) out.push(i);
  };
  push(0);
  for (let b = 0; b < buckets; b++) {
    const s = Math.floor((b * n) / buckets);
    const e = Math.floor(((b + 1) * n) / buckets);
    let minI = -1;
    let maxI = -1;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = s; i < e; i++) {
      const v = ys[i] as number;
      if (!Number.isFinite(v)) continue;
      if (v < minV) {
        minV = v;
        minI = i;
      }
      if (v > maxV) {
        maxV = v;
        maxI = i;
      }
    }
    if (minI < 0) continue;
    if (minI === maxI) push(minI);
    else if (minI < maxI) {
      push(minI);
      push(maxI);
    } else {
      push(maxI);
      push(minI);
    }
  }
  push(n - 1);
  return out;
}
