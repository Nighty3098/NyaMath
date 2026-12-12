import { describe, expect, it } from 'vitest';
import type { ImportBlock } from './importDoc';
import { buildImportedBlocks } from './importBlocks';

function item(y: number, x: number, body: string): ImportBlock {
  return { kind: 'math', body, x, y };
}

describe('importBlocks: порядок раскладки', () => {
  it('при одинаковом узле сетки порядок входа важнее x', () => {
    // y 100 и 110 после снапа попадают в один узел; второй блок левее,
    // но не должен обогнать первый (от него зависит расчёт).
    const built = buildImportedBlocks([item(100, 200, 'a := 1'), item(110, 0, 'b := a + 1')], {
      y0: 0,
    });
    const a = built.find((b) => b.rawInput === 'a := 1');
    const b = built.find((b) => b.rawInput === 'b := a + 1');
    expect(a && b).toBeTruthy();
    expect(a!.y).toBeLessThan(b!.y);
  });

  it('пустой список → пусто', () => {
    expect(buildImportedBlocks([])).toEqual([]);
  });
});
