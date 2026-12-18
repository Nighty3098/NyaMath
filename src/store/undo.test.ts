import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushRecalc, useCanvasStore } from './canvasStore';

function reset(): void {
  useCanvasStore.getState().clear();
  useCanvasStore.setState({ past: [], future: [], selectedIds: [] });
}

beforeEach(reset);

afterEach(async () => {
  reset();
  await flushRecalc();
});

describe('undo/redo', () => {
  it('откатывает и повторяет добавление блока', () => {
    useCanvasStore.getState().addBlock(10, 20, 'a := 1', false);
    const id = useCanvasStore.getState().selectedIds[0]!;
    expect(useCanvasStore.getState().blocks[id]).toBeTruthy();

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().blocks[id]).toBeUndefined();

    useCanvasStore.getState().redo();
    expect(useCanvasStore.getState().blocks[id]).toBeTruthy();
  });

  it('undo гасит текущую джобу пересчёта — результат не перезапишет отмену', () => {
    useCanvasStore.getState().addBlock(10, 20, 'b := 2', false);
    const spy = vi.fn();
    const orig = useCanvasStore.getState().cancelRecalc;
    useCanvasStore.setState({
      cancelRecalc: () => {
        spy();
        orig();
      },
    });
    try {
      useCanvasStore.getState().undo();
    } finally {
      useCanvasStore.setState({ cancelRecalc: orig });
    }
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('пустой жест (beginGesture без изменений) не создаёт шаг отмены', () => {
    useCanvasStore.getState().addBlock(10, 20, 'c := 3', false);
    const id = useCanvasStore.getState().selectedIds[0]!;
    useCanvasStore.getState().beginGesture();
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().blocks[id]).toBeUndefined();
  });

  it('правка ввода откатывается отдельным шагом', () => {
    useCanvasStore.getState().addBlock(10, 20, 'd := 4', false);
    const id = useCanvasStore.getState().selectedIds[0]!;
    useCanvasStore.getState().updateInput(id, 'd := 40');
    expect(useCanvasStore.getState().blocks[id]?.rawInput).toBe('d := 40');

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().blocks[id]?.rawInput).toBe('d := 4');

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().blocks[id]).toBeUndefined();
  });

  it('удаление блока откатывается', () => {
    useCanvasStore.getState().addBlock(10, 20, 'e := 5', false);
    const id = useCanvasStore.getState().selectedIds[0]!;
    useCanvasStore.getState().removeBlock(id);
    expect(useCanvasStore.getState().blocks[id]).toBeUndefined();

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().blocks[id]?.rawInput).toBe('e := 5');
  });

  it('перемещение блока откатывается (жест + drop)', () => {
    useCanvasStore.getState().addBlock(10, 20, 'f := 6', false);
    const id = useCanvasStore.getState().selectedIds[0]!;
    useCanvasStore.getState().beginGesture();
    useCanvasStore.getState().dropBlocks({ [id]: { x: 500, y: 400 } });
    expect(useCanvasStore.getState().blocks[id]?.x).not.toBe(10);

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().blocks[id]?.x).toBe(10);
  });
});
