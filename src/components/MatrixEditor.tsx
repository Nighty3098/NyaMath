import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { IMinus, IPlus } from './Icon';
import { parseTable } from '../lib/tableIO';
import { insertSnippet } from '../lib/mathEdit';
import { useCanvasStore } from '../store/canvasStore';
import {
  addCol,
  addRow,
  deleteSpan,
  matrixCols,
  pasteTable,
  removeCol,
  removeRow,
  serializeMatrixDraft,
  setCell,
  type MatrixDraft,
} from '../lib/matrixEdit';

interface Props {
  blockId: string;
  matrix: MatrixDraft;
  /** Новый текст строки ввода (родитель кладёт его в draft и в блок). */
  onChange: (next: string) => void;
  /** Уйти из редактора с сохранением (blur наружу). */
  onFinish: () => void;
  /** Отмена: вернуть исходный ввод (Esc). */
  onCancel: () => void;
  /** Переключиться на обычный текстовый ввод. */
  onTextMode: () => void;
}

const cellKey = (r: number, c: number) => `${r}:${c}`;

interface Cell {
  r: number;
  c: number;
}

/**
 * Сеточный редактор матричного литерала «в скобках», как в Mathcad:
 * ячейки редактируются на месте, `,`/`;` переходят в соседнюю ячейку,
 * Enter/Tab/стрелки ходят по сетке, кнопки добавляют/удаляют строки
 * и столбцы. Источник истины остаётся текстовым: каждая правка
 * сериализуется обратно в `[a, b; c, d]`.
 */
export default function MatrixEditor({
  blockId,
  matrix,
  onChange,
  onFinish,
  onCancel,
  onTextMode,
}: Props) {
  const rows = matrix.rows.length;
  const cols = matrixCols(matrix);
  const [focused, setFocused] = useState<{ r: number; c: number } | null>(null);
  /** Прямоугольное выделение ячеек: обычная протяжка мышью или Shift+клик. */
  const [range, setRange] = useState<{ a: Cell; b: Cell } | null>(null);
  const dragging = useRef(false);
  const cellRefs = useRef(new Map<string, HTMLInputElement>());
  const kbInsert = useCanvasStore((s) => s.kbInsert);

  const span = range
    ? {
        r0: Math.min(range.a.r, range.b.r),
        r1: Math.max(range.a.r, range.b.r),
        c0: Math.min(range.a.c, range.b.c),
        c1: Math.max(range.a.c, range.b.c),
      }
    : null;
  /** Выделено больше одной ячейки — Del удаляет диапазон, а не символ. */
  const multi = !!span && (span.r1 > span.r0 || span.c1 > span.c0);

  // Конец протяжки может прийти вне сетки — отпускание кнопки ловим на окне.
  useEffect(() => {
    const up = () => {
      dragging.current = false;
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  const commit = (m: MatrixDraft) => onChange(serializeMatrixDraft(m));

  /** Фокус и каретка после ре-рендера (сетка могла вырасти). */
  const focusCell = (r: number, c: number, select = false) => {
    requestAnimationFrame(() => {
      const el = cellRefs.current.get(cellKey(r, c));
      if (!el) return;
      el.focus();
      if (select) el.select();
      else el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  // Вход в редактор — сразу в первую ячейку.
  useEffect(() => {
    focusCell(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Экранная клавиатура: вставка в позицию курсора активной ячейки.
  const kbSeq = kbInsert?.seq ?? 0;
  useEffect(() => {
    if (!kbInsert || kbInsert.id !== blockId || !focused) return;
    const el = cellRefs.current.get(cellKey(focused.r, focused.c));
    if (!el) return;
    const s = el.selectionStart ?? el.value.length;
    const e = el.selectionEnd ?? s;
    const r = insertSnippet(el.value, s, e, kbInsert.text);
    commit(setCell(matrix, focused.r, focused.c, r.value));
    requestAnimationFrame(() => {
      const next = cellRefs.current.get(cellKey(focused.r, focused.c));
      next?.focus();
      next?.setSelectionRange(r.cursor, r.cursor);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbSeq]);

  const onCellChange = (r: number, c: number, value: string) => {
    const sep = value.search(/[,;]/);
    if (sep < 0) {
      commit(setCell(matrix, r, c, value));
      return;
    }
    // `,`/`;` внутри ячейки = переход к следующей ячейке (Mathcad-паттерн).
    const head = value.slice(0, sep);
    const tail = value.slice(sep + 1);
    const isCol = value[sep] === ',';
    const tr = isCol ? r : r + 1;
    const tc = isCol ? c + 1 : c;
    commit(setCell(setCell(matrix, r, c, head), tr, tc, tail));
    focusCell(tr, tc);
  };

  const onCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    // В сетке Ctrl+Z отменяет действия приложения (правки матрицы, удаление
    // строк/столбцов), а не только текст в текущей ячейке.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey)) useCanvasStore.getState().redo();
      else useCanvasStore.getState().undo();
      return;
    }
    const el = e.currentTarget;
    const atStart = (el.selectionStart ?? 0) === 0 && (el.selectionEnd ?? 0) === 0;
    const atEnd =
      (el.selectionStart ?? 0) === el.value.length && (el.selectionEnd ?? 0) === el.value.length;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
      return;
    }
    // Del/Backspace по выделенному диапазону удаляет его целиком.
    if ((e.key === 'Delete' || e.key === 'Backspace') && multi) {
      e.preventDefault();
      e.stopPropagation();
      deleteRange();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const flat = r * cols + c + (e.shiftKey ? -1 : 1);
      const max = rows * cols - 1;
      const next = flat < 0 ? 0 : flat > max ? max : flat;
      focusCell(Math.floor(next / cols), next % cols);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (r + 1 >= rows) {
        // Enter в последней строке добавляет новую — как в Mathcad.
        commit(addRow(matrix));
        focusCell(r + 1, c, true);
      } else focusCell(r + 1, c);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusCell(Math.min(r + 1, rows - 1), c);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusCell(Math.max(r - 1, 0), c);
    } else if (e.key === 'ArrowRight' && atEnd) {
      e.preventDefault();
      focusCell(r, Math.min(c + 1, cols - 1));
    } else if (e.key === 'ArrowLeft' && atStart) {
      e.preventDefault();
      focusCell(r, Math.max(c - 1, 0));
    }
    // Навигация клавишами снимает мышиное выделение.
    setRange(null);
    e.stopPropagation();
  };

  const onCellPaste = (e: React.ClipboardEvent<HTMLInputElement>, r: number, c: number) => {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t,;\n]/.test(text)) return; // одиночное значение вставляется обычно
    e.preventDefault();
    const table = parseTable(text).map((row) => row.map((v) => (v === null ? '0' : String(v))));
    if (!table.length) return;
    commit(pasteTable(matrix, r, c, table));
  };

  const insertRow = () => {
    const at = focused ? focused.r + 1 : rows;
    commit(addRow(matrix, at));
    focusCell(at, focused?.c ?? 0, true);
  };
  const insertCol = () => {
    const at = focused ? focused.c + 1 : cols;
    commit(addCol(matrix, at));
    focusCell(focused?.r ?? 0, at, true);
  };
  const deleteRow = () => {
    const r = focused?.r ?? rows - 1;
    const next = removeRow(matrix, r);
    if (next === matrix) return;
    commit(next);
    focusCell(Math.min(r, next.rows.length - 1), focused?.c ?? 0);
  };
  const deleteCol = () => {
    const c = focused?.c ?? cols - 1;
    const next = removeCol(matrix, c);
    if (next === matrix) return;
    commit(next);
    focusCell(focused?.r ?? 0, Math.min(c, matrixCols(next) - 1));
  };

  /**
   * Del по выделению, как в Mathcad: полностью выделенные строки или
   * столбцы удаляются из матрицы, частичное выделение просто очищает
   * ячейки (пустая ячейка = placeholder, пока не заполнишь).
   */
  const deleteRange = () => {
    if (!span) return;
    const whole = span.r0 === 0 && span.r1 === rows - 1 && span.c0 === 0 && span.c1 === cols - 1;
    const fullRows = span.c0 === 0 && span.c1 === cols - 1;
    const fullCols = span.r0 === 0 && span.r1 === rows - 1;
    commit(deleteSpan(matrix, span));
    setRange(null);
    if (whole) focusCell(0, 0);
    else if (fullRows) focusCell(Math.max(0, span.r0 - 1), 0);
    else if (fullCols) focusCell(0, Math.max(0, span.c0 - 1));
    else focusCell(span.r0, span.c0);
  };

  const toolBtn =
    'flex items-center gap-1 rounded-md px-1.5 min-h-[26px] text-[11px] text-[var(--ink-soft)] hover:bg-[var(--accent-soft)] hover:text-[var(--ink)] cursor-pointer disabled:opacity-40 disabled:cursor-default';
  const cellCls =
    'math-input min-h-[30px] w-full rounded-md border border-[var(--line)] bg-[var(--input-bg)] px-1.5 py-0.5 text-center text-[14px] text-[var(--ink)] outline-none select-text focus:border-[var(--accent-line)]';

  return (
    <div
      className="nya-matrix-editor select-text"
      onBlur={(e) => {
        const next = e.relatedTarget as Node | null;
        if (next && e.currentTarget.contains(next)) return;
        onFinish();
      }}
    >
      <div className="flex max-w-full items-center gap-2 overflow-x-auto overflow-y-hidden py-1">
        {matrix.prefix && (
          <span className="math-input shrink-0 whitespace-pre text-[15px] text-[var(--ink)]">
            {matrix.prefix}
          </span>
        )}
        <div className="flex shrink-0 items-stretch">
          <span
            aria-hidden="true"
            className="w-1.5 shrink-0 rounded-l-[2px] border-y border-l border-[var(--ink-soft)]"
          />
          <div
            className="grid gap-1 px-1 py-0.5"
            style={{ gridTemplateColumns: `repeat(${cols}, max-content)` }}
          >
            {Array.from({ length: rows }, (_, r) =>
              Array.from({ length: cols }, (_, c) => (
                <input
                  key={cellKey(r, c)}
                  ref={(el) => {
                    if (el) cellRefs.current.set(cellKey(r, c), el);
                    else cellRefs.current.delete(cellKey(r, c));
                  }}
                  // Ширина столбца = самая широкая ячейка (grid max-content),
                  // а ячейка тянется по введённому тексту: size=1 гасит
                  // дефолтную «20-символьную» ширину инпута, min-width в ch
                  // (шрифт моноширинный) задаёт нужный минимум.
                  size={1}
                  style={{
                    minWidth: `${Math.max(3, (matrix.rows[r]?.[c] ?? '').length + 2)}ch`,
                    background:
                      multi && span && r >= span.r0 && r <= span.r1 && c >= span.c0 && c <= span.c1
                        ? 'var(--accent-soft)'
                        : undefined,
                  }}
                  value={matrix.rows[r]?.[c] ?? ''}
                  onChange={(e) => onCellChange(r, c, e.target.value)}
                  onKeyDown={(e) => onCellKeyDown(e, r, c)}
                  onPaste={(e) => onCellPaste(e, r, c)}
                  onMouseDown={(e) => {
                    if (e.shiftKey && range) {
                      e.preventDefault();
                      setRange({ a: range.a, b: { r, c } });
                      return;
                    }
                    dragging.current = true;
                    setRange({ a: { r, c }, b: { r, c } });
                  }}
                  onMouseEnter={() => {
                    if (!dragging.current) return;
                    setRange((prev) =>
                      prev ? { ...prev, b: { r, c } } : { a: { r, c }, b: { r, c } },
                    );
                  }}
                  onFocus={() => setFocused({ r, c })}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  aria-label={t('mx.cell', { row: r + 1, col: c + 1 })}
                  spellCheck={false}
                  className={cellCls}
                />
              )),
            )}
          </div>
          <span
            aria-hidden="true"
            className="w-1.5 shrink-0 rounded-r-[2px] border-y border-r border-[var(--ink-soft)]"
          />
        </div>
        {matrix.suffix && (
          <span className="math-input shrink-0 whitespace-pre text-[15px] text-[var(--ink)]">
            {matrix.suffix}
          </span>
        )}
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-0.5">
        <button type="button" className={toolBtn} title={t('mx.addRow')} onClick={insertRow}>
          <IPlus />
          <span>{t('mx.row')}</span>
        </button>
        <button
          type="button"
          className={toolBtn}
          title={t('mx.delRow')}
          onClick={deleteRow}
          disabled={rows <= 1}
        >
          <IMinus />
          <span>{t('mx.row')}</span>
        </button>
        <button type="button" className={toolBtn} title={t('mx.addCol')} onClick={insertCol}>
          <IPlus />
          <span>{t('mx.col')}</span>
        </button>
        <button
          type="button"
          className={toolBtn}
          title={t('mx.delCol')}
          onClick={deleteCol}
          disabled={cols <= 1}
        >
          <IMinus />
          <span>{t('mx.col')}</span>
        </button>
        <button
          type="button"
          className={`${toolBtn} ml-auto`}
          title={t('mx.textMode')}
          onClick={onTextMode}
        >
          <span className="text-[12px]">Aa</span>
        </button>
      </div>
    </div>
  );
}
