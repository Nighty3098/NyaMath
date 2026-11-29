import { create } from 'zustand';

export type ToastTone = 'info' | 'ok' | 'warn' | 'error';

export interface UiToast {
  id: string;
  message: string;
  tone: ToastTone;
}

interface ConfirmRequest {
  id: string;
  message: string;
  resolve: (ok: boolean) => void;
}

interface ShareRequest {
  id: string;
  message: string;
  url: string;
}

interface UiState {
  toasts: UiToast[];
  confirm: ConfirmRequest | null;
  share: ShareRequest | null;
  notify: (message: string, tone?: ToastTone) => void;
  dismiss: (id: string) => void;
  ask: (message: string) => Promise<boolean>;
  answer: (ok: boolean) => void;
  openShare: (message: string, url: string) => void;
  closeShare: () => void;
}

let seq = 0;
const nextId = () => `ui-${++seq}`;

/**
 * Нативные alert/confirm/prompt нельзя стилизовать, а prompt() вообще не
 * работает в упакованном Electron. Всё это живёт здесь и рисуется одним
 * слоем поверх приложения (UiOverlays).
 */
export const useUiStore = create<UiState>((set, get) => ({
  toasts: [],
  confirm: null,
  share: null,

  notify: (message, tone = 'info') =>
    set((s) => ({ toasts: [...s.toasts, { id: nextId(), message, tone }] })),

  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((toast) => toast.id !== id) })),

  ask: (message) => {
    get().confirm?.resolve(false);
    return new Promise<boolean>((resolve) => {
      set({ confirm: { id: nextId(), message, resolve } });
    });
  },

  answer: (ok) => {
    const request = get().confirm;
    if (!request) return;
    set({ confirm: null });
    request.resolve(ok);
  },

  openShare: (message, url) => set({ share: { id: nextId(), message, url } }),
  closeShare: () => set({ share: null }),
}));

/** Короткие обёртки для замены нативных alert/confirm без async/await. */
export function notify(message: string, tone: ToastTone = 'info'): void {
  useUiStore.getState().notify(message, tone);
}

export function ask(message: string): Promise<boolean> {
  return useUiStore.getState().ask(message);
}

export function openShare(message: string, url: string): void {
  useUiStore.getState().openShare(message, url);
}
