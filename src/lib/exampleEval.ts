/**
 * lib/exampleEval — посчитать пример из справочника, не меняя лист.
 * Копия scope документа + построчное выполнение; ошибка возвращается строкой.
 */
import { evaluateLine, formatResult, type Scope } from '../engine/mathEngine';

export function evaluateExample(
  code: string,
  scope: Scope,
): { result: string; error: string | null } {
  const local = { ...scope };
  let last: unknown = null;
  for (const line of code.split('\n')) {
    const s = line.trim();
    if (!s || s.startsWith('//') || s.startsWith('#')) continue;
    const r = evaluateLine(s, local);
    if (r.error) return { result: '', error: r.error };
    last = r.value;
  }
  return { result: formatResult(last), error: null };
}
