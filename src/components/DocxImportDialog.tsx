import { useMemo, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { notify } from '../store/uiStore';
import { t } from '../i18n';
import { IFormula, IGrid, IBlank, ITable, IWarn, IX } from './Icon';
import { useDialogFocus } from './useDialogFocus';
import { docxToImport, type DocxImportOptions, type DocxParseResult } from '../lib/docxImport';

interface DocxImportDialogProps {
  fileName: string;
  parsed: DocxParseResult;
  onClose: () => void;
}

function notesText(notes: string[]): string {
  if (!notes.length) return '';
  const head = notes.slice(0, 12).join('\n');
  const tail = notes.length > 12 ? `\n… (+${notes.length - 12})` : '';
  return t('import.notes', { notes: head + tail });
}

/**
 * Диалог импорта Word: пользователь выбирает, какие слои отчёта перенести.
 * Парсинг уже выполнен (parseDocxFile), здесь только галочки и предпросмотр.
 */
export default function DocxImportDialog({ fileName, parsed, onClose }: DocxImportDialogProps) {
  // подписка ради перерендера при смене языка
  useCanvasStore((s) => s.lang);

  const [options, setOptions] = useState<Required<DocxImportOptions>>({
    headings: parsed.stats.headings > 0,
    text: parsed.stats.paragraphs > 0,
    lists: parsed.stats.lists > 0,
    formulas: parsed.stats.equations > 0,
    tables: parsed.stats.tables > 0,
  });
  const cardRef = useRef<HTMLDivElement>(null);
  useDialogFocus(cardRef, onClose);

  const toggle = (key: keyof DocxImportOptions) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const preview = useMemo(() => docxToImport(parsed, options), [parsed, options]);
  const selectedCategories = Object.values(options).filter(Boolean).length;
  const canImport = preview.blocks.length > 0 && selectedCategories > 0;

  const doImport = () => {
    if (!canImport) return;
    if (preview.blocks.length > 500) {
      notify(t('import.tooMany', { n: preview.blocks.length }));
      return;
    }
    const n = useCanvasStore.getState().appendImportedBlocks(preview.blocks);
    notify(t('docx.imported', { n, notes: notesText(preview.notes) }));
    onClose();
  };

  const categories: Array<{
    key: keyof DocxImportOptions;
    label: string;
    hint: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      key: 'headings',
      label: t('docx.headings'),
      hint: t('docx.headingsHint'),
      count: parsed.stats.headings,
      icon: <IGrid />,
    },
    {
      key: 'text',
      label: t('docx.text'),
      hint: t('docx.textHint'),
      count: parsed.stats.paragraphs,
      icon: <IBlank />,
    },
    {
      key: 'lists',
      label: t('docx.lists'),
      hint: t('docx.listsHint'),
      count: parsed.stats.lists,
      icon: <IGrid />,
    },
    {
      key: 'formulas',
      label: t('docx.formulas'),
      hint: t('docx.formulasHint', {
        omml: parsed.stats.ommlFormulas,
        text: parsed.stats.textFormulas,
      }),
      count: parsed.stats.equations,
      icon: <IFormula />,
    },
    {
      key: 'tables',
      label: t('docx.tables'),
      hint: t('docx.tablesHint'),
      count: parsed.stats.tables,
      icon: <ITable />,
    },
  ];

  const ghostBtn =
    'inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-[var(--chrome-line)] text-[13px] text-[var(--chrome-soft)] hover:text-[var(--chrome-ink)] cursor-pointer transition-colors duration-150 ease-out active:scale-[0.97] disabled:opacity-50 disabled:cursor-default';

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" role="presentation">
      <div
        className="welcome-backdrop absolute inset-0 bg-black/45"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('docx.title')}
        tabIndex={-1}
        className="welcome-card relative w-[640px] max-w-full max-h-[92dvh] overflow-y-auto rounded-[18px] border border-[var(--chrome-line)] bg-[var(--chrome)] text-[var(--chrome-ink)] px-7 py-6 shadow-2xl outline-none"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('ui.close')}
          title={t('ui.close')}
          className="nya-tbtn absolute right-3 top-3 z-10 w-8 h-8"
        >
          <IX />
        </button>

        <div className="flex items-start gap-3 pr-8">
          <span className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden>
            <IFormula />
          </span>
          <div className="min-w-0">
            <div className="font-semibold tracking-tight text-[19px]">{t('docx.title')}</div>
            <p className="text-[13px] leading-5 text-[var(--chrome-soft)] mt-1.5 break-all">
              {fileName}
            </p>
          </div>
        </div>

        <p className="text-[12px] leading-5 text-[var(--chrome-soft)] mt-4">{t('docx.subtitle')}</p>

        <div className="mt-4 rounded-xl border border-[var(--chrome-line)] overflow-hidden">
          {categories.map((cat) => {
            const disabled = cat.count === 0;
            return (
              <label
                key={cat.key}
                className={`flex items-start gap-3 px-3.5 py-2.5 border-b border-[var(--chrome-line)] last:border-b-0 transition-colors ${
                  disabled
                    ? 'opacity-55 cursor-default'
                    : 'cursor-pointer hover:bg-[var(--accent-line)]/10'
                }`}
              >
                <input
                  type="checkbox"
                  checked={options[cat.key]}
                  disabled={disabled}
                  onChange={() => toggle(cat.key)}
                  className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span className="mt-0.5 shrink-0 text-[var(--chrome-soft)]" aria-hidden>
                  {cat.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-medium">{cat.label}</span>
                    <span className="text-[12px] tabular-nums text-[var(--chrome-soft)]">
                      {cat.count}
                    </span>
                  </span>
                  <span className="block text-[11px] leading-4 text-[var(--chrome-soft)] mt-0.5">
                    {cat.hint}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] leading-4 text-[var(--chrome-soft)]">
          <span>{t('docx.images', { n: parsed.stats.images })}</span>
          {parsed.stats.objects > 0 && (
            <span>{t('docx.objects', { n: parsed.stats.objects })}</span>
          )}
        </div>

        <div className="mt-4 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)]/35 px-3.5 py-3">
          <div className="flex items-center gap-2 text-[12px] leading-5 text-[var(--chrome-soft)]">
            <span className="text-[var(--accent)]" aria-hidden>
              <IWarn />
            </span>
            <span>{t('docx.resultHint')}</span>
          </div>
          <div className="mt-1 text-[12px] text-[var(--chrome-soft)]">
            {t('docx.preview', { n: preview.blocks.length })}
          </div>
        </div>

        {preview.notes.length > 0 && (
          <ul className="mt-3 space-y-1 text-[11px] leading-4 text-[var(--chrome-soft)]">
            {preview.notes.slice(0, 4).map((note, i) => (
              <li key={i} className="flex gap-1.5">
                <span aria-hidden>•</span>
                <span>{note}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>
            {t('ui.cancel')}
          </button>
          <button
            type="button"
            onClick={doImport}
            disabled={!canImport}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-4 rounded-lg border border-[var(--accent-line)] bg-[var(--accent)] text-[13px] font-medium text-[var(--accent-ink)] cursor-pointer transition-opacity duration-150 active:scale-[0.97] disabled:opacity-45 disabled:cursor-default"
          >
            {t('docx.import')}
          </button>
        </div>
      </div>
    </div>
  );
}
