import { useCallback, useEffect, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { t } from '../i18n';
import { ISave, IUndock, IZap, IX } from './Icon';
import { useDialogFocus } from './useDialogFocus';

interface UpdateModalProps {
  info: UpdateInfo;
  onClose: () => void;
}

function formatSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
}

/**
 * Модалка доступного обновления: та же визуальная стилистика, что у
 * welcome-окна (welcome-card / welcome-backdrop / welcome-chunk).
 */
export default function UpdateModal({ info, onClose }: UpdateModalProps) {
  // подписка ради перерендера при смене языка
  useCanvasStore((s) => s.lang);

  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const busyRef = useRef(false);

  const close = useCallback(() => {
    if (busyRef.current || closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    timer.current = setTimeout(onClose, 150);
  }, [onClose]);

  useDialogFocus(cardRef, close);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const download = async () => {
    if (busyRef.current) return;
    const updater = window.nyaElectron?.updater;
    if (!updater) {
      setError(t('update.noElectron'));
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setError(null);
    setProgress(0);
    const offProgress = updater.onDownloadProgress(setProgress);
    try {
      const file = await updater.download();
      setLaunching(true);
      await updater.launch(file);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      offProgress();
      busyRef.current = false;
      setBusy(false);
      setLaunching(false);
      setProgress(null);
    }
  };

  const ghostBtn =
    'inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-[var(--chrome-line)] text-[13px] text-[var(--chrome-soft)] hover:text-[var(--chrome-ink)] cursor-pointer transition-colors duration-150 ease-out active:scale-[0.97] disabled:opacity-50 disabled:cursor-default';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="presentation">
      <div
        className="welcome-backdrop absolute inset-0 bg-black/45"
        data-closing={closing}
        onClick={close}
        aria-hidden="true"
      />
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('update.aria')}
        tabIndex={-1}
        className={`welcome-card relative w-[560px] max-w-full max-h-[92dvh] overflow-y-auto rounded-[18px] border border-[var(--chrome-line)] bg-[var(--chrome)] text-[var(--chrome-ink)] px-7 py-6 shadow-2xl outline-none ${closing ? 'welcome-exit' : ''}`}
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
          <span className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true">
            <IZap />
          </span>
          <div className="min-w-0">
            <div className="font-semibold tracking-tight text-[19px]">{t('update.title')}</div>
            <p className="text-[13px] leading-5 text-[var(--chrome-soft)] mt-1.5">
              {t('update.sub')}
            </p>
          </div>
        </div>

        <div className="welcome-chunk welcome-d1 mt-5 rounded-xl border border-[var(--chrome-line)] px-4 py-3">
          <div className="flex items-center justify-between gap-4 text-[13px]">
            <span className="text-[var(--chrome-soft)]">{t('update.current')}</span>
            <span className="math-input">{info.currentVersion}</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-[13px] mt-2">
            <span className="text-[var(--chrome-soft)]">{t('update.latest')}</span>
            <span className="math-input font-medium text-[var(--accent)]">
              {info.latestVersion}
            </span>
          </div>
          {info.asset && (
            <div className="flex items-center justify-between gap-4 text-[12px] mt-2 pt-2 border-t border-[var(--chrome-line)]">
              <span className="text-[var(--chrome-soft)]">{t('update.file')}</span>
              <span className="math-input truncate" title={info.asset.name}>
                {info.asset.name}
                {info.asset.size ? ` · ${formatSize(info.asset.size)}` : ''}
              </span>
            </div>
          )}
          {info.notes && (
            <details className="mt-3 group/notes">
              <summary className="cursor-pointer text-[11px] font-medium text-[var(--accent)] hover:underline">
                {t('update.notes')}
              </summary>
              <p className="max-h-32 overflow-y-auto whitespace-pre-line text-[11px] leading-4 text-[var(--chrome-soft)] mt-1.5 pr-1">
                {info.notes}
              </p>
            </details>
          )}
        </div>

        {progress !== null && (
          <div className="welcome-chunk welcome-d2 mt-4" aria-live="polite">
            <div className="flex items-center justify-between text-[12px] text-[var(--chrome-soft)]">
              <span>{launching ? t('update.launching') : t('update.downloading')}</span>
              {!launching && <span>{progress}%</span>}
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              aria-label={launching ? t('update.launching') : t('update.downloading')}
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--chrome-line)]"
            >
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-150 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 text-[12px] leading-5 text-[var(--danger)]">
            {t('update.failed')}: {error}
          </p>
        )}

        <div className="welcome-chunk welcome-d2 flex items-center gap-2 flex-wrap mt-5 pt-4 border-t border-[var(--chrome-line)]">
          <a href={info.releaseUrl} target="_blank" rel="noreferrer" className={ghostBtn}>
            <IUndock /> {t('update.details')}
          </a>
          {info.asset && (
            <button
              type="button"
              onClick={() => void download()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border-2 border-[var(--accent-line)] bg-[var(--accent-soft)]/40 text-[13px] text-[var(--chrome-ink)] cursor-pointer transition-colors duration-150 ease-out hover:bg-[var(--accent-soft)]/70 active:scale-[0.97] disabled:opacity-50 disabled:cursor-default"
            >
              <ISave /> {busy ? t('update.wait') : t('update.download')}
            </button>
          )}
          <button type="button" onClick={close} disabled={busy} className={`${ghostBtn} ml-auto`}>
            {t('update.later')}
          </button>
        </div>
      </div>
    </div>
  );
}
