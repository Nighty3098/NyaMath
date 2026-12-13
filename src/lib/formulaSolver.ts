/**
 * lib/formulaSolver — решение формулы относительно неизвестной.
 *
 * Формула из библиотеки (или шаблона) приводится к уравнению `lhs - rhs = 0`
 * и решается символьно через nerdamer; если символьного ответа нет или он не
 * считается, ищется численный корень (Брент) по сетке. Значения известных
 * переменных передаются снаружи: это и есть «связка» между формулами.
 */
import nerdamer from 'nerdamer';
import { brent } from '../engine/numeric';
import { createBaseScope, evaluateLine } from '../engine/mathEngine';

export interface Equation {
  lhs: string;
  rhs: string;
  text: string;
}

/** Разделить по `sep` на верхнем уровне (вне скобок и кавычек). */
function splitTop(s: string, sep: string): [string, string] | null {
  let depth = 0;
  let quote = false;
  for (let i = 0; i <= s.length - sep.length; i++) {
    const ch = s[i] as string;
    if (ch === '"') quote = !quote;
    else if (!quote && '([{'.includes(ch)) depth++;
    else if (!quote && ')]}'.includes(ch)) depth--;
    else if (!quote && depth === 0 && s.startsWith(sep, i)) {
      if (
        sep === '=' &&
        (s[i + 1] === '=' ||
          s[i - 1] === '<' ||
          s[i - 1] === '>' ||
          s[i - 1] === '!' ||
          s[i - 1] === ':')
      ) {
        continue;
      }
      return [s.slice(0, i).trim(), s.slice(i + sep.length).trim()];
    }
  }
  return null;
}

/** Последняя содержательная строка формулы → уравнение. */
export function equationOf(code: string): Equation | null {
  const lines = code
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//') && !l.startsWith('#'));
  const last = lines[lines.length - 1];
  if (!last) return null;
  const assign = splitTop(last, ':=');
  if (assign) return { lhs: assign[0], rhs: assign[1], text: last };
  const eq = splitTop(last, '=');
  if (eq) return { lhs: eq[0], rhs: eq[1], text: last };
  return { lhs: last, rhs: '0', text: last };
}

/** `{2, -2}` / `F*a^-1` → список решений. */
export function parseSolutionSet(text: string): string[] {
  const s = text.trim();
  if (!s || s === '{}') return [];
  if (!s.startsWith('{') || !s.endsWith('}')) return [s];
  const inner = s.slice(1, -1);
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i] as string;
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (depth === 0 && ch === ',') {
      out.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(inner.slice(start).trim());
  return out.filter(Boolean);
}

export interface FormulaSolveResult {
  ok: boolean;
  /** Главное решение (первое конечное). */
  value: number | null;
  /** Все найденные конечные решения. */
  values: number[];
  /** Символьное выражение для неизвестной, если было. */
  expression: string | null;
  error: string | null;
}

function evalAt(
  expr: string,
  known: Record<string, number>,
  target?: string,
  x?: number,
): number | null {
  try {
    const scope = createBaseScope();
    for (const [k, v] of Object.entries(known)) {
      if (Number.isFinite(v)) scope[k] = v;
    }
    if (target !== undefined && x !== undefined) scope[target] = x;
    const r = evaluateLine(`${expr} =`, scope);
    if (r.error) return null;
    const n = Number(r.value);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function findBracket(f: (x: number) => number | null): [number, number] | null {
  const grid = [-1e6, -1e5, -1e4, -1e3, -100, -10, -1, 0, 1, 10, 100, 1e3, 1e4, 1e5, 1e6];
  let prev: { x: number; y: number } | null = null;
  for (const x of grid) {
    const y = f(x);
    if (y === null) {
      prev = null;
      continue;
    }
    if (prev && prev.y * y <= 0) return [prev.x, x];
    prev = { x, y };
  }
  return null;
}

/**
 * Решить формулу относительно `target` при известных значениях.
 * Символьно (nerdamer), затем численно (Брент).
 */
export function solveFormula(
  code: string,
  target: string,
  known: Record<string, number>,
): FormulaSolveResult {
  const eq = equationOf(code);
  if (!eq) {
    return { ok: false, value: null, values: [], expression: null, error: 'empty formula' };
  }
  const expr = `(${eq.lhs}) - (${eq.rhs})`;
  let symbolic: string[] = [];
  try {
    const solved = (
      nerdamer(expr) as unknown as { solveFor: (v: string) => { text: () => string } }
    ).solveFor(target);
    symbolic = parseSolutionSet(solved.text());
  } catch {
    symbolic = [];
  }
  const values: number[] = [];
  for (const s of symbolic) {
    const v = evalAt(s, known);
    if (v !== null && !values.some((x) => Math.abs(x - v) < 1e-9)) values.push(v);
  }
  if (values.length) {
    return {
      ok: true,
      value: values[0] as number,
      values,
      expression: symbolic[0] ?? null,
      error: null,
    };
  }

  const f = (x: number): number | null => evalAt(expr, known, target, x);
  const br = findBracket(f);
  if (br) {
    try {
      const root = brent((x) => f(x) ?? NaN, br[0], br[1]);
      if (Number.isFinite(root)) {
        return { ok: true, value: root, values: [root], expression: null, error: null };
      }
    } catch {
      /* ниже общая ошибка */
    }
  }
  return {
    ok: false,
    value: null,
    values: [],
    expression: symbolic[0] ?? null,
    error: symbolic.length
      ? 'solution could not be evaluated with the known values'
      : `no solution for ${target}`,
  };
}

/** Переменные формулы (если в БД нет готового списка). */
export function formulaVariables(code: string): string[] {
  const skip = new Set([
    'sin',
    'cos',
    'tan',
    'cot',
    'asin',
    'acos',
    'atan',
    'sqrt',
    'cbrt',
    'log',
    'ln',
    'exp',
    'abs',
    'floor',
    'ceil',
    'round',
    'min',
    'max',
    'if',
    'pi',
    'e',
    'j',
    'i',
  ]);
  const ids = new Set<string>();
  for (const m of code.matchAll(/[A-Za-z_]\w*/g)) {
    if (!skip.has(m[0])) ids.add(m[0]);
  }
  return [...ids];
}
