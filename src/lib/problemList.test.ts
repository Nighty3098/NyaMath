import { describe, expect, it } from 'vitest';
import type { MathBlockData } from '../engine/dependencies';
import { collectProblems } from './problemList';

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

describe('problemList', () => {
  it('разделяет ошибки и заметки, сохраняя порядок по y', () => {
    const { errors, notes } = collectProblems({
      a: block('a', 30, { error: 'вторая' }),
      b: block('b', 10, { error: 'первая' }),
      c: block('c', 20, { comment: '  заметка  ' }),
      d: block('d', 5, { comment: '   ' }),
    });
    expect(errors.map((e) => e.text)).toEqual(['первая', 'вторая']);
    expect(notes.map((n) => n.text)).toEqual(['заметка']);
    expect(notes[0]!.kind).toBe('note');
  });

  it('сниппет: первая строка, обрезанная до 60 символов', () => {
    const raw = `${'x'.repeat(80)}\nвторая`;
    const { errors } = collectProblems({ a: block('a', 1, { rawInput: raw, error: 'e' }) });
    expect(errors[0]!.snippet.length).toBe(60);
    expect(errors[0]!.snippet.endsWith('…')).toBe(true);
  });

  it('пустой лист → пусто', () => {
    expect(collectProblems({})).toEqual({ errors: [], notes: [] });
  });
});
