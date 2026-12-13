import { describe, expect, it } from 'vitest';
import { useCanvasStore } from './canvasStore';

describe('projector mode', () => {
  it('включается и выключается через стор', () => {
    const st = useCanvasStore.getState();
    st.setProjectorMode(true);
    expect(useCanvasStore.getState().projectorMode).toBe(true);
    st.setProjectorMode(false);
    expect(useCanvasStore.getState().projectorMode).toBe(false);
  });
});
