import { useEffect, useRef } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { useUiStore, type ToastTone, type UiToast } from '../store/uiStore';
import { t } from '../i18n';
import { ICopy, IX } from './Icon';
import { useDialogFocus } from './useDialogFocus';

const TONE: Record<ToastTone, string> = {
  info: 'var(--accent-line)',
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  error: 'var(--danger)',
};

function Toast({ toast }: { toast: UiToast }) {
  const dismiss = useUiStore((s) => s.dismiss);
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), toast.tone === 'error' ? 6500 : 4200);
    return () => clearTimeout(timer);
  }, [toast.id, toast.tone, dismiss]);

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      className="pointer-events-auto flex items-start gap-2 max-w-[420px] rounded-xl border border-[var(--chrome-line)] border-l-4 bg-[var(--chrome)] px-3 py-2.5 text-[13px] leading-5 text-[var(--chrome-ink)] shadow-2xl"
      style={{ borderLeftColor: TONE[toast.tone] }}
    >
      <span className="min-w-0 whitespace-pre-line">{toast.message}</span>
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        aria-label={t('ui.close')}
        className="-mr-1 -mt-0.5 nya-tbtn w-6 h-6 shrink-0"
      >
        <IX />
      </button>
    </div>
  );
}

function ConfirmDialog() {
  const confirm = useUiStore((s) => s.confirm);
  const answer = useUiStore((s) => s.answer);
  const cardRef = useRef<HTMLDivElement>(null);
  useCanvasStore((s) => s.lang);

  useDialogFocus(cardRef, () => answer(false), !!confirm);
  if (!confirm) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="presentation">
      <div className="welcome-backdrop absolute inset-0 bg-black/45" aria-hidden="true" />
      <div
        ref={cardRef}
        role="alertdialog"
        aria-modal="true"
        aria-label={confirm.message}
        tabIndex={-1}
        className="welcome-card relative w-[440px] max-w-full max-h-[92dvh] overflow-y-auto rounded-[18px] border border-[var(--chrome-line)] bg-[var(--chrome)] px-6 py-5 text-[var(--chrome-ink)] shadow-2xl outline-none"
      >
        <p className="text-[14px] leading-6 whitespace-pre-line">{confirm.message}</p>
        <div className="flex items-center justify-end gap-2 mt-5 pt-4 border-t border-[var(--chrome-line)]">
          <button type="button" onClick={() => answer(false)} className="nya-mbtn">
            {t('ui.cancel')}
          </button>
          <button
            type="button"
            onClick={() => answer(true)}
            className="nya-mbtn border-2 border-[var(--accent-line)] bg-[var(--accent-soft)]"
          >
            {t('ui.ok')}
          </button>
        </div>
      </div>
    </div>
  );
}

function ShareDialog() {
  const share = useUiStore((s) => s.share);
  const closeShare = useUiStore((s) => s.closeShare);
  const notify = useUiStore((s) => s.notify);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  useCanvasStore((s) => s.lang);

  useDialogFocus(cardRef, closeShare, !!share, 'input');
  if (!share) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(share.url);
      notify(t('ui.copied'), 'ok');
      closeShare();
    } catch {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="presentation">
      <div className="welcome-backdrop absolute inset-0 bg-black/45" aria-hidden="true" />
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('menu.share')}
        tabIndex={-1}
        className="welcome-card relative w-[560px] max-w-full max-h-[92dvh] overflow-y-auto rounded-[18px] border border-[var(--chrome-line)] bg-[var(--chrome)] px-6 py-5 text-[var(--chrome-ink)] shadow-2xl outline-none"
      >
        <button
          type="button"
          onClick={closeShare}
          aria-label={t('ui.close')}
          className="nya-tbtn absolute right-3 top-3 w-8 h-8"
        >
          <IX />
        </button>
        <p className="pr-10 text-[13px] leading-5 whitespace-pre-line text-[var(--chrome-soft)]">
          {share.message}
        </p>
        <input
          ref={inputRef}
          readOnly
          value={share.url}
          onFocus={(e) => e.currentTarget.select()}
          className="nya-input w-full mt-3 px-2.5 py-2 text-[12px]"
          aria-label={t('menu.share')}
        />
        <div className="flex items-center justify-end gap-2 mt-4 pt-4 border-t border-[var(--chrome-line)]">
          <button type="button" onClick={closeShare} className="nya-mbtn">
            {t('ui.cancel')}
          </button>
          <button
            type="button"
            onClick={() => void copy()}
            className="nya-mbtn border-2 border-[var(--accent-line)] bg-[var(--accent-soft)]"
          >
            <ICopy /> {t('ui.copy')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Один слой для всех немедленных сообщений, подтверждений и ручного копирования. */
export default function UiOverlays() {
  const toasts = useUiStore((s) => s.toasts);
  const confirm = useUiStore((s) => s.confirm);
  const share = useUiStore((s) => s.share);
  if (!toasts.length && !confirm && !share) return null;

  return (
    <>
      <div className="pointer-events-none fixed right-3 bottom-3 z-[120] flex flex-col items-end gap-2 print:hidden">
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} />
        ))}
      </div>
      <ConfirmDialog />
      <ShareDialog />
    </>
  );
}
