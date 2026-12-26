/**
 * FormulaSolverDialog — «выбрал формулу → ввёл известные → решил относительно
 * неизвестной» со связкой переменных между формулами (fxSolver-сценарий).
 *
 * Значения переменных живут в одном словаре на диалог: решил формулу A для `x`,
 * перешёл в связанную формулу B — `x` уже подставлен. Результат можно вставить
 * в лист как набор определений.
 */
import { useMemo, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { listFormulaSections, listFormulas, type Formula } from '../lib/db';
import { formulaVariables, solveFormula, type FormulaSolveResult } from '../lib/formulaSolver';
import { t } from '../i18n';
import { useDialogFocus } from './useDialogFocus';
import { ICheck, IFormula, IPlay, IX } from './Icon';

export default function FormulaSolverDialog() {
  const setOpen = useCanvasStore((s) => s.setFormulaSolverOpen);
  const lang = useCanvasStore((s) => s.lang);
  const dialogRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDialogFocus(dialogRef, close, true, 'input[data-fs-search]');

  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const [known, setKnown] = useState<Record<string, string>>({});
  const [result, setResult] = useState<FormulaSolveResult | null>(null);

  const formulas = useMemo<Formula[]>(() => {
    try {
      return listFormulas();
    } catch {
      return [];
    }
  }, []);
  const sections = useMemo(() => {
    try {
      return new Map(listFormulaSections().map((s) => [s.id, s.label[lang]]));
    } catch {
      return new Map<string, string>();
    }
  }, [lang]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return formulas;
    return formulas.filter(
      (f) =>
        f.label[lang].toLowerCase().includes(q) ||
        f.hint[lang].toLowerCase().includes(q) ||
        f.code.toLowerCase().includes(q),
    );
  }, [formulas, query, lang]);

  const selected = formulas.find((f) => f.id === selectedId) ?? null;
  const vars = useMemo(() => {
    if (!selected) return [];
    const fromDb = (selected.vars ?? []).map((v) => v.name);
    return fromDb.length ? fromDb : formulaVariables(selected.code);
  }, [selected]);

  const linked = useMemo(() => {
    if (!target || !selected) return [];
    return formulas
      .filter(
        (f) =>
          f.id !== selected.id &&
          ((f.vars ?? []).some((v) => v.name === target) ||
            formulaVariables(f.code).includes(target)),
      )
      .slice(0, 8);
  }, [formulas, target, selected]);

  const pick = (f: Formula) => {
    setSelectedId(f.id);
    setTarget('');
    setResult(null);
  };

  const solve = () => {
    if (!selected || !target) return;
    const nums: Record<string, number> = {};
    for (const [k, v] of Object.entries(known)) {
      const n = Number(v);
      if (v.trim() !== '' && Number.isFinite(n)) nums[k] = n;
    }
    const r = solveFormula(selected.code, target, nums);
    setResult(r);
    if (r.ok && r.value !== null) {
      setKnown((prev) => ({ ...prev, [target]: String(Number(r.value!.toPrecision(12))) }));
    }
  };

  const insert = () => {
    const st = useCanvasStore.getState();
    const entries = Object.entries(known).filter(([, v]) => v.trim() !== '');
    entries.forEach(([k, v], idx) => {
      st.addBlock(st.cross.x, st.cross.y + idx * 72, `${k} := ${v}`);
    });
    close();
  };

  const inputCls =
    'min-w-0 flex-1 min-h-[30px] rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2 text-[13px] text-[var(--ink)] outline-none focus:border-[var(--accent-line)] select-text';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4"
      role="presentation"
    >
      <div
        className="welcome-backdrop absolute inset-0 bg-black/45"
        onPointerDown={close}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('fs.title')}
        tabIndex={-1}
        className="relative z-10 flex h-[min(680px,84vh)] w-[min(1000px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--sheet)] text-[var(--ink)] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2.5">
          <span className="text-[var(--accent-line)]" aria-hidden="true">
            <IFormula />
          </span>
          <span className="text-[14px] font-semibold">{t('fs.title')}</span>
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

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="flex min-h-[140px] shrink-0 flex-col border-b border-[var(--line)] md:min-h-0 md:w-[300px] md:border-b-0 md:border-r">
            <div className="p-2">
              <input
                data-fs-search
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('fs.search')}
                aria-label={t('fs.search')}
                className={inputCls + ' w-full'}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {filtered.length === 0 ? (
                <div className="px-3 py-2 text-[12px] text-[var(--faint)]">{t('fs.empty')}</div>
              ) : (
                filtered.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => pick(f)}
                    className={`w-full px-3 py-1.5 text-left cursor-pointer ${
                      f.id === selectedId
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-line)]'
                        : 'hover:bg-[var(--accent-soft)]/50'
                    }`}
                  >
                    <div className="truncate text-[13px]">{f.label[lang]}</div>
                    <div className="truncate text-[10px] uppercase tracking-wide text-[var(--faint)]">
                      {sections.get(f.section) ?? f.section}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {!selected ? (
              <div className="text-[13px] text-[var(--faint)]">{t('fs.pick')}</div>
            ) : (
              <div className="flex flex-col gap-3">
                <div>
                  <div className="text-[15px] font-semibold">{selected.label[lang]}</div>
                  <div className="text-[12px] text-[var(--ink-soft)]">{selected.hint[lang]}</div>
                </div>

                <pre className="max-h-[120px] overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--line)] bg-[var(--input-bg)] p-2 font-mono text-[12px] leading-5">
                  {selected.code}
                </pre>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[var(--faint)]">
                    <span>{t('fs.vars')}</span>
                    <span>{t('fs.target')}</span>
                  </div>
                  {vars.length === 0 && (
                    <div className="text-[12px] text-[var(--faint)]">{t('fs.noVars')}</div>
                  )}
                  {vars.map((v) => (
                    <div key={v} className="flex items-center gap-2">
                      <span
                        className="w-[92px] shrink-0 truncate font-mono text-[12px] text-[var(--ink)]"
                        title={v}
                      >
                        {v}
                      </span>
                      <input
                        value={known[v] ?? ''}
                        onChange={(e) => setKnown((prev) => ({ ...prev, [v]: e.target.value }))}
                        placeholder={t('fs.value')}
                        aria-label={`${v}: ${t('fs.value')}`}
                        className={inputCls}
                      />
                      <input
                        type="radio"
                        name="fs-target"
                        checked={target === v}
                        onChange={() => setTarget(v)}
                        aria-label={`${t('fs.target')}: ${v}`}
                        className="h-4 w-4 shrink-0 accent-[var(--accent-line)]"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="nya-tbtn h-8 px-3 gap-1 text-[12px] bg-[var(--accent-soft)] text-[var(--accent-line)]"
                    onClick={solve}
                    disabled={!target}
                  >
                    <IPlay /> {t('fs.solve')}
                  </button>
                  <button
                    type="button"
                    className="nya-tbtn h-8 px-3 text-[12px]"
                    onClick={() => {
                      setKnown({});
                      setResult(null);
                    }}
                  >
                    {t('fs.clear')}
                  </button>
                  <button
                    type="button"
                    className="nya-tbtn ml-auto h-8 px-3 gap-1 text-[12px]"
                    onClick={insert}
                    disabled={Object.values(known).every((v) => v.trim() === '')}
                  >
                    <ICheck /> {t('fs.insert')}
                  </button>
                </div>

                {result && (
                  <div
                    className={`rounded-lg border p-2 text-[13px] ${
                      result.ok
                        ? 'border-[var(--ok)]/40 bg-[var(--ok-bg)]'
                        : 'border-[var(--danger)]/40 bg-[var(--danger-bg)]'
                    }`}
                    role="status"
                  >
                    {result.ok ? (
                      <>
                        <div className="font-mono">
                          {target} = {result.value}
                          {result.values.length > 1
                            ? `  (${t('fs.more')}: ${result.values.join(', ')})`
                            : ''}
                        </div>
                        {result.expression && (
                          <div className="mt-0.5 font-mono text-[11px] text-[var(--ink-soft)]">
                            {target} = {result.expression}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-[var(--danger)]">{result.error}</div>
                    )}
                  </div>
                )}

                {linked.length > 0 && (
                  <div>
                    <div className="mb-1 text-[11px] uppercase tracking-wider text-[var(--faint)]">
                      {t('fs.linked')}: {target}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {linked.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => pick(f)}
                          className="nya-tbtn h-7 px-2 text-[11px]"
                          title={f.hint[lang]}
                        >
                          {f.label[lang]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="border-t border-[var(--line)] px-4 py-2 text-[11px] text-[var(--faint)]">
          {t('fs.hint')}
        </div>
      </div>
    </div>
  );
}
