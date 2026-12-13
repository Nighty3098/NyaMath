/**
 * AnimationPanel — анимация Mathcad Prime через переменную FRAME.
 *
 * Лист уже видит `FRAME` в scope (mathEngine), поэтому формулы и графики,
 * зависящие от него, пересчитываются на каждом кадре. Панель даёт
 * play/pause, слайдер кадра, максимум и частоту кадров.
 */
import { useEffect } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { t } from '../i18n';
import { IPause, IPlay, IX } from './Icon';

export default function AnimationPanel() {
  const frame = useCanvasStore((s) => s.frame);
  const frameMax = useCanvasStore((s) => s.frameMax);
  const frameFps = useCanvasStore((s) => s.frameFps);
  const animating = useCanvasStore((s) => s.animating);
  const setFrame = useCanvasStore((s) => s.setFrame);
  const setFrameMax = useCanvasStore((s) => s.setFrameMax);
  const setFrameFps = useCanvasStore((s) => s.setFrameFps);
  const toggleAnimating = useCanvasStore((s) => s.toggleAnimating);
  const setAnimOpen = useCanvasStore((s) => s.setAnimOpen);

  useEffect(() => {
    if (!animating) return;
    const id = setInterval(() => {
      const s = useCanvasStore.getState();
      s.setFrame(s.frame >= s.frameMax ? 0 : s.frame + 1);
    }, 1000 / frameFps);
    return () => clearInterval(id);
  }, [animating, frameFps]);

  const numCls =
    'w-[64px] min-h-[26px] rounded-md border border-[var(--input-border)] bg-[var(--input-bg)] px-1.5 text-[12px] text-[var(--chrome-ink)] outline-none focus:border-[var(--accent-line)]';

  return (
    <div
      className="shrink-0 flex flex-wrap items-center gap-2 border-t border-[var(--chrome-line)] bg-[var(--chrome)] px-3 py-1 text-[var(--chrome-ink)] print:hidden"
      role="region"
      aria-label={t('anim.title')}
    >
      <button
        type="button"
        className="nya-tbtn h-8 w-8"
        onClick={toggleAnimating}
        aria-label={animating ? t('anim.pause') : t('anim.play')}
        title={animating ? t('anim.pause') : t('anim.play')}
        aria-pressed={animating}
      >
        {animating ? <IPause /> : <IPlay />}
      </button>
      <input
        type="range"
        min={0}
        max={frameMax}
        step={1}
        value={frame}
        onChange={(e) => setFrame(Number(e.currentTarget.value))}
        aria-label={t('anim.frame')}
        className="w-[150px] accent-[var(--accent-line)]"
      />
      <span className="min-w-[88px] text-center text-[12px] tabular-nums text-[var(--chrome-soft)]">
        FRAME = {frame}
      </span>
      <label className="flex items-center gap-1 text-[12px] text-[var(--chrome-soft)]">
        {t('anim.max')}
        <input
          type="number"
          min={1}
          max={10000}
          value={frameMax}
          onChange={(e) => setFrameMax(Number(e.currentTarget.value))}
          className={numCls}
          aria-label={t('anim.max')}
        />
      </label>
      <label className="flex items-center gap-1 text-[12px] text-[var(--chrome-soft)]">
        {t('anim.fps')}
        <input
          type="number"
          min={1}
          max={60}
          value={frameFps}
          onChange={(e) => setFrameFps(Number(e.currentTarget.value))}
          className={numCls}
          aria-label={t('anim.fps')}
        />
      </label>
      <button
        type="button"
        className="nya-tbtn ml-auto h-7 w-7"
        onClick={() => setAnimOpen(false)}
        aria-label={t('prob.close')}
        title={t('prob.close')}
      >
        <IX />
      </button>
    </div>
  );
}
