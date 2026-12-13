/**
 * ReferenceBook — встроенный справочник функций, формул и шаблонов.
 *
 * Один поиск по всему каталогу из SQLite и встроенных описаний: функция
 * вставляется как заготовка вызова, формула и шаблон — готовыми блоками.
 * Открывается из «Справки» и Ctrl+K.
 */
import { useMemo, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { listFuncDocs } from '../lib/funcDoc';
import { listFormulas, listFormulaSections, listSnippets, listTemplates } from '../lib/db';
import { fuzzyScore } from '../lib/assistant';
import { evaluateExample } from '../lib/exampleEval';
import { t } from '../i18n';
import { useDialogFocus } from './useDialogFocus';
import { useDocScope } from './useDocScope';
import { IFormula, IPlay, IX } from './Icon';

type Tab = 'functions' | 'formulas' | 'templates';

interface Entry {
  key: string;
  title: string;
  sub: string;
  badge?: string;
  /** Что запустить кнопкой «Попробовать» (нет — пример недоступен). */
  example?: string;
  run: () => void;
}

const CONSTANTS = new Set(['pi', 'e', 'Infinity']);

export default function ReferenceBook() {
  const setOpen = useCanvasStore((s) => s.setReferenceOpen);
  const insertTemplate = useCanvasStore((s) => s.insertTemplate);
  const lang = useCanvasStore((s) => s.lang);
  const [tab, setTab] = useState<Tab>('functions');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  /** Живой пример: выражение и результат/ошибка прямо в диалоге. */
  const [preview, setPreview] = useState<{
    expr: string;
    result: string;
    error: string | null;
  } | null>(null);
  const blocks = useCanvasStore((s) => s.blocks);
  const scope = useDocScope(blocks);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDialogFocus(dialogRef, close, true, 'input[data-ref-search]');

  /** Код-пример из сниппетов БД по имени функции (первый вызов в сниппете). */
  const snippets = useMemo(() => {
    const map = new Map<string, string>();
    try {
      for (const s of listSnippets()) {
        const first = s.code.split('\n')[0]?.trim() ?? '';
        const m = /^(?:[A-Za-z_]\w*\s*:=\s*)?([A-Za-z_]\w*)\s*\(/.exec(first);
        if (m && !map.has(m[1] as string)) map.set(m[1] as string, s.code);
      }
    } catch {
      /* БД ещё не готова */
    }
    return map;
  }, []);

  /** Посчитать пример в копии scope документа, не меняя лист. */
  const runExample = (expr: string): void => {
    const r = evaluateExample(expr, scope);
    setPreview({ expr, result: r.result, error: r.error });
  };

  const entries = useMemo<Entry[]>(() => {
    try {
      if (tab === 'functions') {
        return listFuncDocs(lang).map((d) => ({
          key: `fn-${d.name}`,
          title: d.name,
          sub: d.syntax,
          example: snippets.get(d.name),
          run: () => {
            const st = useCanvasStore.getState();
            st.addBlock(
              st.cross.x,
              st.cross.y,
              CONSTANTS.has(d.name) ? d.name : `${d.name}(`,
              true,
            );
          },
        }));
      }
      if (tab === 'formulas') {
        const sections = new Map(listFormulaSections().map((s) => [s.id, s.label]));
        return listFormulas().map((f) => ({
          key: `fm-${f.id}`,
          title: f.label[lang],
          sub: f.code.replace(/\n/g, ' · ').slice(0, 160),
          badge: sections.get(f.section)?.[lang],
          example: f.code,
          run: () => {
            const st = useCanvasStore.getState();
            st.addBlock(st.cross.x, st.cross.y, f.code, false);
          },
        }));
      }
      return listTemplates().map((tpl) => ({
        key: `tp-${tpl.id}`,
        title: tpl.title[lang],
        sub: tpl.desc[lang],
        badge: tpl.section,
        run: () => insertTemplate(tpl.id),
      }));
    } catch {
      return [];
    }
  }, [tab, lang, insertTemplate, snippets]);

  const ranked = useMemo(() => {
    const q = query.trim();
    if (!q) return entries.slice(0, 150);
    return entries
      .map((e) => ({ e, s: Math.max(fuzzyScore(q, e.title), fuzzyScore(q, e.sub) * 0.5) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 150)
      .map((x) => x.e);
  }, [entries, query]);

  const pick = (entry: Entry | undefined) => {
    if (!entry) return;
    entry.run();
    close();
  };

  const move = (delta: number) => {
    if (!ranked.length) return;
    const next = (active + delta + ranked.length) % ranked.length;
    setActive(next);
    requestAnimationFrame(() => {
      listRef.current
        ?.querySelector<HTMLElement>(`[data-idx="${next}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    });
  };

  const tabBtn = (id: Tab, label: string) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      className={`min-h-[32px] rounded-lg px-2.5 text-[12px] cursor-pointer ${
        tab === id
          ? 'bg-[var(--accent-soft)] text-[var(--accent-line)]'
          : 'text-[var(--ink-soft)] hover:bg-[var(--accent-soft)]/50'
      }`}
      onClick={() => {
        setTab(id);
        setQuery('');
        setActive(0);
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      className="welcome-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('ref.title')}
        tabIndex={-1}
        className="flex max-h-[82vh] w-[min(720px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--sheet)] text-[var(--ink)] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2.5">
          <span className="text-[var(--accent-line)]" aria-hidden="true">
            <IFormula />
          </span>
          <span className="text-[14px] font-semibold">{t('ref.title')}</span>
          <button
            type="button"
            className="nya-tbtn ml-auto h-8 w-8"
            onClick={close}
            aria-label={t('prob.close')}
            title={t('prob.close')}
          >
            <IX />
          </button>
        </div>

        <div className="flex flex-col gap-2 px-4 py-2.5">
          <input
            data-ref-search
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                move(1);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                move(-1);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                pick(ranked[active]);
              }
            }}
            placeholder={t('ref.search')}
            aria-label={t('ref.search')}
            className="min-h-[34px] w-full rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2.5 text-[13px] text-[var(--ink)] outline-none focus:border-[var(--accent-line)] select-text"
          />
          <div
            className="flex flex-wrap items-center gap-1"
            role="tablist"
            aria-label={t('ref.title')}
          >
            {tabBtn('functions', t('ref.functions'))}
            {tabBtn('formulas', t('ref.formulas'))}
            {tabBtn('templates', t('ref.templates'))}
            <span className="ml-auto text-[11px] text-[var(--faint)]">{t('ref.hint')}</span>
          </div>
        </div>

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--line)]">
          {ranked.length === 0 ? (
            <div className="px-4 py-6 text-center text-[13px] text-[var(--faint)]">
              {t('ref.empty')}
            </div>
          ) : (
            ranked.map((entry, idx) => (
              <div
                key={entry.key}
                data-idx={idx}
                onMouseEnter={() => setActive(idx)}
                className={`flex items-center gap-1 pr-2 ${
                  idx === active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--accent-soft)]/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => pick(entry)}
                  className="flex min-w-0 flex-1 items-baseline gap-2 px-4 py-2 text-left cursor-pointer"
                >
                  <span className="w-[190px] shrink-0 truncate font-mono text-[13px] text-[var(--ink)]">
                    {entry.title}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--ink-soft)]">
                    {entry.sub}
                  </span>
                  {entry.badge && (
                    <span className="shrink-0 rounded bg-[var(--chrome)] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-[var(--faint)]">
                      {entry.badge}
                    </span>
                  )}
                </button>
                {entry.example && (
                  <button
                    type="button"
                    onClick={() => runExample(entry.example as string)}
                    className="nya-tbtn h-7 w-7 shrink-0"
                    aria-label={t('ref.tryIt')}
                    title={t('ref.tryIt')}
                  >
                    <IPlay />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {preview && (
          <div className="border-t border-[var(--line)] bg-[var(--input-bg)] px-4 py-2">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-[var(--faint)]">
              {t('ref.example')}
              <button
                type="button"
                className="nya-tbtn ml-auto h-6 w-6"
                onClick={() => setPreview(null)}
                aria-label={t('prob.close')}
                title={t('prob.close')}
              >
                <IX />
              </button>
            </div>
            <pre className="mt-1 max-h-[90px] overflow-auto whitespace-pre-wrap font-mono text-[11px] text-[var(--ink-soft)]">
              {preview.expr}
            </pre>
            <div
              className={`font-mono text-[13px] ${
                preview.error ? 'text-[var(--danger)]' : 'text-[var(--ok)]'
              }`}
            >
              {preview.error ? `⚠ ${preview.error}` : `= ${preview.result}`}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
