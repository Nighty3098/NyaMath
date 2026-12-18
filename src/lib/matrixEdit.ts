/**
 * Структурная правка матричного литерала в строке ввода.
 *
 * Лист хранит матрицу текстом: `M := [1, 2; 3, 4]` (`;` — строки, `,` — столбцы).
 * Модуль разбирает такой литерал в сетку и собирает обратно, чтобы UI мог
 * редактировать ячейки «в скобках» и добавлять/удалять строки и столбцы,
 * не меняя ни грамматику движка, ни формат сохранения.
 */

export interface MatrixDraft {
  /** Всё до открывающей `[` (например, `M := `). */
  prefix: string;
  /** Всё после закрывающей `]` (например, `^T`). */
  suffix: string;
  /** Ячейки по строкам; строки могут быть короче (добиваются при правке). */
  rows: string[][];
}

/** Число столбцов (по самой длинной строке), минимум 1. */
export function matrixCols(m: MatrixDraft): number {
  return Math.max(1, ...m.rows.map((r) => r.length));
}

/** Разбиение по разделителю верхнего уровня: внутри (), [] не режем. */
function splitTop(s: string, sep: ',' | ';'): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === sep && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out;
}

/** Индекс закрывающей `]` для `[` в позиции open; -1 если не закрыта. */
function matchingClose(draft: string, open: number): number {
  let depth = 0;
  for (let i = open; i < draft.length; i++) {
    if (draft[i] === '[') depth++;
    else if (draft[i] === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Похоже ли на индексацию `A[i]`, `f(x)[i]`, `M[1, 2]` — а не на литерал. */
function looksLikeIndexing(prefix: string): boolean {
  const before = prefix.trimEnd();
  const last = before.at(-1);
  return last !== undefined && /[\w.)\]]/.test(last);
}

/**
 * Найти в строке матричный литерал, который стоит редактировать сеткой.
 * Пропускает индексацию (`A[1]`), строки (`[1]` без разделителей и без
 * присваивания), незакрытые скобки. Возвращает позиции крайних скобок.
 */
export function findMatrixBrackets(draft: string): { open: number; close: number } | null {
  for (let open = draft.indexOf('['); open >= 0; open = draft.indexOf('[', open + 1)) {
    const close = matchingClose(draft, open);
    if (close < 0) continue;
    const prefix = draft.slice(0, open);
    if (looksLikeIndexing(prefix)) continue;
    const content = draft.slice(open + 1, close);
    const rows = splitTop(content, ';').map((r) => splitTop(r, ','));
    const hasSep = rows.length > 1 || rows.some((r) => r.length > 1);
    const before = prefix.trimEnd();
    const assign = /[:=]$/.test(before);
    if (!hasSep && !assign && before !== '') continue;
    return { open, close };
  }
  return null;
}

/** Разобрать строку ввода в матрицу; null — если матричного литерала нет. */
export function matrixDraftFrom(draft: string): MatrixDraft | null {
  const br = findMatrixBrackets(draft);
  if (!br) return null;
  const content = draft.slice(br.open + 1, br.close);
  const rows = splitTop(content, ';').map((r) => splitTop(r, ',').map((c) => c.trim()));
  if (!rows.length) return null;
  return { prefix: draft.slice(0, br.open), suffix: draft.slice(br.close + 1), rows };
}

/** Матрица обратно в строку ввода (каноничный вид `[a, b; c, d]`). */
export function serializeMatrixDraft(m: MatrixDraft): string {
  return `${m.prefix}[${m.rows.map((r) => r.join(', ')).join('; ')}]${m.suffix}`;
}

/** Прямоугольная копия строк: недостающие ячейки заполняются fill. */
function rectRows(rows: string[][], cols: number, fill = '0'): string[][] {
  return rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? fill));
}

/** Записать ячейку; при необходимости доращивает сетку нулями. */
export function setCell(m: MatrixDraft, r: number, c: number, value: string): MatrixDraft {
  const needRows = Math.max(m.rows.length, r + 1);
  const needCols = Math.max(matrixCols(m), c + 1);
  const rows = rectRows(m.rows, needCols);
  while (rows.length < needRows) rows.push(Array<string>(needCols).fill('0'));
  rows[r]![c] = value;
  return { ...m, rows };
}

/** Вставить строку из нулей (по умолчанию в конец). */
export function addRow(m: MatrixDraft, at: number = m.rows.length): MatrixDraft {
  const cols = matrixCols(m);
  const rows = rectRows(m.rows, cols);
  const i = Math.max(0, Math.min(at, rows.length));
  rows.splice(i, 0, Array<string>(cols).fill('0'));
  return { ...m, rows };
}

/** Удалить строку; последнюю не трогаем. */
export function removeRow(m: MatrixDraft, r: number): MatrixDraft {
  if (m.rows.length <= 1) return m;
  return { ...m, rows: m.rows.filter((_, i) => i !== r) };
}

/** Вставить столбец из нулей (по умолчанию в конец). */
export function addCol(m: MatrixDraft, at: number = matrixCols(m)): MatrixDraft {
  const cols = matrixCols(m);
  const rows = rectRows(m.rows, cols).map((row) => {
    const next = row.slice();
    next.splice(Math.max(0, Math.min(at, cols)), 0, '0');
    return next;
  });
  return { ...m, rows };
}

/** Удалить столбец; последний не трогаем. */
export function removeCol(m: MatrixDraft, c: number): MatrixDraft {
  if (matrixCols(m) <= 1) return m;
  return { ...m, rows: m.rows.map((row) => row.filter((_, i) => i !== c)) };
}

/** Вклеить таблицу (например, из Excel) начиная с ячейки (r, c). */
export function pasteTable(m: MatrixDraft, r: number, c: number, cells: string[][]): MatrixDraft {
  if (!cells.length || !cells[0]!.length) return m;
  const needRows = Math.max(m.rows.length, r + cells.length);
  const needCols = Math.max(matrixCols(m), c + Math.max(...cells.map((row) => row.length)));
  const rows = rectRows(m.rows, needCols);
  while (rows.length < needRows) rows.push(Array<string>(needCols).fill('0'));
  cells.forEach((row, dr) => {
    row.forEach((value, dc) => {
      rows[r + dr]![c + dc] = value;
    });
  });
  return { ...m, rows };
}

/** Прямоугольник выделенных ячеек (включительно). */
export interface MatrixSpan {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/**
 * Удаление выделенного диапазона, как в Mathcad:
 *  - полностью выделенные строки или столбцы убираются из матрицы;
 *  - частичное выделение очищает ячейки (пустая ячейка = placeholder);
 *  - выделена вся матрица → остаётся одна пустая ячейка.
 */
export function deleteSpan(m: MatrixDraft, span: MatrixSpan): MatrixDraft {
  const rows = m.rows.length;
  const cols = matrixCols(m);
  const r0 = Math.max(0, Math.min(span.r0, span.r1));
  const r1 = Math.min(rows - 1, Math.max(span.r0, span.r1));
  const c0 = Math.max(0, Math.min(span.c0, span.c1));
  const c1 = Math.min(cols - 1, Math.max(span.c0, span.c1));
  if (r1 < r0 || c1 < c0) return m;
  const whole = r0 === 0 && r1 === rows - 1 && c0 === 0 && c1 === cols - 1;
  if (whole) return { ...m, rows: [['']] };
  if (c0 === 0 && c1 === cols - 1) {
    let next = m;
    for (let r = r1; r >= r0; r--) next = removeRow(next, r);
    return next;
  }
  if (r0 === 0 && r1 === rows - 1) {
    let next = m;
    for (let c = c1; c >= c0; c--) next = removeCol(next, c);
    return next;
  }
  let next = m;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) next = setCell(next, r, c, '');
  }
  return next;
}
