import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Общая клавиатурная обвязка модальных окон: начальный фокус, Tab-ловушка,
 * Escape и возврат фокуса к элементу, который открыл диалог.
 *
 * Колбэк Escape хранится в ref, поэтому можно передавать обычную стрелку —
 * эффект не будет перезапускаться на каждом рендере и «дёргать» фокус.
 */
export function useDialogFocus(
  dialogRef: RefObject<HTMLElement | null>,
  onEscape?: () => void,
  enabled = true,
  initialFocus?: string,
): void {
  const escapeRef = useRef(onEscape);
  useEffect(() => {
    escapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!enabled) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const previous = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => {
      const target = (initialFocus && dialog.querySelector<HTMLElement>(initialFocus)) || null;
      const first = dialog.querySelector<HTMLElement>(FOCUSABLE);
      (target ?? first ?? dialog).focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && escapeRef.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        escapeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;

      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.getClientRects().length > 0,
      );
      if (!items.length) {
        e.preventDefault();
        dialog.focus();
        return;
      }

      const inside = dialog.contains(document.activeElement);
      const first = items[0];
      const last = items[items.length - 1];
      if (!inside || (e.shiftKey && document.activeElement === first)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey, true);
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [dialogRef, enabled, initialFocus]);
}

/**
 * Escape для плавающих панелей: обработчик на корне не срабатывает, если
 * фокус ушёл в другое место (например, в редактор блока).
 */
export function useGlobalEscape(onEscape?: () => void, enabled = true): void {
  const escapeRef = useRef(onEscape);
  useEffect(() => {
    escapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !escapeRef.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      escapeRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [enabled]);
}
