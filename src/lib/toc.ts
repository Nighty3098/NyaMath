/**
 * lib/toc — оглавление листа и перекрёстные ссылки.
 *
 * Заголовок — text-блок, начинающийся с `#`, `##` или `###` (можно после `//`).
 * Оглавление — text-блок `[[toc]]`: он разворачивается в нумерованный список
 * заголовков с переходом к блоку. Ссылки в тексте: `[[#Название]]`,
 * `[[@blockId]]` или с подписью `[[#Название|см. раздел]]`. Экспорт отчётов
 * разворачивает и оглавление, и ссылки в обычный текст.
 */
import type { MathBlockData } from '../engine/dependencies';

export interface OutlineEntry {
  id: string;
  /** 1..3 */
  level: number;
  title: string;
  /** Иерархический номер: 1, 1.2, 1.2.3 */
  number: string;
}

/** Заголовок из text-блока: `# ...`, `## ...`, `### ...` (опционально после `//`). */
export function headingOf(raw: string): { level: number; title: string } | null {
  const first = raw.split('\n')[0] ?? '';
  const m = /^\s*(?:\/\/\s*)?(#{1,3})\s+(.+?)\s*$/.exec(first);
  if (!m) return null;
  const title = m[2]!.replace(/\s+#+\s*$/, '').trim();
  if (!title) return null;
  return { level: m[1]!.length, title };
}

/** Text-блок-оглавление: `[[toc]]` (регистр не важен, можно после `//`). */
export function isTocText(raw: string): boolean {
  return /^\s*(?:\/\/\s*)?\[\[\s*toc\s*\]\]\s*$/i.test(raw);
}

/** Заголовки листа в порядке чтения (сверху вниз, при равном y — слева направо). */
export function buildOutline(blocks: Record<string, MathBlockData>): OutlineEntry[] {
  const list = Object.values(blocks)
    .filter((b) => b.kind === 'text')
    .sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  const counters = [0, 0, 0];
  const out: OutlineEntry[] = [];
  for (const b of list) {
    const h = headingOf(b.rawInput);
    if (!h) continue;
    const i = h.level - 1;
    counters[i]!++;
    for (let k = i + 1; k < counters.length; k++) counters[k] = 0;
    const parts = counters.slice(0, h.level);
    // первый заголовок может быть 2-го уровня: ведущие нули не показываем
    while (parts.length > 1 && parts[0] === 0) parts.shift();
    out.push({ id: b.id, level: h.level, title: h.title, number: parts.join('.') });
  }
  return out;
}

export type RefPart =
  | { type: 'text'; text: string }
  | { type: 'ref'; target: string; alias?: string; raw: string };

/** Разбить текст на обычные куски и ссылки `[[...]]`. */
export function splitRefs(text: string): RefPart[] {
  const out: RefPart[] = [];
  const re = /\[\[([^\]]+)\]\]/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) });
    const inner = m[1]!.trim();
    const [target, ...aliasParts] = inner.split('|');
    const alias = aliasParts.join('|').trim() || undefined;
    out.push({ type: 'ref', target: (target ?? '').trim(), alias, raw: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

/**
 * Найти цель ссылки: `@id` — по id, `#Title` — по заголовку, без префикса —
 * сначала id, потом заголовок. Заголовок: точное совпадение без регистра,
 * затем начало строки (чтобы `[[#Вве]]` не был неоднозначным).
 */
export function resolveRef(outline: OutlineEntry[], target: string): OutlineEntry | null {
  const raw = target.trim();
  if (!raw) return null;
  const byId = (id: string): OutlineEntry | null => outline.find((e) => e.id === id) ?? null;
  const byTitle = (title: string): OutlineEntry | null => {
    const q = title.trim().toLowerCase();
    if (!q) return null;
    return (
      outline.find((e) => e.title.toLowerCase() === q) ??
      outline.find((e) => e.title.toLowerCase().startsWith(q)) ??
      null
    );
  };
  if (raw.startsWith('@')) return byId(raw.slice(1));
  if (raw.startsWith('#')) return byTitle(raw.slice(1));
  return byId(raw) ?? byTitle(raw);
}

/** Подпись ссылки: псевдоним, иначе «§номер заголовок», иначе исходный текст. */
export function refLabel(
  target: string,
  alias: string | undefined,
  entry: OutlineEntry | null,
): string {
  if (alias) return alias;
  if (entry) return `§${entry.number} ${entry.title}`;
  return `[[${target}]]`;
}

/** Развернуть ссылки в тексте (для Markdown/LaTeX/Word-отчёта). */
export function renderRefText(text: string, outline: OutlineEntry[]): string {
  return splitRefs(text)
    .map((p) =>
      p.type === 'text'
        ? p.text
        : refLabel(p.target, p.alias, resolveRef(outline, p.target)),
    )
    .join('');
}

/** Строки оглавления для отчёта: `1.2 Название`. */
export function tocLines(outline: OutlineEntry[]): string[] {
  return outline.map((e) => `${e.number} ${e.title}`);
}
