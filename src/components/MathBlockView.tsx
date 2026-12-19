import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import katex from 'katex';
import type { MathBlockData } from '../engine/dependencies';
import { useCanvasStore } from '../store/canvasStore';
import { t, type Lang } from '../i18n';
import { useRegionDrag, useRegionResize } from './useRegionDrag';
import {
  IGrip,
  ICheck,
  IComment,
  ICopy,
  IGrid,
  IPause,
  IPlay,
  IPlot,
  IPlot3d,
  IWarn,
  IX,
} from './Icon';
import StaleChip from './StaleChip';
import { copyTextToClipboard } from '../lib/exportFiles';
import { applyColonShortcut } from '../lib/canvasLayout';
import { matrixDraftFrom } from '../lib/matrixEdit';
import MatrixEditor from './MatrixEditor';
import { hoverNameOf, isVarRelated } from '../lib/varHighlight';
import { expandSelection, insertSnippet, skipCloser, wrapSelection } from '../lib/mathEdit';
import { lookupFuncDoc, wordAt } from '../lib/funcDoc';
import AssistantPopup from './AssistantPopup';
import RichText from './RichText';
import { classifyPaste } from '../lib/smartPaste';
import { resultTex, showMatrixTable } from '../lib/resultDisplay';
import {
  ASSIST_ALL_LIMIT,
  ASSIST_LIMIT,
  applyCompletion,
  prefixAt,
  queryAssistant,
  type AssistItem,
} from '../lib/assistant';
import { collectScopeVars } from '../lib/scopeVars';
import { TraceLine } from './TraceLine';
import MiniPlot from './MiniPlot';
import { useGlobalEscape } from './useDialogFocus';

/** Высота редактора под контент: rows знает только `\n`, а длинные формулы
 *  переносятся — без подстройки появляется внутренний скроллбар.
 *  Потолок — 8 строк (14px × 1.55 + паддинги ≈ 192px), дальше штатный скролл. */
const TA_MAX_H = 192;
function autosizeTextarea(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, TA_MAX_H)}px`;
  el.style.overflowY = el.scrollHeight > TA_MAX_H ? 'auto' : 'hidden';
}

interface Props {
  block: MathBlockData;
  scale: number;
  /** Use-before-definition : имена, определённые ниже по листу */
  lateDeps?: string[];
}

/**
 * Регион: прозрачный фон, высота по содержимому, ширина — авто/вручную.
 * Присваивание `x := expr` — без результата, вывод — инлайн `expr = result`.
 * Пустой блок при выходе из редактирования (Enter/blur/Esc) удаляется.
 */

/** Строка документации по функции под курсором (вместо статичной подсказки). */
function FuncDocLine({ draft, curPos, lang }: { draft: string; curPos: number; lang: Lang }) {
  const doc = useMemo(() => {
    const w = wordAt(draft, curPos);
    return w ? lookupFuncDoc(w, lang) : null;
  }, [draft, curPos, lang]);
  if (!doc) return null;
  return (
    <div
      className="math-input mt-1 truncate text-[11px] leading-4 text-[var(--faint)]"
      aria-live="polite"
    >
      <span className="text-[var(--accent-line)]">{doc.name}</span>
      {doc.title === doc.name ? ` — ${doc.syntax}` : ` — ${doc.title} · ${doc.syntax}`}
    </div>
  );
}

function MathBlockView({ block, scale, lateDeps }: Props) {
  const updateInput = useCanvasStore((s) => s.updateInput);
  const removeBlock = useCanvasStore((s) => s.removeBlock);
  const toggleBlockDisabled = useCanvasStore((s) => s.toggleBlockDisabled);
  const setBlockVisibility = useCanvasStore((s) => s.setBlockVisibility);
  const setBlockComment = useCanvasStore((s) => s.setBlockComment);
  const addBlock = useCanvasStore((s) => s.addBlock);
  const addPlotBlock = useCanvasStore((s) => s.addPlotBlock);
  const select = useCanvasStore((s) => s.select);
  const addPlot3dBlock = useCanvasStore((s) => s.addPlot3dBlock);
  const toggleSelect = useCanvasStore((s) => s.toggleSelect);
  const selected = useCanvasStore((s) => s.selectedIds.includes(block.id));
  const hoveredVar = useCanvasStore((s) => {
    const h = s.hoveredVar;
    return h && isVarRelated(block, h) ? h : null;
  });
  const setHoveredVar = useCanvasStore((s) => s.setHoveredVar);
  const setEditingId = useCanvasStore((s) => s.setEditingId);
  const kbInsert = useCanvasStore((s) =>
    s.kbInsert?.id === block.id ? s.kbInsert : null,
  );
  const lang = useCanvasStore((s) => s.lang);
  const showSubst = useCanvasStore((s) => s.showSubst);
  const [editing, setEditing] = useState(block.rawInput === '' && block.kind === 'math');
  const [draft, setDraft] = useState(block.rawInput);
  /** Матрица редактируется сеткой «в скобках» (Mathcad-режим). */
  const [matrixMode, setMatrixMode] = useState(false);
  const [curPos, setCurPos] = useState(0);
  const [copied, setCopied] = useState(false);
  /** Открытый редактор заметки: null — закрыт, строка — черновик. */
  const [commentDraft, setCommentDraft] = useState<string | null>(null);
  /** Dynamic Assistant: варианты под префиксом + активная строка */
  const [assist, setAssist] = useState<{
    items: AssistItem[];
    total: number;
    active: number;
  } | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  /** Clickable Math (по-Maple): контекстное меню действий с блоком */
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  const ctxFirstRef = useRef<HTMLButtonElement>(null);
  const ctxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ctx) return;
    const menu = ctxRef.current;
    if (!menu) return;
    // Меню не должно уезжать за край окна — особенно у блоков справа/внизу.
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(ctx.x, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(ctx.y, window.innerHeight - rect.height - 8))}px`;
    ctxFirstRef.current?.focus();
  }, [ctx]);

  useGlobalEscape(() => setCtx(null), !!ctx);
  useGlobalEscape(() => setCommentDraft(null), commentDraft !== null);

  const { onGripDown, onGripMove, onGripUp } = useRegionDrag(block.id, scale, editing);
  const { onResizeDown, onResizeMove, onResizeUp } = useRegionResize(block.id, scale, regionRef);

  useEffect(() => {
    // При потоковой печати MCP блок может быть в авто-редакторе (пустая формула),
    // но его draft всё равно должен следовать за rawInput побуквенно.
    if (block.streaming) {
      setDraft(block.rawInput);
      return;
    }
    if (!editing) {
      setDraft(block.rawInput);
      return;
    }
    // Пока редактируем, draft и rawInput обычно совпадают (каждая правка
    // сразу уходит в стор). Расхождение = внешнее изменение (undo/redo,
    // live sync) — подхватываем его, а не затираем при выходе из редактора.
    setDraft((d) => (d === block.rawInput ? d : block.rawInput));
  }, [block.rawInput, block.streaming, editing]);

  useEffect(() => {
    if (editing && !matrixMode) {
      const el = (taRef.current ?? inputRef.current) as
        HTMLTextAreaElement | HTMLInputElement | null;
      el?.focus();
      const len = el?.value.length ?? 0;
      el?.setSelectionRange?.(len, len);
    }
  }, [editing, matrixMode]);

  // Печать с прицела: открыть редактор сразу после создания блока
  useEffect(() => {
    if (useCanvasStore.getState().consumePendingEdit(block.id)) {
      setDraft(block.rawInput);
      setMatrixMode(matrixDraftFrom(block.rawInput) !== null);
      setEditing(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Высота редактора — по контенту (переносы длинных формул тоже считаются)
  useEffect(() => {
    if (editing) autosizeTextarea(taRef.current);
  }, [editing, draft]);

  // Экранная клавиатура: регистрируем открытый редактор как приёмник вставки
  useEffect(() => {
    if (!editing) return;
    setEditingId(block.id);
    return () => {
      const st = useCanvasStore.getState();
      if (st.editingId === block.id) st.setEditingId(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, block.id]);

  // Вставка с экранной клавиатуры в позицию курсора открытого редактора
  const kbSeq = kbInsert?.seq ?? 0;
  useEffect(() => {
    if (!editing || matrixMode || !kbInsert || kbInsert.id !== block.id) return;
    const el = (taRef.current ?? inputRef.current) as HTMLTextAreaElement | HTMLInputElement | null;
    const s = el?.selectionStart ?? draft.length;
    const e = el?.selectionEnd ?? s;
    const r = insertSnippet(draft, s, e, kbInsert.text);
    setDraft(r.value);
    updateInput(block.id, r.value);
    setCurPos(r.cursor);
    refreshAssist(r.value, r.cursor);
    requestAnimationFrame(() => {
      el?.setSelectionRange?.(r.cursor, r.cursor);
      el?.focus();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbSeq]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  /** Dynamic Assistant: пересчитать варианты под курсором (forceAll — F12, весь список) */
  const refreshAssist = (value: string, pos: number, forceAll = false) => {
    if (block.kind === 'text') {
      setAssist(null);
      return;
    }
    const p = prefixAt(value, pos);
    if (!p && !forceAll) {
      setAssist(null);
      return;
    }
    const vars = collectScopeVars(useCanvasStore.getState().blocks);
    const q = queryAssistant(
      p ? p.word : '',
      vars,
      lang,
      forceAll ? ASSIST_ALL_LIMIT : ASSIST_LIMIT,
    );
    if (q.items.length === 0) {
      setAssist(null);
      return;
    }
    setAssist({ items: q.items, total: q.total, active: 0 });
  };

  /** Вставить активный вариант ассистента */
  const acceptAssist = (index: number) => {
    const el = taRef.current;
    if (!el || !assist) return;
    const pos = el.selectionStart ?? draft.length;
    const item = assist.items[index];
    if (!item) return;
    const r = applyCompletion(draft, pos, item);
    setDraft(r.value);
    updateInput(block.id, r.value);
    setCurPos(r.cursor);
    setAssist(null);
    requestAnimationFrame(() => {
      el.setSelectionRange?.(r.cursor, r.cursor);
      el.focus();
    });
  };

  /** Копировать формулу как LaTeX (результат — если есть) */
  const doCopyTex = () => {
    const src = tex || block.rawInput;
    if (!src) return;
    void copyTextToClipboard(src).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1200);
    });
  };

  /** Сохранить заметку к блоку (пустая строка удаляет её). */
  const saveComment = () => {
    if (commentDraft !== null) setBlockComment(block.id, commentDraft);
    setCommentDraft(null);
  };

  // Инлайн-результат Calcpad-стиля: `expr = subst = result` или сразу
  // `expr = result`, если подстановка выключена в меню «Вид».
  const tex = resultTex(block, showSubst);

  const html = useMemo(() => {
    if (!tex) return '';
    try {
      return katex.renderToString(tex, {
        throwOnError: false,
        displayMode: false,
        strict: false,
      });
    } catch {
      return '';
    }
  }, [tex]);
  const hasMatrix = /\\begin\{(?:smallmatrix|[pbBvV]?matrix|array)\}/i.test(tex);
  /** Текущий черновик как матрица — для режима сетки и переключателя. */
  const matrix = useMemo(() => (editing ? matrixDraftFrom(draft) : null), [editing, draft]);

  const isText = block.kind === 'text';
  const comment = isText ? block.rawInput.replace(/^(\/\/|#)\s?/, '') : '';

  const startEdit = () => {
    setDraft(block.rawInput);
    setMatrixMode(matrixDraftFrom(block.rawInput) !== null);
    setEditing(true);
  };

  /** Умная визуализация: f(x,y) → 3D, вектор → 2D по индексу, матрица → 3D */
  const doVisualize = () => {
    const v = block.visualize;
    if (!v || editing) return;
    if (v.kind === 'vector') addPlotBlock(block.x, block.y + 260, v.expr, { plotTrace: 'arrow' });
    else addPlot3dBlock(block.x, block.y + 420, v.expr);
  };

  /** Выход из редактирования: пустое значение = удалить блок */
  const finishEdit = (value: string) => {
    if (value.trim() === '') removeBlock(block.id);
    else updateInput(block.id, value);
    setAssist(null);
    setEditing(false);
  };

  /** Отмена (Esc): пустой ввод удаляет блок, иначе возвращаем исходный текст. */
  const cancelEdit = () => {
    setAssist(null);
    if (draft.trim() === '') removeBlock(block.id);
    else {
      setDraft(block.rawInput);
      setEditing(false);
    }
  };

  /** Enter в редакторе: подтвердить и увести прицел строкой ниже */
  const commitAndStepDown = (value: string) => {
    finishEdit(value);
    if (value.trim() !== '') {
      useCanvasStore.getState().setCross(block.x, block.y + 72);
    }
  };

  const onBodyClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (e.shiftKey) toggleSelect(block.id);
    else {
      select(block.id);
      startEdit();
    }
  };

  return (
    <div
      className={`nya-region absolute ${block.kind === 'text' && block.w == null ? 'nya-region-text' : ''} ${editing ? 'z-20' : 'z-10'}`}
      style={{ left: block.x, top: block.y }}
      data-visibility={block.visibility ?? 'show'}
      onMouseEnter={() => {
        if (!editing) setHoveredVar(hoverNameOf(block));
      }}
      onMouseLeave={() => setHoveredVar(null)}
      onContextMenu={(e) => {
        if (editing) return;
        e.preventDefault();
        e.stopPropagation();
        select(block.id);
        setCtx({
          x: Math.min(e.clientX, window.innerWidth - 250),
          y: Math.min(e.clientY, window.innerHeight - 300),
        });
      }}
      onKeyDown={(e) => {
        // Esc закрывает поле редактирования, даже если фокус не в textarea
        // (кнопки тулбара, переключатель режима и т.п.). Внутренние обработчики
        // textarea/ячеек гасят событие раньше и имеют приоритет.
        if (e.key === 'Escape' && editing) {
          e.preventDefault();
          e.stopPropagation();
          cancelEdit();
        }
      }}
    >
      <div
        ref={regionRef}
        data-block-id={block.id}
        className={`nya-block relative rounded-xl group ${block.disabled ? 'opacity-60 saturate-50' : ''} ${
          editing ? 'p-3' : 'px-2 py-1'
        } ${
          block.error
            ? 'outline outline-2 outline-[var(--danger)] bg-[var(--danger-bg)]'
            : editing
              ? // Active region — пунктирная рамка + сплошной фон на весь блок
                'bg-[var(--input-bg)] outline outline-2 outline-dashed outline-[var(--accent-line)]'
              : selected
                ? 'outline outline-2 outline-[var(--accent-line)]'
                : isVarRelated(block, hoveredVar)
                  ? // та же переменная под курсором — подсветка по всему листу
                    'outline outline-2 outline-[var(--accent-line)] bg-[var(--accent-soft)]/40'
                  : 'hover:outline hover:outline-1 hover:outline-[var(--hover-line)]'
        }`}
        style={
          block.w
            ? hasMatrix && !isText
              ? // матрица шире ручной ширины не обрезается и не скроллится:
                // w работает как минимум, блок растягивается по содержимому
                { minWidth: block.w }
              : { width: block.w }
            : undefined
        }
        onClick={(e) => {
          e.stopPropagation();
          if (e.shiftKey) toggleSelect(block.id);
          else select(block.id);
        }}
        title={
          block.dependencies.length
            ? `${block.rawInput}\n${t('m.depends')} ${block.dependencies.join(', ')}`
            : block.rawInput
        }
      >
        {/* ручка перетаскивания */}
        {!editing && (
          <span
            className="absolute -left-6 top-1/2 -translate-y-1/2 p-1.5 text-[var(--faint)] cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100 select-none"
            style={{ opacity: selected ? 1 : undefined }}
            title={t('ui.dragGrip')}
            onPointerDown={onGripDown}
            onPointerMove={onGripMove}
            onPointerUp={onGripUp}
            onPointerCancel={onGripUp}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <IGrip />
          </span>
        )}
        {/* тулбар действий: ряд справа от блока, на его горизонтали.
            min-width auto; кнопки идут слева направо, gap 10px */}
        {!editing && (
          <div
            role="toolbar"
            aria-label={t('m.actions')}
            className="absolute left-full top-1/2 z-10 ml-[6px] flex min-w-auto -translate-y-1/2 flex-row items-center justify-start gap-[10px] opacity-0 group-hover:opacity-100"
            style={{
              minWidth: 'auto',
              opacity: selected || block.disabled || copied ? 1 : undefined,
            }}
          >
            <button
              type="button"
              className="p-1 leading-none text-[var(--faint)] hover:text-[var(--danger)] cursor-pointer"
              title={t('ui.delete')}
              aria-label={t('m.deleteBlock')}
              onClick={(e) => {
                e.stopPropagation();
                removeBlock(block.id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <IX />
            </button>
            <button
              type="button"
              className={`p-1 leading-none cursor-pointer ${
                block.disabled
                  ? 'text-[var(--accent-line)]'
                  : 'text-[var(--faint)] hover:text-[var(--accent-line)]'
              }`}
              title={block.disabled ? t('m.enable') : t('m.disable')}
              aria-label={block.disabled ? t('m.enable') : t('m.disable')}
              aria-pressed={block.disabled}
              onClick={(e) => {
                e.stopPropagation();
                toggleBlockDisabled(block.id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <span className="text-[13px] leading-4" aria-hidden="true">
                {block.disabled ? <IPlay /> : <IPause />}
              </span>
            </button>
            <button
              type="button"
              className="p-1 leading-none text-[var(--faint)] hover:text-[var(--accent-line)] cursor-pointer"
              title={copied ? t('m.copied') : t('m.copyTex')}
              aria-label={t('m.copyTex')}
              onClick={(e) => {
                e.stopPropagation();
                doCopyTex();
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {copied ? (
                <span className="text-[13px] leading-4 text-[var(--ok)]">
                  <ICheck />
                </span>
              ) : (
                <ICopy />
              )}
            </button>
            <button
              type="button"
              className={`p-1 leading-none cursor-pointer ${
                block.comment
                  ? 'text-[var(--accent-line)]'
                  : 'text-[var(--faint)] hover:text-[var(--accent-line)]'
              }`}
              title={t('m.comment')}
              aria-label={t('m.comment')}
              aria-expanded={commentDraft !== null}
              onClick={(e) => {
                e.stopPropagation();
                setCommentDraft(block.comment ?? '');
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <IComment />
            </button>
            {block.visualize && (
              <button
                type="button"
                className="p-1 leading-none text-[var(--faint)] hover:text-[var(--accent-line)] cursor-pointer"
                title={t('m.visualize')}
                aria-label={t('m.visualize')}
                onClick={(e) => {
                  e.stopPropagation();
                  doVisualize();
                }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {block.visualize.kind === 'vector' ? <IPlot /> : <IPlot3d />}
              </button>
            )}
          </div>
        )}
        {/* ручка ширины */}
        {!editing && (
          <span
            className="absolute -right-3 -bottom-3 w-7 h-7 cursor-nwse-resize touch-none select-none"
            title={t('ui.resizeW')}
            onPointerDown={onResizeDown}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeUp}
            onPointerCancel={onResizeUp}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          />
        )}

        {editing ? (
          isText ? (
            <input
              ref={inputRef}
              className="math-input nya-editor select-text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => finishEdit(draft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitAndStepDown(draft);
                if (e.key === 'Escape') {
                  cancelEdit();
                }
                e.stopPropagation();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            />
          ) : matrixMode && matrix ? (
            <MatrixEditor
              blockId={block.id}
              matrix={matrix}
              onChange={(v) => {
                setDraft(v);
                updateInput(block.id, v);
              }}
              onFinish={() => finishEdit(draft)}
              onCancel={cancelEdit}
              onTextMode={() => setMatrixMode(false)}
            />
          ) : (
            <>
              {matrix && (
                <div className="mb-1 flex justify-end">
                  <button
                    type="button"
                    className="flex min-h-[24px] items-center gap-1 rounded-md px-1.5 text-[11px] text-[var(--ink-soft)] hover:bg-[var(--accent-soft)] hover:text-[var(--ink)] cursor-pointer"
                    title={t('mx.gridMode')}
                    aria-label={t('mx.gridMode')}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setMatrixMode(true)}
                  >
                    <IGrid />
                  </button>
                </div>
              )}
              <div className="relative">
                <textarea
                  ref={taRef}
                  id={`assist-${block.id}`}
                  rows={1}
                  className="math-input nya-editor select-text"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    autosizeTextarea(e.currentTarget);
                    const pos = e.target.selectionStart ?? e.target.value.length;
                    setCurPos(pos);
                    updateInput(block.id, e.target.value);
                    refreshAssist(e.target.value, pos);
                  }}
                  onBlur={() => finishEdit(draft)}
                  onKeyDown={(e) => {
                    const el = e.currentTarget;
                    const selS = el.selectionStart ?? draft.length;
                    const selE = el.selectionEnd ?? draft.length;
                    // F12 — Dynamic Assistant: весь список (переменные • функции • единицы)
                    if (e.key === 'F12') {
                      e.preventDefault();
                      refreshAssist(draft, selS, true);
                      e.stopPropagation();
                      return;
                    }
                    // Навигация по ассистенту имеет приоритет над редактированием
                    if (assist && assist.items.length > 0) {
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        const d = e.key === 'ArrowDown' ? 1 : -1;
                        const n = assist.items.length;
                        setAssist({
                          ...assist,
                          active: (assist.active + d + n) % n,
                        });
                        e.stopPropagation();
                        return;
                      }
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        acceptAssist(assist.active);
                        e.stopPropagation();
                        return;
                      }
                      if (e.key === 'Tab') {
                        e.preventDefault();
                        acceptAssist(assist.active);
                        e.stopPropagation();
                        return;
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setAssist(null);
                        e.stopPropagation();
                        return;
                      }
                    }
                    // Tab без ассистента — tab-stop сниппетов: перепрыгнуть `)`/`]`.
                    // Иначе — штатный Tab (навигация фокуса, a11y не ломаем).
                    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                      const jump = selS === selE ? skipCloser(draft, selS) : null;
                      if (jump !== null) {
                        e.preventDefault();
                        setCurPos(jump);
                        refreshAssist(draft, jump);
                        requestAnimationFrame(() => {
                          el.setSelectionRange?.(jump, jump);
                        });
                        e.stopPropagation();
                        return;
                      }
                    }
                    // Ctrl+Space — расширение выделения уровнями (уровни группировки)
                    if (e.key === ' ' && e.ctrlKey && !e.metaKey && !e.altKey) {
                      const r = expandSelection(draft, selS, selE);
                      if (r) {
                        e.preventDefault();
                        requestAnimationFrame(() => {
                          el.setSelectionRange?.(r.start, r.end);
                        });
                      }
                      e.stopPropagation();
                      return;
                    }
                    // ( / ^ поверх выделения — оператор накрывает группу целиком
                    if (
                      (e.key === '(' || e.key === '/' || e.key === '^') &&
                      selE > selS &&
                      !e.ctrlKey &&
                      !e.metaKey &&
                      !e.altKey
                    ) {
                      const kind = e.key === '(' ? 'parens' : e.key === '/' ? 'fraction' : 'power';
                      const r = wrapSelection(draft, selS, selE, kind);
                      if (r) {
                        e.preventDefault();
                        setDraft(r.value);
                        updateInput(block.id, r.value);
                        requestAnimationFrame(() => {
                          el.setSelectionRange?.(r.start, r.end);
                        });
                        e.stopPropagation();
                        return;
                      }
                    }
                    // Клавиша `:` сразу даёт оператор определения `:=`
                    if (e.key === ':' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                      const el = e.currentTarget;
                      const r = applyColonShortcut(
                        draft,
                        el.selectionStart ?? draft.length,
                        el.selectionEnd ?? draft.length,
                      );
                      if (r) {
                        e.preventDefault();
                        setDraft(r.value);
                        updateInput(block.id, r.value);
                        const cursor = r.cursor;
                        requestAnimationFrame(() => {
                          el.setSelectionRange?.(cursor, cursor);
                        });
                        e.stopPropagation();
                        return;
                      }
                    }
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      commitAndStepDown(draft);
                    }
                    if (e.key === 'Escape') {
                      cancelEdit();
                    }
                    e.stopPropagation();
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onKeyUp={(e) => setCurPos(e.currentTarget.selectionStart ?? draft.length)}
                  onSelect={(e) => setCurPos(e.currentTarget.selectionStart ?? draft.length)}
                  onPaste={(e) => {
                    const sp = classifyPaste(
                      e.clipboardData.getData('text/plain'),
                      e.clipboardData.getData('text/html'),
                    );
                    const insert = sp?.math;
                    if (!insert) return;
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart ?? draft.length;
                    const end = el.selectionEnd ?? start;
                    const next = draft.slice(0, start) + insert + draft.slice(end);
                    setDraft(next);
                    updateInput(block.id, next);
                    requestAnimationFrame(() => {
                      el.setSelectionRange(start + insert.length, start + insert.length);
                      el.focus();
                    });
                  }}
                  placeholder="f := 10*10^9"
                  aria-label={t('m.groupHint')}
                  aria-controls={assist?.items.length ? `assist-${block.id}-list` : undefined}
                  aria-activedescendant={
                    assist?.items.length
                      ? `assist-${block.id}-list-opt-${assist.active}`
                      : undefined
                  }
                />
                {editing && assist && assist.items.length > 0 && (
                  <AssistantPopup
                    id={`assist-${block.id}-list`}
                    items={assist.items}
                    total={assist.total}
                    active={assist.active}
                    onPick={acceptAssist}
                    onHover={(i) =>
                      setAssist((prev) =>
                        prev && prev.active !== i ? { ...prev, active: i } : prev,
                      )
                    }
                  />
                )}
              </div>
              {/* документация по функции под курсором вместо статичной подсказки */}
              <FuncDocLine draft={draft} curPos={curPos} lang={lang} />
              {/* живой предпросмотр «как в книге» прямо при наборе; для матриц его
                  заменяет сеточный редактор, поэтому не дублируем */}
              {draft.trim() !== '' && html !== '' && !matrix && (
                <div className="mt-1 opacity-70 pointer-events-none select-none" aria-hidden="true">
                  <div
                    className="text-[17px] leading-8"
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                </div>
              )}
            </>
          )
        ) : isText ? (
          <div
            className="text-[14px] leading-6 text-[var(--ink)] cursor-text whitespace-pre-wrap break-words"
            onClick={onBodyClick}
            title={t('ui.editHint')}
          >
            {comment ? (
              /\[\[[^\]]+\]\]/.test(comment) ? (
                <RichText raw={comment} />
              ) : (
                comment
              )
            ) : (
              <span className="text-[var(--faint)]">{t('m.commentPh')}</span>
            )}
          </div>
        ) : (
          <div className="cursor-text" onClick={onBodyClick} title={t('ui.editHint')}>
            {html ? (
              <div
                className={`text-[17px] leading-8 max-w-full ${
                  // матрица: блок всегда подстраивается под неё (см. minWidth
                  // региона), поэтому скролл-контейнер не нужен — он давал
                  // полосу прокрутки из-за дробных пикселей ширины KaTeX
                  hasMatrix ? 'overflow-visible' : 'nya-math-wrap'
                }`}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ) : (
              <div className="math-input text-[14px] text-[var(--ink)]">
                {block.rawInput || '—'}
              </div>
            )}
            {block.resultTable && showMatrixTable(block.resultTable) && !block.error && (
              <div
                className="mt-1 max-w-full"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-wide text-[var(--faint)]">
                  <span>
                    {t('m.matrixTable', {
                      rows: block.resultTable.rowCount,
                      cols: block.resultTable.colCount,
                    })}
                  </span>
                  {block.resultTable.truncated && <span>{t('m.matrixTruncated')}</span>}
                </div>
                <div className="max-w-full overflow-x-auto overflow-y-hidden rounded-lg border border-[var(--line)] bg-[var(--input-bg)]">
                  <table className="w-max border-collapse text-[12px] tabular-nums text-[var(--ink)]">
                    <thead>
                      <tr>
                        <th className="sticky left-0 top-0 z-10 border-b border-r border-[var(--line)] bg-[var(--sheet)] px-2 py-1 text-[10px] font-normal text-[var(--faint)]" />
                        {Array.from({ length: block.resultTable.colCount }, (_, c) => (
                          <th
                            key={c}
                            className="sticky top-0 border-b border-r border-[var(--line)] bg-[var(--sheet)] px-2 py-1 text-[10px] font-normal text-[var(--faint)]"
                          >
                            {c + 1}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.resultTable.rows.map((row, r) => (
                        <tr key={r}>
                          <th className="sticky left-0 border-b border-r border-[var(--line)] bg-[var(--sheet)] px-2 py-1 text-right text-[10px] font-normal text-[var(--faint)]">
                            {r + 1}
                          </th>
                          {row.map((cell, c) => (
                            <td
                              key={c}
                              title={cell}
                              className="max-w-[240px] truncate border-b border-r border-[var(--line)] px-2 py-1 text-right"
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {block.error && (
              <div
                className="flex items-center gap-1.5 text-[12px] leading-5 text-[var(--danger)]"
                role="alert"
              >
                <IWarn /> {block.error}
              </div>
            )}
            {block.disabled && (
              <div className="text-[11px] leading-5 text-[var(--faint)] flex items-center gap-1">
                <IPause /> {t('m.disabled')}
              </div>
            )}
            {(block.visibility ?? 'show') !== 'show' && (
              <div className="text-[11px] leading-5 text-[var(--faint)]">
                {t('m.visLabel', {
                  v:
                    block.visibility === 'hide'
                      ? t('m.visHide')
                      : block.visibility === 'input'
                        ? t('m.visInput')
                        : t('m.visResult'),
                })}
              </div>
            )}
            {!block.disabled && lateDeps && lateDeps.length > 0 && (
              <div
                className="flex items-center gap-1.5 text-[12px] leading-5 text-[var(--accent-line)]"
                role="note"
              >
                <IWarn /> {t('m.useBeforeDef', { names: lateDeps.join(', ') })}
              </div>
            )}
            <StaleChip id={block.id} />
            {/* шаговый лог решателей (nlsolve/root/nint/…) — и при ошибке сходимости */}
            {block.solverTrace && block.solverTrace.length > 0 && (
              <div className="mt-1 rounded-lg border border-[var(--line)] bg-[var(--input-bg)] px-1.5 py-1">
                <div className="text-[10px] uppercase tracking-wider text-[var(--faint)]">
                  {t('m.solveTrace')}
                </div>
                {block.solverTrace.map((line, k) => (
                  <TraceLine key={k} line={line} prominent={k === 0} />
                ))}
              </div>
            )}
            {block.plotPreview && !block.error && (
              <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                {block.plotPreview.source === 'vector' && (
                  <div className="mt-1">
                    <MiniPlot sample={block.plotPreview} />
                  </div>
                )}
                <div className="flex items-center gap-2 mt-1">
                  <button
                    type="button"
                    className="ml-auto text-[11px] px-2 min-h-[28px] rounded-lg border border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--accent-line)] hover:text-[var(--ink)] cursor-pointer"
                    title={t('m.expandTitle')}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (block.plotPreview)
                        addPlotBlock(
                          block.x,
                          block.y + 260,
                          block.plotPreview.expr,
                          block.plotPreview.source === 'vector'
                            ? { plotTrace: 'arrow' }
                            : undefined,
                        );
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    {t('m.expandPlot')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {!editing && (
          <>
            {block.comment && commentDraft === null && (
              <button
                type="button"
                role="note"
                className="mt-1 flex w-full items-start gap-1.5 rounded-lg px-1 py-0.5 text-left text-[12px] leading-5 text-[var(--ink-soft)] hover:bg-[var(--accent-soft)] cursor-pointer"
                title={t('m.commentEdit')}
                onClick={(e) => {
                  e.stopPropagation();
                  setCommentDraft(block.comment ?? '');
                }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <span className="mt-0.5 shrink-0 text-[var(--faint)]" aria-hidden="true">
                  <IComment />
                </span>
                <span className="break-words">{block.comment}</span>
              </button>
            )}
            {commentDraft !== null && (
              <div
                className="mt-1 flex items-center gap-1"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <span className="shrink-0 text-[var(--faint)]" aria-hidden="true">
                  <IComment />
                </span>
                <input
                  autoFocus
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      saveComment();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setCommentDraft(null);
                    }
                    e.stopPropagation();
                  }}
                  placeholder={t('m.notePh')}
                  aria-label={t('m.comment')}
                  className="min-w-0 flex-1 min-h-[28px] rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2 text-[12px] text-[var(--ink)] outline-none focus:border-[var(--accent-line)] select-text"
                />
                <button
                  type="button"
                  className="p-1 text-[var(--ok)] cursor-pointer"
                  onClick={saveComment}
                  title={t('m.commentSave')}
                  aria-label={t('m.commentSave')}
                >
                  <ICheck />
                </button>
                <button
                  type="button"
                  className="p-1 text-[var(--faint)] hover:text-[var(--danger)] cursor-pointer"
                  onClick={() => setCommentDraft(null)}
                  title={t('m.commentCancel')}
                  aria-label={t('m.commentCancel')}
                >
                  <IX />
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {ctx &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-50 print:hidden"
              aria-hidden="true"
              onContextMenu={(e) => {
                e.preventDefault();
                setCtx(null);
              }}
              onClick={() => setCtx(null)}
              onPointerDown={(e) => e.stopPropagation()}
            />
            <div
              ref={ctxRef}
              role="menu"
              aria-label={t('m.actions')}
              className="fixed z-50 min-w-[220px] rounded-xl border border-[var(--line)] bg-[var(--sheet)] p-1 shadow-xl print:hidden"
              style={{ left: ctx.x, top: ctx.y }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setCtx(null);
                  return;
                }
                if (
                  e.key === 'ArrowDown' ||
                  e.key === 'ArrowUp' ||
                  e.key === 'Home' ||
                  e.key === 'End'
                ) {
                  const items = Array.from(
                    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]'),
                  );
                  if (!items.length) return;
                  e.preventDefault();
                  const at = items.indexOf(document.activeElement as HTMLButtonElement);
                  const next =
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? items.length - 1
                        : e.key === 'ArrowDown'
                          ? (at + 1) % items.length
                          : (at - 1 + items.length) % items.length;
                  items[next].focus();
                }
                e.stopPropagation();
              }}
            >
              <CtxItem
                label={t('m.ctxEdit')}
                firstRef={ctxFirstRef}
                onRun={() => {
                  setCtx(null);
                  startEdit();
                }}
              />
              <CtxItem
                label={t('m.comment')}
                onRun={() => {
                  setCtx(null);
                  setCommentDraft(block.comment ?? '');
                }}
              />
              {block.plotPreview && !block.error && (
                <CtxItem
                  label={t('m.expandPlot')}
                  onRun={() => {
                    setCtx(null);
                    if (block.plotPreview)
                      addPlotBlock(
                        block.x,
                        block.y + 260,
                        block.plotPreview.expr,
                        block.plotPreview.source === 'vector' ? { plotTrace: 'arrow' } : undefined,
                      );
                  }}
                />
              )}
              {block.visualize && (
                <CtxItem
                  label={t('m.visualize')}
                  onRun={() => {
                    setCtx(null);
                    doVisualize();
                  }}
                />
              )}
              <CtxItem
                label={t('m.copyTex')}
                onRun={() => {
                  setCtx(null);
                  doCopyTex();
                }}
              />
              <CtxItem
                label={block.disabled ? t('m.enable') : t('m.disable')}
                onRun={() => {
                  setCtx(null);
                  toggleBlockDisabled(block.id);
                }}
              />
              <div className="menu-sep" role="separator" />
              <CtxItem
                label={t('m.visLabel', { v: t('m.visShow') })}
                checked={(block.visibility ?? 'show') === 'show'}
                onRun={() => {
                  setCtx(null);
                  setBlockVisibility(block.id, 'show');
                }}
              />
              <CtxItem
                label={t('m.visLabel', { v: t('m.visHide') })}
                checked={block.visibility === 'hide'}
                onRun={() => {
                  setCtx(null);
                  setBlockVisibility(block.id, 'hide');
                }}
              />
              <CtxItem
                label={t('m.visLabel', { v: t('m.visInput') })}
                checked={block.visibility === 'input'}
                onRun={() => {
                  setCtx(null);
                  setBlockVisibility(block.id, 'input');
                }}
              />
              <CtxItem
                label={t('m.visLabel', { v: t('m.visResult') })}
                checked={block.visibility === 'result'}
                onRun={() => {
                  setCtx(null);
                  setBlockVisibility(block.id, 'result');
                }}
              />
              <div className="menu-sep" role="separator" />
              <CtxItem
                label={t('m.ctxInsertBelow')}
                onRun={() => {
                  setCtx(null);
                  addBlock(block.x, block.y + 72);
                }}
              />
              <CtxItem
                label={t('m.deleteBlock')}
                danger
                onRun={() => {
                  setCtx(null);
                  removeBlock(block.id);
                }}
              />
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

function CtxItem({
  label,
  onRun,
  danger,
  checked,
  firstRef,
}: {
  label: string;
  onRun: () => void;
  danger?: boolean;
  checked?: boolean;
  firstRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={firstRef}
      type="button"
      role={checked == null ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      className={`w-full text-left px-3 min-h-[34px] py-1.5 rounded-lg text-[13px] cursor-pointer hover:bg-[var(--accent-line)]/15 ${
        danger ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
      }`}
      onClick={onRun}
    >
      <span className="inline-flex w-4 shrink-0 justify-center" aria-hidden="true">
        {checked ? (
          <span className="text-[var(--accent)]">
            <ICheck />
          </span>
        ) : null}
      </span>
      {label}
    </button>
  );
}

export default memo(MathBlockView);
