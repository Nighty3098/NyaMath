import { useCanvasStore } from '../store/canvasStore';
import { t } from '../i18n';
import type { MathBlockData } from '../engine/dependencies';
import { slimBlockRecord } from './blocks';
import {
  getActor,
  mergeBlockMaps,
  saneMeta,
  stampOutgoing,
  type MetaMap,
  type WireBlock,
} from './syncCrdt';
import type { StreamPayload } from './syncProtocol';

const URL_KEY = 'nyamath-live-url';
const DEFAULT_URL = 'http://localhost:3777';
const SEND_DEBOUNCE_MS = 400;

/** Блоки без пересчитываемых полей — единое slim-правило (см. lib/blocks.ts). */
function slimBlocks(blocks: Record<string, MathBlockData>): MathBlockData[] {
  return slimBlockRecord(blocks);
}

let es: EventSource | null = null;
let unsubscribe: (() => void) | null = null;
let sendTimer: ReturnType<typeof setTimeout> | null = null;
/** true, пока применяем входящий снапшот — свои правки в этот момент не шлём. */
let applying = false;
/** true, пока агент печатает: даже отложенный push не должен перезаписать его текст. */
let remoteStreaming = false;
/** Страховка: если финальный кадр потерялся, вернуть pushes через 5 с. */
let streamWatchdog: ReturnType<typeof setTimeout> | null = null;
/** Последний согласованный JSON — подавляет эхо туда-обратно. */
let lastSyncedJson = '';
/** До первого снапшота нет общей истории с сервером: сливаем как два новых набора. */
let firstMerge = false;
/** Короткий «тихий» период после чужого снапшота: пересчёт не должен
 *  запушить серверу промежуточный текст, пока агент ещё печатает. */
let pushPauseUntil = 0;
/** Ревизия сервера, на которой основан lastSyncedJson (-1 — ещё не видели снапшот). */
let lastRev = -1;
/* ---------- CRDT-лайт (per-block LWW + tombstones) ----------
 * base — последнее согласованное состояние (блоки + метки);
 * curMeta/curDeleted — накопленные исходящие метки между пушами. */
let baseBlocks: WireBlock[] = [];
let baseMeta: MetaMap = {};
let curMeta: MetaMap = {};
let curDeleted: MetaMap = {};

export function getLiveUrl(): string {
  try {
    return localStorage.getItem(URL_KEY) ?? DEFAULT_URL;
  } catch {
    return DEFAULT_URL;
  }
}

export function setLiveUrl(url: string): void {
  try {
    localStorage.setItem(URL_KEY, url);
  } catch {
    /* ignore */
  }
  useCanvasStore.getState().setLiveUrl(url);
}

export function isLiveConnected(): boolean {
  return es !== null;
}

/** Проверка сервиса перед подключением: понятная ошибка вместо тишины. */
export async function testLiveConnection(
  url: string,
  timeoutMs = 5000,
): Promise<{ ok: boolean; info?: string; error?: string }> {
  const base = url.replace(/\/$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/status`, { signal: ctrl.signal });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { rev?: number; blocks?: number };
    return { ok: true, info: `rev=${data.rev ?? '?'} blocks=${data.blocks ?? '?'}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const hint = /abort/i.test(msg) ? 'timeout' : msg;
    console.error('[liveSync] /status недоступен:', base, hint);
    return { ok: false, error: hint };
  } finally {
    clearTimeout(timer);
  }
}

function scheduleSend(): void {
  if (sendTimer) clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    sendTimer = null;
    void sendNow();
  }, SEND_DEBOUNCE_MS);
}

async function sendNow(): Promise<void> {
  const st = useCanvasStore.getState();
  if (es === null || applying || remoteStreaming) return;
  if (Date.now() < pushPauseUntil) {
    // Сразу после чужого снапшота наш пересчёт может на секунду показать
    // устаревший черновик — повторим позже, не затирая текст агента.
    scheduleSend();
    return;
  }
  const slim = slimBlocks(st.blocks) as unknown as WireBlock[];
  const json = JSON.stringify(slim);
  if (json === lastSyncedJson) return;
  // штампуем changed/tombstones относительно базы (часы — сейчас, актор — свой)
  const stamped = stampOutgoing(baseBlocks, baseMeta, slim, curMeta, curDeleted, getActor());
  curMeta = stamped.meta;
  curDeleted = stamped.deleted;
  try {
    const res = await fetch(`${st.liveUrl.replace(/\/$/, '')}/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        lastRev >= 0
          ? { blocks: slim, baseRev: lastRev, meta: curMeta, deleted: curDeleted }
          : { blocks: slim, meta: curMeta, deleted: curDeleted },
      ),
    });
    if (res.status === 409) {
      // Конфликт ревизий. Два случая:
      // - сервер впереди (агент запушил первым): не затираем, тянем снапшот;
      // - сервер позади (рестарт, память сброшена): восстанавливаем его force-пушем.
      try {
        const base = st.liveUrl.replace(/\/$/, '');
        const snap = (await (await fetch(`${base}/snapshot`)).json()) as {
          rev?: unknown;
          blocks?: unknown;
          meta?: unknown;
          deleted?: unknown;
        };
        const snapRev = typeof snap.rev === 'number' ? snap.rev : -1;
        if (snapRev >= 0 && snapRev < lastRev) {
          const force = await fetch(`${base}/push`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ blocks: slim, meta: curMeta, deleted: curDeleted }),
          });
          if (force.ok) {
            const fdata = (await force.json()) as { rev?: unknown };
            if (typeof fdata.rev === 'number') lastRev = fdata.rev;
            lastSyncedJson = json;
          }
        } else if (snap && Array.isArray(snap.blocks)) {
          applySnapshot(snapRev, snap.blocks, snap.meta, snap.deleted);
        }
      } catch {
        /* следующий кадр SSE или правка повторит */
      }
      return;
    }
    if (!res.ok) return;
    const data = (await res.json()) as {
      rev?: unknown;
      blocks?: unknown;
      meta?: unknown;
      deleted?: unknown;
    };
    if (typeof data.rev === 'number') lastRev = data.rev;
    if (data && Array.isArray(data.blocks)) {
      // сервер смёрджил (наш baseRev протух, но meta спасла): принимаем итог
      applySnapshot(
        typeof data.rev === 'number' ? data.rev : lastRev,
        data.blocks,
        data.meta,
        data.deleted,
      );
    } else {
      baseBlocks = slim;
      baseMeta = { ...curMeta };
      lastSyncedJson = json;
    }
  } catch {
    /* офлайн — следующий снапшот или правка повторит */
  }
}

/** Перебазироваться на текущее состояние стора (после applyRemoteBlocks). */
function rebaseFromStore(meta: MetaMap, deleted: MetaMap): void {
  const s = useCanvasStore.getState();
  const slim = slimBlocks(s.blocks) as unknown as WireBlock[];
  baseBlocks = slim;
  baseMeta = { ...meta };
  curMeta = { ...meta };
  curDeleted = { ...deleted };
  lastSyncedJson = JSON.stringify(slim);
}

/** Применить входящий снапшот: только вперёд по rev.
 *  С метками (CRDT) — three-way merge с базой: правки разных блоков
 *  сливаются, а не затираются. Без меток (legacy) — замена как раньше.
 *  lastSyncedJson — уже нормализованный (после migrate), иначе
 *  migrate-добавки вроде disabled:false дают вечный ping-pong. */
function applySnapshot(
  rev: number,
  incoming: unknown,
  inMeta?: unknown,
  inDeleted?: unknown,
): void {
  if (typeof rev === 'number' && rev >= 0 && rev <= lastRev) return;
  // НЕ сбрасываем remoteStreaming здесь: снапшот приходит и в середине печати
  // (создание блока, push-back). Флаг снимает только финальный stream/final
  // или watchdog — иначе отложенный push затирает недописанный текст.
  if (!firstMerge) pushPauseUntil = Date.now() + 800;
  applying = true;
  let needsSyncBack = false;
  try {
    // Первый снапшот тоже сливаем: даже legacy-сервер без meta не должен
    // стирать локальный документ при подключении.
    if ((inMeta && typeof inMeta === 'object') || firstMerge) {
      const st = useCanvasStore.getState();
      const local = slimBlocks(st.blocks) as unknown as WireBlock[];
      // The push is debounced; stamp local edits before merging an incoming snapshot.
      if (!firstMerge) {
        const localStamp = stampOutgoing(
          baseBlocks,
          baseMeta,
          local,
          curMeta,
          curDeleted,
          getActor(),
        );
        curMeta = localStamp.meta;
        curDeleted = localStamp.deleted;
      }
      // Отсутствие блока в снапшоте само по себе НЕ удаление: сервер может
      // просто не знать локальный блок. Удаление приходит через tombstones.
      const remoteTomb = saneMeta(inDeleted);
      const remoteById = new Map<string, WireBlock>();
      if (Array.isArray(incoming)) {
        for (const b of incoming as WireBlock[]) {
          if (b && typeof b.id === 'string') remoteById.set(b.id, b);
        }
      }
      for (const b of local) {
        if (typeof b.id === 'string' && !remoteById.has(b.id) && !remoteTomb[b.id]) {
          remoteById.set(b.id, b);
        }
      }
      const merged = mergeBlockMaps(
        baseBlocks,
        baseMeta,
        local,
        curMeta,
        [...remoteById.values()],
        inMeta,
        curDeleted,
        inDeleted,
      );
      useCanvasStore.getState().applyRemoteBlocks(merged.blocks);
      rebaseFromStore(merged.meta, merged.deleted);
      if (firstMerge) {
        needsSyncBack = true;
        pushPauseUntil = 0; // это наш добровольный push локальных блоков
      }
    } else {
      useCanvasStore.getState().applyRemoteBlocks(incoming);
      const s = useCanvasStore.getState();
      lastSyncedJson = JSON.stringify(slimBlocks(s.blocks));
    }
  } finally {
    applying = false;
    firstMerge = false;
  }
  const s = useCanvasStore.getState();
  if (typeof rev === 'number' && rev >= 0) lastRev = rev;
  s.setLiveConnected(true);
  s.setLiveError(null);
  if (needsSyncBack) {
    // Сервер пока не знает о локальных блоках. Без этого одноразового push'а
    // следующий снапшот снова трактует их отсутствие как удаление и чистит холст.
    lastSyncedJson = '';
    scheduleSend();
  }
}

/**
 * Подключиться к live-сервису: входящие снапшоты применяем,
 * локальные правки шлём обратно. Возвращает функцию отключения.
 */
export function connectLive(): () => void {
  disconnectLive();
  const st = useCanvasStore.getState();
  st.setLiveError(null);
  // Общей истории с сервером в этот момент НЕТ. Раньше base = локальный док,
  // из-за чего mergeBlockMaps считал локальные блоки «удалёнными на сервере»
  // и стирал холст при первом же снапшоте. Пустая база = два независимых
  // набора блоков: локальные и серверные сливаются, а не заменяют друг друга.
  const initSlim = slimBlocks(st.blocks) as unknown as WireBlock[];
  lastSyncedJson = JSON.stringify(initSlim);
  baseBlocks = [];
  baseMeta = {};
  curMeta = {};
  curDeleted = {};
  firstMerge = true;
  lastRev = -1;
  openStream(st.liveUrl.replace(/\/$/, ''), false);
  // Только блоки: клики/панорама/селект/телеметрия пересчёта не должны
  // пушить документ (иначе любое движение мышью затирает правки агента).
  // ( plain zustand без subscribeWithSelector — сравниваем ссылку вручную.)
  let prevBlocks: unknown = st.blocks;
  unsubscribe = useCanvasStore.subscribe((s) => {
    if (es === null || applying) {
      prevBlocks = s.blocks;
      return;
    }
    if (s.blocks === prevBlocks) return;
    prevBlocks = s.blocks;
    scheduleSend();
  });
  return disconnectLive;
}

/** Firefox иногда не дружит localhost с IPv6 — один раз пробуем зеркальный хост. */
function fallbackUrl(url: string): string | null {
  if (url.includes('://localhost')) return url.replace('://localhost', '://127.0.0.1');
  if (url.includes('://127.0.0.1')) return url.replace('://127.0.0.1', '://localhost');
  return null;
}

/**
 * Локальная ли шина. Пустой URL считается локальным (это дефолт):
 * автоподключение в Electron не должно затирать выбранный вручную сервер.
 */
export function isLocalLiveUrl(url: string): boolean {
  const s = url.trim();
  if (!s) return true;
  try {
    const u = new URL(s);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1';
  } catch {
    return false;
  }
}

function openStream(base: string, isFallback: boolean): void {
  const source = new EventSource(`${base}/events`);
  es = source;
  // Сервер шлёт именованные кадры `event: snapshot` — они НЕ попадают в onmessage,
  // только в addEventListener('snapshot').
  const onSnapshot = (ev: Event) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data) as {
        rev?: number;
        blocks?: unknown;
        meta?: unknown;
        deleted?: unknown;
      };
      if (!data || !Array.isArray(data.blocks)) return;
      applySnapshot(
        typeof data.rev === 'number' ? data.rev : -1,
        data.blocks,
        data.meta,
        data.deleted,
      );
    } catch {
      /* битый кадр — ждём следующий */
    }
  };
  source.addEventListener('snapshot', onSnapshot);

  // Потоковая печать агента: дешёвые дельты, без пересчёта и без push-back.
  const onStream = (ev: Event) => {
    let data: StreamPayload;
    try {
      data = JSON.parse((ev as MessageEvent).data) as StreamPayload;
    } catch {
      return;
    }
    if (!data || typeof data.id !== 'string') return;
    if (data.op !== 'focus') {
      remoteStreaming = !data.final;
      if (streamWatchdog) clearTimeout(streamWatchdog);
      streamWatchdog = setTimeout(() => {
        streamWatchdog = null;
        remoteStreaming = false;
      }, 5000);
    }
    applying = true;
    try {
      const st = useCanvasStore.getState();
      if (data.op === 'focus') {
        st.select(data.id);
      } else if ((data.op === 'append' || data.op === 'replace') && typeof data.text === 'string') {
        st.streamRemoteText(data.id, data.text, data.op === 'replace');
      }
    } finally {
      applying = false;
    }
  };
  source.addEventListener('stream', onStream);

  source.onerror = () => {
    const s = useCanvasStore.getState();
    s.setLiveConnected(false);
    // EventSource переподключается сам; но если это первая неудача —
    // показываем причину и один раз пробуем зеркальный хост
    if (!isFallback) {
      const alt = fallbackUrl(base);
      if (alt) {
        try {
          source.close();
        } catch {
          /* ignore */
        }
        // маленькая пауза, чтобы не долбить синхронно
        setTimeout(() => {
          if (es === source) {
            // SSE и push должны ходить на один хост, иначе сплит:
            // снапшоты слушаем на alt, а пушим на исходный.
            setLiveUrl(alt);
            openStream(alt, true);
          }
        }, 500);
        return;
      }
    }
    s.setLiveError(t('live.noConn'));
    // EventSource переподключается сам; статус вернётся при первом кадре
  };
}

export function disconnectLive(): void {
  if (sendTimer) {
    clearTimeout(sendTimer);
    sendTimer = null;
  }
  unsubscribe?.();
  unsubscribe = null;
  es?.close();
  es = null;
  try {
    useCanvasStore.getState().setLiveConnected(false);
  } catch {
    /* стор может быть недоступен в тестах */
  }
}
