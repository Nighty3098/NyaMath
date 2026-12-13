/**
 * ruAliases — русские имена функций в духе SMath Studio.
 *
 * Переписываем ТОЛЬКО вызовы (`синус(` → `sin(`), поэтому переменная с именем
 * `сумма` без скобок остаётся переменной. Работает независимо от языка
 * интерфейса: английские имена никто не отнимает.
 */

/** Русское имя функции (в нижнем регистре) → каноническое имя NyaMath. */
export const RU_FUNCTION_ALIASES: Record<string, string> = {
  корень: 'sqrt',
  квкорень: 'sqrt',
  кубкорень: 'cbrt',
  синус: 'sin',
  косинус: 'cos',
  тангенс: 'tan',
  котангенс: 'cot',
  арксинус: 'asin',
  арккосинус: 'acos',
  арктангенс: 'atan',
  экспонента: 'exp',
  логарифм: 'log',
  натуральный_логарифм: 'ln',
  модуль: 'abs',
  знак: 'sign',
  минимум: 'min',
  максимум: 'max',
  сумма: 'sum',
  произведение: 'prod',
  среднее: 'mean',
  медиана: 'median',
  определитель: 'det',
  обратная: 'inv',
  транспонировать: 'transpose',
  длина: 'length',
  последний: 'last',
  факториал: 'factorial',
  округлить: 'round',
  вниз: 'floor',
  вверх: 'ceil',
  предел: 'limit',
  остаток: 'mod',
  степень: 'pow',
};

const RU_CALL = /(?<![\p{L}\p{N}_])([\p{Script=Cyrillic}_][\p{L}\p{N}_]*)\s*(?=\()/gu;

/** Заменить русские имена вызываемых функций на канонические. */
export function localizeFunctionNames(input: string): string {
  return input.replace(RU_CALL, (whole, name: string) => {
    const mapped = RU_FUNCTION_ALIASES[name.toLowerCase()];
    return mapped ?? whole;
  });
}
