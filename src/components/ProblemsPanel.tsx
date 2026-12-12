import { useMemo } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { focusBlock } from '../lib/focusBlock';
import { collectProblems, type ProblemItem } from '../lib/problemList';
import { IComment, IWarn, IX } from './Icon';
import { t } from '../i18n';

function Row({ item }: { item: ProblemItem }) {
  const isErr = item.kind === 'error';
  return (
    <button
      type="button"
      onClick={() => focusBlock(item.id)}
      title={t('nv.goto')}
      className="w-full flex items-baseline gap-2 px-3 py-[6px] text-left hover:bg-white/5 cursor-pointer"
    >
      <span
        className={`inline-flex shrink-0 self-center ${
          isErr ? 'text-[var(--danger)]' : 'text-[var(--accent-line)]'
        }`}
        aria-hidden="true"
      >
        {isErr ? <IWarn /> : <IComment />}
      </span>
      <span className="font-mono text-[13px] text-[var(--chrome-ink)] truncate shrink-0 max-w-[40%]">
        {item.snippet}
      </span>
      <span
        className={`text-[13px] truncate flex-1 ${
          isErr ? 'text-[var(--danger)]' : 'text-[var(--ink-soft)]'
        }`}
      >
        {item.text}
      </span>
    </button>
  );
}

/**
 * Панель Problems в духе VS Code: ошибки листа и заметки к блокам
 * с переходом к блоку по клику. Открывается из меню «Вид» или Ctrl+Shift+M.
 */
export default function ProblemsPanel({ onClose }: { onClose: () => void }) {
  const blocks = useCanvasStore((s) => s.blocks);
  useCanvasStore((s) => s.lang);

  const { errors, notes } = useMemo(() => collectProblems(blocks), [blocks]);

  return (
    <section
      className="shrink-0 max-h-[28vh] flex flex-col bg-[var(--chrome)] border-t border-[var(--chrome-line)] print:hidden"
      aria-label={t('menu.problems')}
    >
      <div className="shrink-0 flex items-center gap-2 px-3 min-h-[34px]">
        <span className="text-[12px] uppercase tracking-wider text-[var(--faint)]">
          {t('menu.problems')} · {errors.length}
          {notes.length > 0 ? ` · ${notes.length}` : ''}
        </span>
        <button
          type="button"
          className="nya-tbtn w-7 h-7 ml-auto"
          onClick={onClose}
          aria-label={t('prob.close')}
          title={t('prob.close')}
        >
          <IX />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto pb-1">
        {errors.length === 0 && notes.length === 0 ? (
          <div className="px-3 py-2 text-[13px] text-[var(--faint)]">{t('prob.empty')}</div>
        ) : (
          <>
            {errors.map((item) => (
              <Row key={item.id} item={item} />
            ))}
            {notes.length > 0 && (
              <>
                {errors.length > 0 && (
                  <div
                    className="mx-3 my-1 border-t border-[var(--chrome-line)]"
                    role="separator"
                  />
                )}
                <div className="px-3 pt-1 pb-0.5 text-[11px] uppercase tracking-wider text-[var(--faint)]">
                  {t('prob.notes')} · {notes.length}
                </div>
                {notes.map((item) => (
                  <Row key={item.id} item={item} />
                ))}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
