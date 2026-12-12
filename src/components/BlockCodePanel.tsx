/**
 * BlockCodePanel — «Показать код» для блоков разных типов (MATLAB-паттерн:
 * настроил мышью → получил воспроизводимый текст). Кнопка-переключатель,
 * панель с кодом, копированием и необязательным дублированием блока.
 */
import { useState } from 'react';
import { copyTextToClipboard } from '../lib/exportFiles';
import { t } from '../i18n';

interface Props {
  code: string;
  onDuplicate?: () => void;
  className?: string;
}

export default function BlockCodePanel({ code, onDuplicate, className = '' }: Props) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  return (
    <div className={className}>
      <button
        type="button"
        className="inline-flex items-center gap-1 min-h-[32px] px-2 rounded-lg cursor-pointer text-[12px]"
        style={{
          background: open ? 'var(--accent-soft)' : 'transparent',
          color: open ? 'var(--accent-ink)' : 'inherit',
        }}
        aria-expanded={open}
        title={t('p2.codeHint')}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {'</>'}
        <span>{t('p2.showCode')}</span>
      </button>
      {open && (
        <div className="mt-1 rounded-lg border border-[var(--line)] bg-[var(--input-bg)] p-2 print:hidden">
          <pre
            className="max-h-[160px] overflow-auto whitespace-pre-wrap text-[11px] leading-5 text-[var(--ink)] select-text"
            title={t('p2.codeHint')}
          >
            {code}
          </pre>
          <div className="mt-1.5 flex items-center gap-2">
            <button
              type="button"
              className="min-h-[32px] px-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)] text-[12px] cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                void copyTextToClipboard(code).then((ok) => {
                  if (!ok) return;
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                });
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {copied ? t('p2.copied') : t('p2.copyCode')}
            </button>
            {onDuplicate && (
              <button
                type="button"
                className="min-h-[32px] px-2.5 rounded-lg border border-[var(--line)] text-[12px] text-[var(--ink-soft)] cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  onDuplicate();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                title={t('p2.duplicate')}
              >
                {t('p2.duplicate')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
