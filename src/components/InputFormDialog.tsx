/**
 * InputFormDialog — лист как форма ввода для заказчика (Calcpad `?`).
 *
 * Слева входы листа (слайдеры и простые числовые присваивания) с полями,
 * справа живые результаты. Значения применяются к настоящим блокам, поэтому
 * лист пересчитывается как обычно; сам редактор не нужен.
 */
import { useMemo, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { formModel, type FormInput } from '../lib/inputForm';
import { t } from '../i18n';
import { useDialogFocus } from './useDialogFocus';
import { ICheck, ITable, IX } from './Icon';

export default function InputFormDialog() {
  const setOpen = useCanvasStore((s) => s.setInputFormOpen);
  const blocks = useCanvasStore((s) => s.blocks);
  const dialogRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDialogFocus(dialogRef, close);

  const model = useMemo(() => formModel(blocks), [blocks]);
  /** Только отредактированные поля: остальные показывают значение из блока. */
  const [edited, setEdited] = useState<Record<string, string>>({});
  const valueOf = (i: FormInput): string => edited[i.id] ?? String(i.value);

  const apply = (i: FormInput, value?: string): void => {
    const raw = (value ?? valueOf(i)).trim();
    const n = Number(raw);
    if (!raw || !Number.isFinite(n)) return;
    const st = useCanvasStore.getState();
    if (i.kind === 'slider') st.setSliderValue(i.id, n);
    else st.updateInput(i.id, `${i.name} := ${n}${i.unit ? ` ${i.unit}` : ''}`);
    setEdited((prev) => ({ ...prev, [i.id]: String(n) }));
  };
  const applyAll = (): void => {
    for (const i of model.inputs) apply(i);
  };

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
        aria-label={t('form.title')}
        tabIndex={-1}
        className="flex max-h-[84vh] w-[min(860px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--sheet)] text-[var(--ink)] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2.5">
          <span className="text-[var(--accent-line)]" aria-hidden="true">
            <ITable />
          </span>
          <span className="text-[14px] font-semibold">{t('form.title')}</span>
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

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-0 md:grid-cols-2">
          <div className="flex min-h-0 flex-col border-b border-[var(--line)] md:border-b-0 md:border-r">
            <div className="px-4 pt-2 text-[11px] uppercase tracking-wider text-[var(--faint)]">
              {t('form.inputs')}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {model.inputs.length === 0 ? (
                <div className="text-[12px] text-[var(--faint)]">{t('form.emptyInputs')}</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {model.inputs.map((i) => (
                    <div key={i.id} className="flex items-center gap-2">
                      <span
                        className="w-[110px] shrink-0 truncate font-mono text-[12px]"
                        title={i.name}
                      >
                        {i.name}
                      </span>
                      <input
                        type="number"
                        step="any"
                        value={valueOf(i)}
                        onChange={(e) => setEdited((prev) => ({ ...prev, [i.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') apply(i);
                          e.stopPropagation();
                        }}
                        onBlur={() => apply(i)}
                        aria-label={`${i.name}: ${t('fs.value')}`}
                        className="min-w-0 flex-1 min-h-[30px] rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2 text-[13px] text-[var(--ink)] outline-none focus:border-[var(--accent-line)] select-text"
                      />
                      <span className="w-[52px] shrink-0 truncate text-[11px] text-[var(--faint)]">
                        {i.unit}
                      </span>
                      <button
                        type="button"
                        className="nya-tbtn h-7 w-7 shrink-0"
                        onClick={() => apply(i)}
                        aria-label={t('form.apply')}
                        title={t('form.apply')}
                      >
                        <ICheck />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-col">
            <div className="px-4 pt-2 text-[11px] uppercase tracking-wider text-[var(--faint)]">
              {t('form.results')}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {model.outputs.length === 0 ? (
                <div className="text-[12px] text-[var(--faint)]">{t('form.emptyResults')}</div>
              ) : (
                <div className="flex flex-col gap-1">
                  {model.outputs.map((o) => (
                    <div key={o.id} className="flex items-baseline gap-2 text-[12px]">
                      <span
                        className="w-[120px] shrink-0 truncate font-mono text-[var(--ink-soft)]"
                        title={o.label}
                      >
                        {o.label}
                      </span>
                      <span
                        className="min-w-0 flex-1 truncate font-mono text-[var(--ink)]"
                        title={o.value}
                      >
                        {o.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-2">
          <button
            type="button"
            className="nya-tbtn h-8 px-3 gap-1 text-[12px] bg-[var(--accent-soft)] text-[var(--accent-line)]"
            onClick={applyAll}
            disabled={!model.inputs.length}
          >
            <ICheck /> {t('form.applyAll')}
          </button>
          <button
            type="button"
            className="nya-tbtn h-8 px-3 text-[12px]"
            onClick={() => setEdited({})}
          >
            {t('form.reset')}
          </button>
          <span className="ml-auto text-[11px] text-[var(--faint)]">{t('form.hint')}</span>
        </div>
      </div>
    </div>
  );
}
