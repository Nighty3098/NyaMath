import { describe, expect, it } from 'vitest';
import type { ImportBlock } from './importDoc';
import { definesOf, orderByDependencies, usesOf } from './importOrder';

function block(
  kind: ImportBlock['kind'],
  y: number,
  body: string,
  patch: Partial<ImportBlock> = {},
): ImportBlock {
  return { kind, body, x: 80, y, ...patch };
}

const bodies = (items: ImportBlock[]): string[] => items.map((b) => b.body);

describe('importOrder: определения и использования', () => {
  it('define/eval, функция и индексное имя', () => {
    expect([...definesOf(block('math', 0, 'x := 5'))]).toEqual(['x']);
    expect([...definesOf(block('math', 0, 'f(t) := t^2'))]).toEqual(['f']);
    expect([...definesOf(block('math', 0, 'M[i] := 1'))]).toEqual(['M']);
    expect([...definesOf(block('program', 0, 'x := 1', { exportName: 'y' }))]).toEqual(['x', 'y']);
    expect([...definesOf(block('text', 0, '# Раздел'))]).toEqual([]);
  });

  it('uses: параметры функции и свои определения не считаются зависимостями', () => {
    expect([...usesOf(block('math', 0, 'f(t) := t^2 + a'))].sort()).toEqual(['a']);
    expect([...usesOf(block('math', 0, 'x := x + 1'))]).toEqual([]);
    expect([...usesOf(block('text', 0, 'x := 1'))]).toEqual([]);
  });
});

describe('importOrder: топологическая перестановка', () => {
  it('определение ниже использования поднимается выше', () => {
    const r = orderByDependencies([block('math', 0, 'y := x + 1'), block('math', 100, 'x := 5')]);
    expect(bodies(r.items)).toEqual(['x := 5', 'y := x + 1']);
    expect(r.reordered).toBe(2);
    expect(r.items[0]!.y).toBe(0);
    expect(r.items[1]!.y).toBe(100);
  });

  it('текстовые блоки не двигаются', () => {
    const r = orderByDependencies([
      block('text', 0, '# Заголовок'),
      block('math', 50, 'y := x + 1'),
      block('math', 100, 'x := 5'),
      block('text', 150, '// пояснение'),
    ]);
    expect(r.items.map((b) => [b.kind, b.body, b.y])).toEqual([
      ['text', '# Заголовок', 0],
      ['math', 'x := 5', 50],
      ['math', 'y := x + 1', 100],
      ['text', '// пояснение', 150],
    ]);
  });

  it('цепочка c → b → a переставляется целиком', () => {
    const r = orderByDependencies([
      block('math', 0, 'c := b + 1'),
      block('math', 60, 'b := a + 1'),
      block('math', 120, 'a := 1'),
    ]);
    expect(bodies(r.items)).toEqual(['a := 1', 'b := a + 1', 'c := b + 1']);
  });

  it('повторное определение: зависимость от последнего перед использованием', () => {
    const r = orderByDependencies([
      block('math', 0, 'x := 1'),
      block('math', 60, 'x := 2'),
      block('math', 120, 'y := x + 1'),
    ]);
    expect(bodies(r.items)).toEqual(['x := 1', 'x := 2', 'y := x + 1']);
    expect(r.reordered).toBe(0);
  });

  it('цикл не зацикливает алгоритм', () => {
    const r = orderByDependencies([block('math', 0, 'a := b'), block('math', 60, 'b := a')]);
    expect(bodies(r.items)).toEqual(['a := b', 'b := a']);
    expect(r.cycles).toBe(1);
  });

  it('уже упорядоченный лист не меняется', () => {
    const input = [block('math', 0, 'a := 1'), block('math', 60, 'b := a + 1')];
    const r = orderByDependencies(input);
    expect(r.reordered).toBe(0);
    expect(bodies(r.items)).toEqual(['a := 1', 'b := a + 1']);
  });

  it('program-блок зависит от внешних переменных', () => {
    const r = orderByDependencies([
      block('program', 0, 'y := x + 1\nreturn y', { exportName: 'y' }),
      block('math', 100, 'x := 5'),
    ]);
    expect(bodies(r.items)[0]).toContain('x := 5');
    expect(bodies(r.items)[1]).toContain('y := x + 1');
  });

  it('график зависит от функции и ставится после неё', () => {
    const r = orderByDependencies([
      block('plot', 0, 'f(x)', { plotXmin: -10, plotXmax: 10 }),
      block('math', 100, 'f(t) := sin(t)'),
    ]);
    expect(r.items[0]!.kind).toBe('math');
    expect(r.items[1]!.kind).toBe('plot');
  });
});
