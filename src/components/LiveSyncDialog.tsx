import { useCallback, useEffect, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { t } from '../i18n';
import { connectLive, setLiveUrl, testLiveConnection } from '../lib/liveSync';
import { ISignal, IX } from './Icon';
import { useDialogFocus } from './useDialogFocus';

interface LiveSyncDialogProps {
  currentUrl: string;
  onClose: () => void;
}

const DEFAULT_URL = 'http://localhost:3777';

/**
 * Диалог подключения к MCP live-сервису. Раньше здесь были window.prompt()
 * и alert(), но в упакованном Electron prompt() не поддерживается — кнопка
 * просто падала с «prompt() is not supported». Всё внутри приложения.
 */
export default function LiveSyncDialog({ currentUrl, onClose }: LiveSyncDialogProps) {
  // подписка ради перерендера при смене языка
  useCanvasStore((s) => s.lang);

  const [url, setUrl] = useState(currentUrl || DEFAULT_URL);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);

  const close = useCallback(() => {
    if (busyRef.current) return;
    if (timer.current) clearTimeout(timer.current);
    onClose();
  }, [onClose]);

  useDialogFocus(formRef, close, true, 'input');

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const connect = async () => {
    if (busyRef.current) return;
    const clean = url.trim() || DEFAULT_URL;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await testLiveConnection(clean);
      if (!res.ok) {
        setError(t('live.checkFail', { url: clean, error: res.error ?? '?' }));
        return;
      }
      setLiveUrl(clean);
      connectLive();
      setInfo(res.info ?? t('live.connected'));
      // Даём сообщению об успехе полсекунды на экране, вместо мгновенного закрытия.
      timer.current = setTimeout(onClose, 700);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const ghostBtn =
    'inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-[var(--chrome-line)] text-[13px] text-[var(--chrome-soft)] hover:text-[var(--chrome-ink)] cursor-pointer transition-colors duration-150 ease-out active:scale-[0.97] disabled:opacity-50 disabled:cursor-default';

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" role="presentation">
      <div className="welcome-backdrop absolute inset-0 bg-black/45" onClick={close} aria-hidden />
      <form
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('live.dialogTitle')}
        aria-describedby="live-dialog-sub"
        tabIndex={-1}
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
        className="welcome-card relative w-[520px] max-w-full max-h-[92dvh] overflow-y-auto rounded-[18px] border border-[var(--chrome-line)] bg-[var(--chrome)] text-[var(--chrome-ink)] px-7 py-6 shadow-2xl outline-none"
      >
        <button
          type="button"
          onClick={close}
          disabled={busy}
          aria-label={t('ui.close')}
          title={t('ui.close')}
          className="nya-tbtn absolute right-3 top-3 z-10 w-8 h-8"
        >
          <IX />
        </button>
        <div className="welcome-chunk welcome-d0 flex items-start gap-3 pr-8">
          <span className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden>
            <ISignal />
          </span>
          <div className="min-w-0">
            <div className="font-semibold tracking-tight text-[19px]">{t('live.dialogTitle')}</div>
            <p
              id="live-dialog-sub"
              className="text-[13px] leading-5 text-[var(--chrome-soft)] mt-1.5"
            >
              {t('live.dialogSub')}
            </p>
          </div>
        </div>

        <label className="welcome-chunk welcome-d1 mt-5 block">
          <span className="block text-[12px] text-[var(--chrome-soft)] mb-1.5">
            {t('live.urlPrompt')}
          </span>
          <input
            ref={inputRef}
            type="url"
            spellCheck={false}
            autoComplete="url"
            className="nya-input w-full px-2.5 py-1.5 text-[13px]"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={DEFAULT_URL}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            setUrl(DEFAULT_URL);
            setError(null);
            inputRef.current?.focus();
          }}
          className="mt-1.5 text-[11px] text-[var(--chrome-soft)] underline decoration-dotted underline-offset-2 cursor-pointer hover:text-[var(--chrome-ink)]"
        >
          {t('live.defaultBtn')}
        </button>

        {error && (
          <p
            role="alert"
            className="mt-3 whitespace-pre-line text-[12px] leading-5 text-[var(--danger)]"
          >
            {error}
          </p>
        )}
        {info && (
          <p className="mt-3 text-[12px] leading-5 text-[var(--ok)]" aria-live="polite">
            {info}
          </p>
        )}

        <div className="welcome-chunk welcome-d2 flex items-center gap-2 flex-wrap mt-5 pt-4 border-t border-[var(--chrome-line)]">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border-2 border-[var(--accent-line)] bg-[var(--accent-soft)]/40 text-[13px] text-[var(--chrome-ink)] cursor-pointer transition-colors duration-150 ease-out hover:bg-[var(--accent-soft)]/70 active:scale-[0.97] disabled:opacity-50 disabled:cursor-default"
          >
            {busy ? t('live.connecting') : t('live.connect')}
          </button>
          <button type="button" onClick={onClose} className={`${ghostBtn} ml-auto`}>
            {t('live.cancel')}
          </button>
        </div>
      </form>
    </div>
  );
}
