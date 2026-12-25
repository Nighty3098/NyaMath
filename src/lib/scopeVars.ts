import { sortBlocksTopDown, type MathBlockData } from '../engine/dependencies';

export interface ScopeVar {
  name: string;
  value: string;
  hasError: boolean;
  blockId: string;
}

/**
 * Телеметрия пульта: живые переменные листа сверху-вниз.
 * Последнее определение имени побеждает (как в scope движка).
 */
export function collectScopeVars(blocks: Record<string, MathBlockData>): ScopeVar[] {
  const seen = new Map<string, ScopeVar>();
  for (const b of sortBlocksTopDown(Object.values(blocks))) {
    if (b.kind !== 'math' && b.kind !== 'program' && b.kind !== 'slider') continue;
    if (!b.definedVar) continue;
    seen.set(b.definedVar, {
      name: b.definedVar,
      value: b.error ? b.error : b.resultStr || '—',
      hasError: b.error !== null,
      blockId: b.id,
    });
  }
  return [...seen.values()];
}

/** Кэш счётчика переменных по ссылке на blocks: селекторы статусбара
 *  и бейджа палитры дёргаются на каждый setState. Порядок и значения для
 *  числа не важны — считаем уникальные definedVar без сортировки и аллокаций. */
let lastScopeBlocks: Record<string, MathBlockData> | null = null;
let lastScopeCount = 0;
export function scopeVarCount(blocks: Record<string, MathBlockData>): number {
  if (blocks === lastScopeBlocks) return lastScopeCount;
  const seen = new Set<string>();
  for (const b of Object.values(blocks)) {
    if (b.kind !== 'math' && b.kind !== 'program' && b.kind !== 'slider') continue;
    if (b.definedVar) seen.add(b.definedVar);
  }
  lastScopeBlocks = blocks;
  lastScopeCount = seen.size;
  return lastScopeCount;
}
