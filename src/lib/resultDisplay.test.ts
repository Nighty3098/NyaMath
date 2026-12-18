import { describe, expect, it } from 'vitest';
import { resultTex, type ResultDisplayBlock } from './resultDisplay';

const block = (patch: Partial<ResultDisplayBlock> = {}): ResultDisplayBlock => ({
  kind: 'math',
  displayLatex: 'x^2 =',
  resultLatex: '4',
  substLatex: '2^2',
  error: null,
  isOutput: true,
  ...patch,
});

describe('resultTex: подстановка', () => {
  it('включена: expr = subst = result', () => {
    expect(resultTex(block(), true)).toBe('x^2 = 2^2 = 4');
  });

  it('выключена: сразу expr = result', () => {
    expect(resultTex(block(), false)).toBe('x^2 = 4');
  });

  it('подстановка только у math-блоков', () => {
    expect(resultTex(block({ kind: 'program' }), true)).toBe('x^2 = 4');
  });

  it('нет подстановки → expr = result при любой настройке', () => {
    expect(resultTex(block({ substLatex: '' }), true)).toBe('x^2 = 4');
  });

  it('ошибка/не-вывод → исходное выражение', () => {
    expect(resultTex(block({ error: 'bad' }), true)).toBe('x^2 =');
    expect(resultTex(block({ isOutput: false }), true)).toBe('x^2 =');
  });

  it('большая матрица с таблицей → expr =', () => {
    expect(resultTex(block({ resultTable: { rowCount: 5, colCount: 5 } }), true)).toBe('x^2 =');
    expect(resultTex(block({ resultTable: { rowCount: 5, colCount: 5 }, error: 'e' }), true)).toBe(
      'x^2 =',
    );
  });

  it('маленькая матрица → expr = result, таблица не нужна', () => {
    expect(resultTex(block({ resultTable: { rowCount: 2, colCount: 2 } }), true)).toBe(
      'x^2 = 2^2 = 4',
    );
  });

  it('пустой displayLatex → пусто', () => {
    expect(resultTex(block({ displayLatex: '' }), true)).toBe('');
  });
});
