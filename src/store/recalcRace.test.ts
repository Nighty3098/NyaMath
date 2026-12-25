import { afterEach, describe, expect, it } from 'vitest';
import { flushRecalc, useCanvasStore } from './canvasStore';
import { runWorkerJob } from '../engine/recalc.worker';
import { _setWorkerFactory } from '../lib/recalcWorker';
import type { WorkerReq } from '../engine/workerProtocol';

/** Воркер с задержкой ответа: первая джоба «зависает» дольше, чем пользователь
 *  успевает продолжить набор, следующая отвечает сразу. */
class SlowFirstWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  terminated = false;
  private first = true;
  postMessage(req: unknown) {
    const delay = this.first ? 150 : 0;
    this.first = false;
    void (async () => {
      const res = await runWorkerJob(req as WorkerReq, () => {});
      setTimeout(() => {
        if (!this.terminated) this.onmessage?.({ data: res });
      }, delay);
    })();
  }
  terminate() {
    this.terminated = true;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('recalc race: устаревший ответ воркера', () => {
  afterEach(async () => {
    _setWorkerFactory(undefined);
    const st = useCanvasStore.getState();
    st.setCalcMode('auto');
    st.clear();
    await sleep(20);
  });

  it('не затирает ввод, изменённый пока джоба считалась, и досчитывает свежий', async () => {
    _setWorkerFactory(() => new SlowFirstWorker() as unknown as Worker);
    const st = useCanvasStore.getState();
    st.setCalcMode('auto');
    st.clear();
    st.addBlock(80, 60, 'x := 1 =');
    const id = Object.keys(useCanvasStore.getState().blocks)[0];
    // addBlock планирует джобу через 60мс; она уходит в воркер со старым входом
    await sleep(100);
    const seen: string[] = [];
    st.updateInput(id, 'x := 2 =');
    const unsub = useCanvasStore.subscribe((s) => {
      const b = s.blocks[id];
      if (b) seen.push(b.rawInput);
    });
    await sleep(500);
    unsub();
    await flushRecalc();
    const b = useCanvasStore.getState().blocks[id];
    expect(b?.rawInput).toBe('x := 2 =');
    expect(b?.resultStr).toBe('2');
    // старый ответ не должен был появиться в сторе даже на один кадр
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((raw) => raw === 'x := 2 =')).toBe(true);
  });
});
