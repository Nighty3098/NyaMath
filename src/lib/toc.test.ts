import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../engine/dependencies';
import {
  buildOutline,
  headingOf,
  isTocText,
  renderRefText,
  resolveRef,
  splitRefs,
  tocLines,
} from './toc';

function block(
  id: string,
  y: number,
  rawInput: string,
  kind: MathBlockData['kind'] = 'text',
): MathBlockData {
  return {
    id,
    x: 80,
    y,
    rawInput,
    displayLatex: '',
    resultStr: '',
    resultLatex: '',
    resultValue: null,
    error: null,
    dependencies: [],
    definedVar: null,
    isOutput: false,
    kind,
    plotPreview: null,
  };
}

describe('toc: заголовки', () => {
  it('узнаёт #, ##, ### и вариант после //', () => {
    expect(headingOf('# Введение')).toEqual({ level: 1, title: 'Введение' });
    expect(headingOf('// ## Метод')).toEqual({ level: 2, title: 'Метод' });
    expect(headingOf('### Детали')).toEqual({ level: 3, title: 'Детали' });
    expect(headingOf('###')).toBeNull();
    expect(headingOf('#### Слишком глубоко')).toBeNull();
    expect(headingOf('обычный текст')).toBeNull();
  });

  it('маркер оглавления', () => {
    expect(isTocText('[[toc]]')).toBe(true);
    expect(isTocText('// [[TOC]]')).toBe(true);
    expect(isTocText('[[toc]] и ещё')).toBe(false);
    expect(isTocText('текст')).toBe(false);
  });
});

describe('toc: outline', () => {
  const blocks: Record<string, MathBlockData> = {
    a: block('a', 10, '# Введение'),
    m: block('m', 20, '# Формула', 'math'),
    b: block('b', 30, '// ## Метод'),
    c: block('c', 40, '### Детали'),
    d: block('d', 5, '# Результаты'),
  };

  it('сортирует по y и нумерует иерархию', () => {
    const outline = buildOutline(blocks);
    expect(outline.map((e) => [e.title, e.number])).toEqual([
      ['Результаты', '1'],
      ['Введение', '2'],
      ['Метод', '2.1'],
      ['Детали', '2.1.1'],
    ]);
  });

  it('math-блоки не попадают в оглавление', () => {
    expect(buildOutline(blocks).some((e) => e.id === 'm')).toBe(false);
  });

  it('первый заголовок 2-го уровня не получает 0.', () => {
    const outline = buildOutline({ a: block('a', 10, '## Раз') });
    expect(outline[0]!.number).toBe('1');
  });

  it('tocLines: номер + название', () => {
    expect(tocLines(buildOutline({ a: block('a', 10, '# Раз') }))).toEqual(['1 Раз']);
  });
});

describe('toc: ссылки', () => {
  const outline = buildOutline({
    a: block('a', 10, '# Введение'),
    b: block('b', 30, '# Метод'),
  });

  it('резолвит @id, #заголовок и префикс без регистра', () => {
    expect(resolveRef(outline, '@b')?.title).toBe('Метод');
    expect(resolveRef(outline, '#введение')?.title).toBe('Введение');
    expect(resolveRef(outline, '#мет')?.title).toBe('Метод');
    expect(resolveRef(outline, 'a')?.title).toBe('Введение');
    expect(resolveRef(outline, '#нет такого')).toBeNull();
  });

  it('splitRefs режет текст на куски и ссылки с псевдонимом', () => {
    const parts = splitRefs('см. [[#Метод]] и [[@a|начало]]');
    expect(parts).toEqual([
      { type: 'text', text: 'см. ' },
      { type: 'ref', target: '#Метод', alias: undefined, raw: '[[#Метод]]' },
      { type: 'text', text: ' и ' },
      { type: 'ref', target: '@a', alias: 'начало', raw: '[[@a|начало]]' },
    ]);
  });

  it('renderRefText подставляет номер и название', () => {
    expect(renderRefText('см. [[#Метод]]', outline)).toBe('см. §2 Метод');
    expect(renderRefText('[[@a|в начало]]', outline)).toBe('в начало');
    expect(renderRefText('[[#битая]]', outline)).toBe('[[#битая]]');
  });
});
