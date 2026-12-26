import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCanvasStore } from '../store/canvasStore';
import { blankBlock } from './blocks';
import { normalizeChemConfig } from './chem/types';
import { connectLive, disconnectLive, isLocalLiveUrl } from './liveSync';

type Handler = (ev: { data: string }) => void;

class FakeEventSource {
  static last: FakeEventSource | null = null;
  readonly handlers: Record<string, Handler[]> = {};
  closed = false;

  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }

  addEventListener(type: string, cb: Handler): void {
    (this.handlers[type] ??= []).push(cb);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string, data: unknown): void {
    for (const cb of this.handlers[type] ?? []) cb({ data: JSON.stringify(data) });
  }
}

const localA = blankBlock('local-a', 0, 0);
localA.rawInput = 'local_a := 11';
const localB = blankBlock('local-b', 0, 100);
localB.rawInput = 'local_b := 22';
const remote = blankBlock('remote', 200, 0);
remote.rawInput = 'agent := 33';

beforeEach(() => {
  disconnectLive();
  FakeEventSource.last = null;
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })),
  );
  useCanvasStore.getState().applyRemoteBlocks([localA, localB]);
});

afterEach(() => {
  disconnectLive();
  vi.unstubAllGlobals();
});

describe('live sync first snapshot', () => {
  it('merges the local canvas with the MCP document instead of wiping it', () => {
    connectLive();
    const es = FakeEventSource.last;
    expect(es).not.toBeNull();

    es!.emit('snapshot', {
      rev: 1,
      blocks: [remote],
      meta: { remote: { clock: 10, actor: 'agent' } },
      deleted: {},
    });

    const ids = Object.keys(useCanvasStore.getState().blocks);
    expect(ids).toEqual(expect.arrayContaining(['local-a', 'local-b', 'remote']));
    expect(useCanvasStore.getState().liveConnected).toBe(true);
  });

  it('also keeps local blocks with a legacy server that sends no meta', () => {
    connectLive();
    FakeEventSource.last!.emit('snapshot', { rev: 2, blocks: [remote] });

    expect(Object.keys(useCanvasStore.getState().blocks)).toEqual(
      expect.arrayContaining(['local-a', 'local-b', 'remote']),
    );
  });

  it('does not drop local-only blocks on later snapshots that omit them', () => {
    connectLive();
    const es = FakeEventSource.last!;
    const payload = {
      rev: 3,
      blocks: [remote],
      meta: { remote: { clock: 10, actor: 'agent' } },
      deleted: {},
    };
    es.emit('snapshot', { ...payload, rev: 3 });
    es.emit('snapshot', { ...payload, rev: 4 });

    expect(Object.keys(useCanvasStore.getState().blocks)).toEqual(
      expect.arrayContaining(['local-a', 'local-b', 'remote']),
    );
  });

  it('still applies an explicit server tombstone', () => {
    connectLive();
    FakeEventSource.last!.emit('snapshot', {
      rev: 5,
      blocks: [remote],
      meta: { remote: { clock: 10, actor: 'agent' } },
      deleted: { 'local-a': { clock: 99, actor: 'mcp' } },
    });

    const ids = Object.keys(useCanvasStore.getState().blocks);
    expect(ids).not.toContain('local-a');
    expect(ids).toContain('local-b');
    expect(ids).toContain('remote');
  });

  it('keeps a just-edited reaction when a remote tombstone arrives before the debounced push', () => {
    const chem = {
      ...blankBlock('local-chem', 0, 0, 'chem'),
      chem: normalizeChemConfig({ scene: 'reaction', reactionId: 'custom' }),
    };
    useCanvasStore.getState().applyRemoteBlocks([chem, localB]);
    connectLive();

    const es = FakeEventSource.last!;
    es.emit('snapshot', {
      rev: 1,
      blocks: [chem, localB],
      meta: {
        'local-chem': { clock: 1, actor: 'agent' },
        'local-b': { clock: 1, actor: 'agent' },
      },
      deleted: {},
    });

    const customReaction = 'H2O(g) → H2(g) + O(g)';
    const currentChem = useCanvasStore.getState().blocks['local-chem'];
    expect(currentChem).toBeDefined();
    useCanvasStore.getState().updatePlot('local-chem', {
      chem: normalizeChemConfig({ ...currentChem?.chem, customReaction }),
    });

    es.emit('snapshot', {
      rev: 2,
      blocks: [localB],
      meta: { 'local-b': { clock: 2, actor: 'agent' } },
      deleted: { 'local-chem': { clock: Date.now() - 10_000, actor: 'agent' } },
    });

    expect(useCanvasStore.getState().blocks['local-chem']?.chem?.customReaction).toBe(
      customReaction,
    );
  });
});

describe('isLocalLiveUrl', () => {
  it('пустой и локальные адреса считаются локальными', () => {
    expect(isLocalLiveUrl('')).toBe(true);
    expect(isLocalLiveUrl('http://127.0.0.1:3777')).toBe(true);
    expect(isLocalLiveUrl('http://localhost:3777')).toBe(true);
  });

  it('удалённый сервер не перетираем автоподключением', () => {
    expect(isLocalLiveUrl('https://sync.example.com')).toBe(false);
    expect(isLocalLiveUrl('не url')).toBe(false);
  });
});
