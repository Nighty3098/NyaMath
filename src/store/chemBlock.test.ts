import { describe, expect, it } from 'vitest';
import { useCanvasStore } from './canvasStore';
import { normalizeChemConfig } from '../lib/chem/types';
import { normalizeBlock } from '../lib/blocks';

/** Химический визуализатор: вставка, правка конфига, дублирование, persist. */
describe('chem block in canvas store', () => {
  it('addChemBlock создаёт выбранный chem-блок с дефолтной сценой', () => {
    const st = useCanvasStore.getState();
    try {
      st.clear();
      useCanvasStore.getState().addChemBlock(120, 80);
      const s = useCanvasStore.getState();
      const b = Object.values(s.blocks)[0];
      expect(b).toBeTruthy();
      expect(b.kind).toBe('chem');
      expect(b.rawInput).toBe('chem');
      expect(b.x).toBe(120);
      expect(b.y).toBe(80);
      expect(b.w).toBeGreaterThan(0);
      expect(b.h).toBe(680);
      expect(b.chem).toEqual(normalizeChemConfig(undefined));
      expect(s.selectedIds).toEqual([b.id]);
      // JSON-сериализация (persist/share/sync) и обратная нормализация сохраняют сцену
      const revived = normalizeBlock(JSON.parse(JSON.stringify(b)));
      expect(revived?.kind).toBe('chem');
      expect(revived?.chem).toEqual(b.chem);
    } finally {
      useCanvasStore.getState().clear();
    }
  });

  it('updatePlot меняет только chem-конфиг (без пересчёта и без потери полей)', () => {
    const st = useCanvasStore.getState();
    try {
      st.clear();
      useCanvasStore.getState().addChemBlock(80, 60);
      const b = Object.values(useCanvasStore.getState().blocks)[0];
      const next = normalizeChemConfig({
        ...b.chem,
        mode: '3d',
        scene: 'particles',
        particleGroup: 'lepton',
        activeForces: ['weak'],
        selectedId: 'mu-',
      });
      useCanvasStore.getState().updatePlot(b.id, { chem: next });
      const after = useCanvasStore.getState().blocks[b.id];
      expect(after.kind).toBe('chem');
      expect(after.rawInput).toBe('chem');
      expect(after.chem).toEqual(next);
      expect(after.x).toBe(b.x);
      expect(after.y).toBe(b.y);
    } finally {
      useCanvasStore.getState().clear();
    }
  });

  it('duplicateBlock копирует chem-конфиг и ставит копию ниже', () => {
    const st = useCanvasStore.getState();
    try {
      st.clear();
      useCanvasStore.getState().addChemBlock(80, 60);
      const src = Object.values(useCanvasStore.getState().blocks)[0];
      const cfg = normalizeChemConfig({
        mode: '3d',
        scene: 'reaction',
        reactionId: 'water_electrolysis',
        colorScheme: 'mono',
        atomScale: 0.75,
        autoRotate: true,
        showBonds: false,
      });
      useCanvasStore.getState().updatePlot(src.id, { chem: cfg });
      useCanvasStore.getState().duplicateBlock(src.id);
      const all = Object.values(useCanvasStore.getState().blocks);
      expect(all).toHaveLength(2);
      const dup = all.find((b) => b.id !== src.id)!;
      expect(dup.kind).toBe('chem');
      expect(dup.chem).toEqual(cfg);
      expect(dup.chem).not.toBe(cfg);
      expect(dup.y).toBe(src.y + 680 + 40);
      expect(useCanvasStore.getState().selectedIds).toEqual([dup.id]);
    } finally {
      useCanvasStore.getState().clear();
    }
  });
});
