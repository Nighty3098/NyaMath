/**
 * lib/resultDisplay — какая строка результата показывается в блоке.
 *
 * `expr = subst = result` (Calcpad-стиль) или сразу `expr = result`, в
 * зависимости от настройки «Показывать подстановку» в меню «Вид».
 * Вынесено из MathBlockView, чтобы поведение тестировалось без DOM.
 */

export interface ResultDisplayBlock {
  kind: string;
  displayLatex: string;
  resultLatex: string;
  substLatex?: string | null;
  resultTable?: unknown | null;
  error: string | null;
  isOutput: boolean;
}

export function resultTex(b: ResultDisplayBlock, showSubst: boolean): string {
  if (!b.displayLatex) return '';
  const lhs = b.displayLatex.replace(/=\s*$/, '').trim();
  // Матрицы/векторы показываем отдельной таблицей, в формуле оставляем только `=`.
  if (b.resultTable) return b.isOutput && !b.error ? `${lhs} =` : b.displayLatex;
  if (b.error || !b.isOutput || !b.resultLatex) return b.displayLatex;
  const subst = showSubst && b.kind === 'math' ? (b.substLatex ?? '').trim() : '';
  if (subst) return `${lhs} = ${subst} = ${b.resultLatex}`;
  return `${lhs} = ${b.resultLatex}`;
}
