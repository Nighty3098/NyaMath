import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../engine/dependencies';
import { arrowPath, blockRect, depArrows } from './depArrows';

function block(id: string, y: number, patch: Partial<MathBlockData> = {}): MathBlockData {
  return {
    id,
    x: 80,
    y,
    rawInput: '',
    displayLatex: '',
    resultStr: '',
    resultLatex: '',
    resultValue: null,
    error: null,
    dependencies: [],
    definedVar: null,
    isOutput: false,
    kind: 'math',
    plotPreview: null,
    ...patch,
  };
}

describe('depArrows: связи', () => {
  it('одно определение → все использования', () => {
    const arrows = depArrows(
      {
        a: block('a', 0, { definedVar: 'x' }),
        b: block('b', 100, { dependencies: ['x'] }),
        c: block('c', 200, { dependencies: ['x'] }),
      },
      'x',
    );
    expect(arrows.map((a) => a.id)).toEqual(['a->b', 'a->c']);
  });

  it('при нескольких определениях берётся ближайшее сверху', () => {
    const arrows = depArrows(
      {
        a: block('a', 0, { definedVar: 'x' }),
        b: block('b', 50, { definedVar: 'x' }),
        c: block('c', 100, { dependencies: ['x'] }),
      },
      'x',
    );
    expect(arrows.map((a) => a.id)).toEqual(['b->c']);
  });

  it('использование выше первого определения → стрелка от первого', () => {
    const arrows = depArrows(
      {
        u: block('u', 0, { dependencies: ['x'] }),
        d: block('d', 100, { definedVar: 'x' }),
      },
      'x',
    );
    expect(arrows.map((a) => a.id)).toEqual(['d->u']);
  });

  it('нет определения или имени → пусто', () => {
    expect(depArrows({ u: block('u', 0, { dependencies: ['x'] }) }, 'x')).toEqual([]);
    expect(depArrows({}, null)).toEqual([]);
  });

  it('лимит стрелок', () => {
    const blocks: Record<string, MathBlockData> = { a: block('a', 0, { definedVar: 'x' }) };
    for (let k = 0; k < 50; k++) {
      blocks[`u${k}`] = block(`u${k}`, 100 + k * 60, { dependencies: ['x'] });
    }
    expect(depArrows(blocks, 'x', 10)).toHaveLength(10);
  });

  it('блок не ссылается сам на себя', () => {
    expect(depArrows({ a: block('a', 0, { definedVar: 'x', dependencies: ['x'] }) }, 'x')).toEqual(
      [],
    );
  });
});

describe('depArrows: геометрия', () => {
  it('ручной размер важнее оценки', () => {
    expect(blockRect(block('a', 0, { w: 300, h: 90 }))).toEqual({ x: 80, y: 0, w: 300, h: 90 });
  });

  it('вертикальная связь идёт от нижнего края к верхнему', () => {
    const p = arrowPath({ x: 0, y: 0, w: 100, h: 50 }, { x: 0, y: 200, w: 100, h: 50 });
    expect(p.d.startsWith('M 50 50')).toBe(true);
    expect(p.y2).toBe(200);
  });

  it('горизонтальная связь идёт от правого края к левому', () => {
    const p = arrowPath({ x: 0, y: 0, w: 100, h: 50 }, { x: 300, y: 0, w: 100, h: 50 });
    expect(p.d.startsWith('M 100 25')).toBe(true);
    expect(p.x2).toBe(300);
  });

  it('обратные направления: цель выше/левее', () => {
    const up = arrowPath({ x: 0, y: 200, w: 100, h: 50 }, { x: 0, y: 0, w: 100, h: 50 });
    expect(up.d.startsWith('M 50 200')).toBe(true);
    expect(up.y2).toBe(50);
    const left = arrowPath({ x: 300, y: 0, w: 100, h: 50 }, { x: 0, y: 0, w: 100, h: 50 });
    expect(left.d.startsWith('M 300 25')).toBe(true);
    expect(left.x2).toBe(100);
  });
});
