/**
 * lib/depArrows — связи «определение → использование» для подсветки переменной.
 *
 * Когда под курсором (или выделен блок с) переменная `x`, рисуем стрелки от
 * блока, который её определяет, к блокам, которые её используют. При нескольких
 * определениях берём ближайшее сверху (последовательная семантика листа).
 * Только чистые функции: геометрия и связи тестируются без DOM.
 */
import type { MathBlockData } from '../engine/dependencies';
import { estBlockHeight } from './viewport';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DepArrow {
  id: string;
  from: Rect;
  to: Rect;
  varName: string;
}

/** Габарит блока для стрелки: ручной размер или консервативная оценка. */
export function blockRect(b: Pick<MathBlockData, 'x' | 'y' | 'w' | 'h' | 'kind'>): Rect {
  return {
    x: b.x,
    y: b.y,
    w: b.w ?? 640,
    h: b.h ?? estBlockHeight(b as Pick<MathBlockData, 'kind' | 'h'>),
  };
}

/** Стрелки от определений переменной к её использованиям (не больше max). */
export function depArrows(
  blocks: Record<string, MathBlockData>,
  varName: string | null,
  max = 40,
): DepArrow[] {
  if (!varName) return [];
  const list = Object.values(blocks).sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  const defs = list.filter((b) => b.definedVar === varName);
  if (!defs.length) return [];
  const uses = list.filter((b) => b.dependencies.includes(varName));
  const out: DepArrow[] = [];
  for (const target of uses) {
    const before = defs.filter((d) => d.y <= target.y && d.id !== target.id);
    const src =
      (before.length ? before[before.length - 1] : undefined) ??
      defs.find((d) => d.id !== target.id) ??
      defs[0];
    if (!src || src.id === target.id) continue;
    out.push({
      id: `${src.id}->${target.id}`,
      from: blockRect(src),
      to: blockRect(target),
      varName,
    });
    if (out.length >= max) break;
  }
  return out;
}

export interface ArrowPath {
  /** SVG path для линии. */
  d: string;
  /** Конец линии (там arrowhead). */
  x2: number;
  y2: number;
  /** Середина для подписи. */
  labelX: number;
  labelY: number;
}

/** Кубическая кривая от ближайшей грани к ближайшей грани (снизу-вверх,
 *  слева-направо и обратно) с контрольными точками по нормали. */
export function arrowPath(from: Rect, to: Rect): ArrowPath {
  const fc = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const tc = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  let x1: number;
  let y1: number;
  let x2: number;
  let y2: number;
  if (to.y >= from.y + from.h) {
    x1 = fc.x;
    y1 = from.y + from.h;
    x2 = tc.x;
    y2 = to.y;
  } else if (to.y + to.h <= from.y) {
    x1 = fc.x;
    y1 = from.y;
    x2 = tc.x;
    y2 = to.y + to.h;
  } else if (to.x >= from.x + from.w) {
    x1 = from.x + from.w;
    y1 = fc.y;
    x2 = to.x;
    y2 = tc.y;
  } else if (to.x + to.w <= from.x) {
    x1 = from.x;
    y1 = fc.y;
    x2 = to.x + to.w;
    y2 = tc.y;
  } else {
    x1 = fc.x;
    y1 = fc.y;
    x2 = tc.x;
    y2 = tc.y;
  }
  const dx = x2 - x1;
  const dy = y2 - y1;
  const vertical = Math.abs(dy) >= Math.abs(dx);
  const k = Math.min(140, Math.max(30, Math.hypot(dx, dy) * 0.35));
  const sy = Math.sign(dy) || 1;
  const sx = Math.sign(dx) || 1;
  const d = vertical
    ? `M ${x1} ${y1} C ${x1} ${y1 + sy * k}, ${x2} ${y2 - sy * k}, ${x2} ${y2}`
    : `M ${x1} ${y1} C ${x1 + sx * k} ${y1}, ${x2 - sx * k} ${y2}, ${x2} ${y2}`;
  return { d, x2, y2, labelX: (x1 + x2) / 2, labelY: (y1 + y2) / 2 };
}
