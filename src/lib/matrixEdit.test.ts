import { describe, expect, it } from 'vitest';
import {
  addCol,
  addRow,
  deleteSpan,
  matrixCols,
  matrixDraftFrom,
  pasteTable,
  removeCol,
  removeRow,
  serializeMatrixDraft,
  setCell,
} from './matrixEdit';

describe('matrixDraftFrom', () => {
  it('разбирает присваивание матрицы с префиксом', () => {
    const m = matrixDraftFrom('M := [1, 2; 3, 4]')!;
    expect(m).not.toBeNull();
    expect(m.prefix).toBe('M := ');
    expect(m.suffix).toBe('');
    expect(m.rows).toEqual([
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('разбирает голый литерал и вектор-строку', () => {
    expect(matrixDraftFrom('[1, 2, 3]')!.rows).toEqual([['1', '2', '3']]);
    expect(matrixDraftFrom('[5]')!.rows).toEqual([['5']]);
  });

  it('сохраняет суффикс после скобки', () => {
    const m = matrixDraftFrom('A := [1, 2; 3, 4]^T')!;
    expect(m.suffix).toBe('^T');
  });

  it('не трогает индексацию A[1, 2] и f(x)[1]', () => {
    expect(matrixDraftFrom('A[1, 2]')).toBeNull();
    expect(matrixDraftFrom('f(x)[1]')).toBeNull();
  });

  it('понимает матрицу внутри вызова функции', () => {
    const m = matrixDraftFrom('det([1, 2; 3, 4])')!;
    expect(m.prefix).toBe('det(');
    expect(m.suffix).toBe(')');
  });

  it('не режет по разделителям внутри вложенных скобок', () => {
    const m = matrixDraftFrom('[f(1, 2), 3; 4, 5]')!;
    expect(m.rows[0]).toEqual(['f(1, 2)', '3']);
  });

  it('незакрытая скобка → null', () => {
    expect(matrixDraftFrom('M := [1, 2')).toBeNull();
  });

  it('пустой литерал [] → одна пустая ячейка', () => {
    expect(matrixDraftFrom('[]')!.rows).toEqual([['']]);
  });
});

describe('serializeMatrixDraft', () => {
  it('собирает обратно в каноничном виде', () => {
    expect(
      serializeMatrixDraft({
        prefix: 'M := ',
        suffix: '',
        rows: [
          ['1', '2'],
          ['3', '4'],
        ],
      }),
    ).toBe('M := [1, 2; 3, 4]');
  });

  it('roundtrip: разбор → сборка сохраняет префикс/суффикс', () => {
    const src = 'A := [1, 2; 3, 4]^T';
    expect(serializeMatrixDraft(matrixDraftFrom(src)!)).toBe(src);
  });
});

describe('правка сетки', () => {
  const base = matrixDraftFrom('M := [1, 2; 3, 4]')!;

  it('matrixCols — по самой длинной строке', () => {
    expect(matrixCols(base)).toBe(2);
    expect(matrixCols({ prefix: '', suffix: '', rows: [['1'], ['1', '2', '3']] })).toBe(3);
  });

  it('setCell меняет только нужную ячейку', () => {
    const m = setCell(base, 1, 0, '10*kg');
    expect(m.rows).toEqual([
      ['1', '2'],
      ['10*kg', '4'],
    ]);
    expect(serializeMatrixDraft(m)).toBe('M := [1, 2; 10*kg, 4]');
  });

  it('addRow добавляет строку нулей нужной ширины', () => {
    expect(addRow(base).rows).toEqual([
      ['1', '2'],
      ['3', '4'],
      ['0', '0'],
    ]);
    expect(addRow(base, 0).rows[0]).toEqual(['0', '0']);
  });

  it('addCol добавляет столбец нулей во все строки', () => {
    expect(addCol(base).rows).toEqual([
      ['1', '2', '0'],
      ['3', '4', '0'],
    ]);
    expect(addCol(base, 0).rows[0]).toEqual(['0', '1', '2']);
  });

  it('removeRow/removeCol не оставляют матрицу пустой', () => {
    expect(removeRow(base, 0).rows).toEqual([['3', '4']]);
    expect(removeCol(base, 1).rows).toEqual([['1'], ['3']]);
    const one = matrixDraftFrom('[7]')!;
    expect(removeRow(one, 0)).toBe(one);
    expect(removeCol(one, 0)).toBe(one);
  });

  it('ragged-строки добиваются нулями при добавлении столбца', () => {
    const m = matrixDraftFrom('M := [1, 2; 3]')!;
    expect(addCol(m).rows).toEqual([
      ['1', '2', '0'],
      ['3', '0', '0'],
    ]);
  });

  it('pasteTable вклеивает таблицу с указанной ячейки и растит сетку', () => {
    const m = pasteTable(base, 1, 1, [
      ['5', '6'],
      ['7', '8'],
    ]);
    expect(m.rows).toEqual([
      ['1', '2', '0'],
      ['3', '5', '6'],
      ['0', '7', '8'],
    ]);
  });
});

describe('deleteSpan (Del по выделению)', () => {
  const base = matrixDraftFrom('M := [1, 2, 3; 4, 5, 6; 7, 8, 9]')!;

  it('полностью выделенная строка удаляется', () => {
    expect(deleteSpan(base, { r0: 1, r1: 1, c0: 0, c1: 2 }).rows).toEqual([
      ['1', '2', '3'],
      ['7', '8', '9'],
    ]);
  });

  it('несколько выделенных строк удаляются', () => {
    expect(deleteSpan(base, { r0: 0, r1: 1, c0: 0, c1: 2 }).rows).toEqual([['7', '8', '9']]);
  });

  it('полностью выделенный столбец удаляется', () => {
    expect(deleteSpan(base, { r0: 0, r1: 2, c0: 1, c1: 1 }).rows).toEqual([
      ['1', '3'],
      ['4', '6'],
      ['7', '9'],
    ]);
  });

  it('частичное выделение очищает ячейки', () => {
    expect(deleteSpan(base, { r0: 1, r1: 2, c0: 0, c1: 1 }).rows).toEqual([
      ['1', '2', '3'],
      ['', '', '6'],
      ['', '', '9'],
    ]);
  });

  it('вся матрица → одна пустая ячейка', () => {
    expect(deleteSpan(base, { r0: 0, r1: 2, c0: 0, c1: 2 }).rows).toEqual([['']]);
  });

  it('перевёрнутый диапазон нормализуется', () => {
    expect(deleteSpan(base, { r0: 2, r1: 0, c0: 2, c1: 0 }).rows).toEqual([['']]);
  });

  it('выход за границы обрезается', () => {
    expect(deleteSpan(base, { r0: -5, r1: 99, c0: 0, c1: 0 }).rows).toEqual([
      ['2', '3'],
      ['5', '6'],
      ['8', '9'],
    ]);
  });
});
