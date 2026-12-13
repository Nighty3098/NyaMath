/**
 * CodeExportDialog — экспорт листа в C / Python / MATLAB.
 *
 * Показывает сгенерированный код с вкладками языков, копированием и
 * скачиванием файла. Сам генератор — lib/codeGen (AST mathjs).
 */
import { useMemo, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { blocksToCode, type CodeLang } from '../lib/codeGen';
import { copyTextToClipboard, downloadTextFile } from '../lib/exportFiles';
import { t } from '../i18n';
import { useDialogFocus } from './useDialogFocus';
import { ICheck, ICopy, ISave, IX } from './Icon';

const LANGS: Array<{ id: CodeLang; label: string; ext: string; mime: string }> = [
  { id: 'python', label: 'Python', ext: 'py', mime: 'text/x-python;charset=utf-8' },
  { id: 'matlab', label: 'MATLAB', ext: 'm', mime: 'text/x-matlab;charset=utf-8' },
  { id: 'c', label: 'C', ext: 'c', mime: 'text/x-c;charset=utf-8' },
];

export default function CodeExportDialog() {
  const setOpen = useCanvasStore((s) => s.setCodeExportOpen);
  const blocks = useCanvasStore((s) => s.blocks);
  const [lang, setLang] = useState<CodeLang>('python');
  const [copied, setCopied] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDialogFocus(dialogRef, close);
  const code = useMemo(() => blocksToCode(blocks, lang), [blocks, lang]);
  const meta = LANGS.find((l) => l.id === lang) ?? LANGS[0]!;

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
        aria-label={t('code.title')}
        tabIndex={-1}
        className="flex max-h-[84vh] w-[min(760px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--sheet)] text-[var(--ink)] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2.5">
          <span className="text-[var(--accent-line)]" aria-hidden="true">
            <ISave />
          </span>
          <span className="text-[14px] font-semibold">{t('code.title')}</span>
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

        <div className="flex flex-wrap items-center gap-1 border-b border-[var(--line)] px-4 py-2">
          <div role="tablist" aria-label={t('code.title')} className="flex gap-1">
            {LANGS.map((l) => (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={lang === l.id}
                className={`min-h-[32px] rounded-lg px-2.5 text-[12px] cursor-pointer ${
                  lang === l.id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-line)]'
                    : 'text-[var(--ink-soft)] hover:bg-[var(--accent-soft)]/50'
                }`}
                onClick={() => setLang(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              className="nya-tbtn h-8 px-2 text-[12px] gap-1"
              onClick={() => {
                void copyTextToClipboard(code).then((ok) => {
                  if (!ok) return;
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                });
              }}
            >
              {copied ? <ICheck /> : <ICopy />}
              {copied ? t('code.copied') : t('code.copy')}
            </button>
            <button
              type="button"
              className="nya-tbtn h-8 px-2 text-[12px] gap-1"
              onClick={() => downloadTextFile(`nyamath-sheet.${meta.ext}`, code, meta.mime)}
            >
              <ISave /> {meta.ext.toUpperCase()}
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-[var(--input-bg)] p-3">
          <pre className="whitespace-pre text-[12px] leading-5 text-[var(--ink)] select-text">
            {code}
          </pre>
        </div>
        <div className="border-t border-[var(--line)] px-4 py-2 text-[11px] text-[var(--faint)]">
          {t('code.hint')}
        </div>
      </div>
    </div>
  );
}
