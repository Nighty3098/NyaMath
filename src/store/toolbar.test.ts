import { describe, expect, it } from 'vitest';
import { useCanvasStore } from './canvasStore';

describe('toolbar customization', () => {
  it('скрывает и возвращает кнопку', () => {
    const st = useCanvasStore.getState();
    if (st.toolbarHidden.includes('theme')) st.toggleToolbarItem('theme');
    expect(useCanvasStore.getState().toolbarHidden).not.toContain('theme');
    st.toggleToolbarItem('theme');
    expect(useCanvasStore.getState().toolbarHidden).toContain('theme');
    st.toggleToolbarItem('theme');
    expect(useCanvasStore.getState().toolbarHidden).not.toContain('theme');
  });
});
