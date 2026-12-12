/**
 * lib/problemList — единый список проблем и заметок листа для панели Problems.
 * Ошибки расчёта и локальные комментарии к блокам собираются в одном порядке
 * (сверху вниз по листу), чтобы панель не дублировала фильтрацию.
 */
import type { MathBlockData } from '../engine/dependencies';

export interface ProblemItem {
  id: string;
  kind: 'error' | 'note';
  /** Первая строка ввода — короткая подпись блока. */
  snippet: string;
  text: string;
}

function snippetOf(raw: string): string {
  const line = raw.split('\n')[0]?.trim() ?? '';
  return line.length > 60 ? line.slice(0, 59) + '…' : line || '…';
}

/** Ошибки и заметки в порядке чтения листа. */
export function collectProblems(blocks: Record<string, MathBlockData>): {
  errors: ProblemItem[];
  notes: ProblemItem[];
} {
  const list = Object.values(blocks).sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  const errors: ProblemItem[] = [];
  const notes: ProblemItem[] = [];
  for (const b of list) {
    if (b.error) {
      errors.push({ id: b.id, kind: 'error', snippet: snippetOf(b.rawInput), text: b.error });
    }
    const comment = (b.comment ?? '').trim();
    if (comment) {
      notes.push({ id: b.id, kind: 'note', snippet: snippetOf(b.rawInput), text: comment });
    }
  }
  return { errors, notes };
}
