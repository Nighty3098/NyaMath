/**
 * lib/resultDisplay — какая строка результата показывается в блоке.
 *
 * `expr = subst = result` (Calcpad-стиль) или сразу `expr = result`, в
 * зависимости от настройки «Показывать подстановку» в меню «Вид».
 * Вынесено из MathBlockView, чтобы поведение тестировалось без DOM.
 */

/** Минимум полей таблицы, нужный для решения о её показе. */
export interface MatrixTableShape {
  rowCount: number;
  colCount: number;
}

export interface ResultDisplayBlock {
  kind: string;
  displayLatex: string;
  resultLatex: string;
  substLatex?: string | null;
  resultTable?: MatrixTableShape | null;
  error: string | null;
  isOutput: boolean;
}

/** Порог, начиная с которого valueToLatex обрезает матрицу до размеров. */
export const MATRIX_TABLE_LIMIT = 24;

/**
 * Нужна ли таблица-превью под результатом. Маленькие матрицы и векторы
 * полностью видны в KaTeX-формуле — дублирующая таблица только шумит;
 * оставляем её лишь для обрезанных больших матриц.
 */
export function showMatrixTable(table: MatrixTableShape | null | undefined): boolean {
  return !!table && table.rowCount * table.colCount > MATRIX_TABLE_LIMIT;
}

export function resultTex(b: ResultDisplayBlock, showSubst: boolean): string {
  if (!b.displayLatex) return '';
  const lhs = b.displayLatex.replace(/=\s*$/, '').trim();
  // Обрезанная матрица: в формуле оставляем только `=`, детали даёт таблица.
  if (showMatrixTable(b.resultTable) && b.isOutput && !b.error) return `${lhs} =`;
  if (b.error || !b.isOutput || !b.resultLatex) return b.displayLatex;
  const subst = showSubst && b.kind === 'math' ? (b.substLatex ?? '').trim() : '';
  if (subst) return `${lhs} = ${subst} = ${b.resultLatex}`;
  return `${lhs} = ${b.resultLatex}`;
}
