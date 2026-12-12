/**
 * lib/importOrder — порядок импортированных блоков по зависимостям.
 *
 * Mathcad разрешает использовать переменную до её визуального определения,
 * а NyaMath считает строго сверху вниз по `y`. Чтобы импорт не давал
 * use-before-def, блоки переставляются топологически, а `y`-слоты
 * перераспределяются между ними. Текстовые блоки (заголовки/пояснения)
 * остаются на своих местах.
 */
import type { ImportBlock } from './importDoc';
import { analyzeProgram } from '../engine/program';

export interface OrderedImport {
  items: ImportBlock[];
  /** Сколько нетекстовых блоков реально поменяло позицию. */
  reordered: number;
  /** Сколько имён зависят от цикла (порядок оставлен исходным). */
  cycles: number;
}

/** Идентификаторы вне строковых литералов. */
function identifiers(src: string): Set<string> {
  const clean = src.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  return new Set([...clean.matchAll(/[A-Za-z_]\w*/g)].map((m) => m[0]));
}

/** Имена, которые блок определяет для последующих блоков. */
export function definesOf(b: ImportBlock): Set<string> {
  const out = new Set<string>();
  if (b.kind === 'text') return out;
  for (const line of b.body.split('\n')) {
    const s = line.trim();
    const fn = /^([A-Za-z_]\w*)\s*\([^)]*\)\s*:=/.exec(s);
    if (fn) {
      out.add(fn[1] as string);
      continue;
    }
    const v = /^([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*:=/.exec(s);
    if (v) out.add(v[1] as string);
  }
  if (b.kind === 'program' && b.exportName) out.add(b.exportName);
  return out;
}

/** Имена, которые блок использует (без локальных параметров и своих определений). */
export function usesOf(b: ImportBlock): Set<string> {
  if (b.kind === 'text') return new Set();
  if (b.kind === 'program') {
    const a = analyzeProgram(b.body, new Set(b.programParams ?? []));
    return new Set(a.dependencies.filter((d) => !definesOf(b).has(d)));
  }
  const params = new Set<string>();
  for (const line of b.body.split('\n')) {
    const fn = /^[A-Za-z_]\w*\s*\(([^)]*)\)\s*:=/.exec(line.trim());
    if (fn) {
      for (const p of (fn[1] ?? '').split(',')) {
        const name = p.trim();
        if (/^[A-Za-z_]\w*$/.test(name)) params.add(name);
      }
    }
  }
  const out = identifiers(b.body);
  for (const p of params) out.delete(p);
  for (const d of definesOf(b)) out.delete(d);
  return out;
}

/**
 * Топологический порядок нетекстовых блоков + перераспределение y-слотов.
 * Текст остаётся на исходных координатах, чтобы отчёт не перемешивался.
 */
export function orderByDependencies(blocks: ImportBlock[]): OrderedImport {
  const original = [...blocks].sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  const nonText = original.filter((b) => b.kind !== 'text');
  if (nonText.length < 2) return { items: blocks, reordered: 0, cycles: 0 };

  const n = nonText.length;
  const defsBy = new Map<string, number[]>();
  nonText.forEach((b, idx) => {
    for (const name of definesOf(b)) {
      const arr = defsBy.get(name) ?? [];
      arr.push(idx);
      defsBy.set(name, arr);
    }
  });

  // deps[idx] = какие блоки должны быть посчитаны раньше
  const deps: number[][] = Array.from({ length: n }, () => []);
  const dependents: number[][] = Array.from({ length: n }, () => []);
  for (let idx = 0; idx < n; idx++) {
    const set = new Set<number>();
    for (const name of usesOf(nonText[idx] as ImportBlock)) {
      const defs = defsBy.get(name);
      if (!defs?.length) continue;
      const before = defs.filter((d) => d < idx).pop();
      const target = before ?? defs[0];
      if (target !== undefined && target !== idx) set.add(target);
    }
    deps[idx] = [...set];
    for (const d of deps[idx] as number[]) dependents[d]!.push(idx);
  }

  const indeg = deps.map((d) => d.length);
  const placed = new Set<number>();
  const order: number[] = [];
  let cycles = 0;
  while (order.length < n) {
    const ready: number[] = [];
    for (let k = 0; k < n; k++) if (!placed.has(k) && indeg[k] === 0) ready.push(k);
    let pick = ready.sort((a, b) => a - b)[0];
    if (pick === undefined) {
      // цикл: принудительно берём самый ранний оставшийся
      pick = [...Array(n).keys()].filter((k) => !placed.has(k)).sort((a, b) => a - b)[0];
      cycles++;
    }
    if (pick === undefined) break;
    placed.add(pick);
    order.push(pick);
    for (const d of dependents[pick] as number[]) indeg[d]!--;
  }

  const reordered = order.filter((v, k) => v !== k).length;
  // Даже без перестановки отдаём список в порядке чтения: раскладка снапит
  // близкие блоки на одну сетку, и порядок в массиве решает, кто окажется выше.
  if (!reordered) return { items: original, reordered: 0, cycles };

  const slots = nonText.map((b) => b.y).sort((a, b) => a - b);
  const moved = new Map<number, number>(); // исходный индекс nonText → новый y
  let prev = -Infinity;
  order.forEach((idx, k) => {
    let y = slots[k] ?? prev + 22;
    if (y <= prev) y = prev + 22;
    prev = y;
    moved.set(idx, y);
  });

  const out: ImportBlock[] = [];
  let k = 0;
  for (const b of original) {
    if (b.kind === 'text') out.push(b);
    else out.push({ ...b, y: moved.get(k++) ?? b.y });
  }
  out.sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  return { items: out, reordered, cycles };
}
