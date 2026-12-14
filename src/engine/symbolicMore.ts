/**
 * symbolicMore — расширенный символьный слой поверх nerdamer.
 *
 * nerdamer умеет diff/solve/expand/simplify, но не умеет limit/Laplace/series.
 * Здесь они собраны из того, что есть:
 *  - limit: подстановка → правило Лопиталя для дробей → численная оценка;
 *  - series: ряд Тейлора через последовательные производные;
 *  - Laplace/обратный: таблица базовых пар + линейность;
 *  - solve: solveFor с разбором множества решений.
 *
 * Модуль не зависит от mathEngine (его вызывает packs), поэтому численную
 * проверку делает mathjs напрямую.
 */
import nerdamer from 'nerdamer';
import { evaluate as mjsEval } from 'mathjs';

interface NerdamerEntity {
  text(): string;
  sub(a: string, b: string): NerdamerEntity;
  diff(v: string): NerdamerEntity;
  numerator(): NerdamerEntity;
  denominator(): NerdamerEntity;
  expand(): NerdamerEntity;
  simplify(): NerdamerEntity;
  evaluate(): NerdamerEntity;
}

const n = (e: string): NerdamerEntity => nerdamer(e) as unknown as NerdamerEntity;

const sax = (e: string): string => {
  try {
    return n(e).toString();
  } catch {
    return e;
  }
};

const diffOf = (e: string, v: string): string => n(e).diff(v).text();

const subAt = (e: string, v: string, p: string): string | null => {
  try {
    return n(e).sub(v, p).evaluate().text();
  } catch {
    return null;
  }
};

const toNumber = (s: string | null): number | null => {
  if (s === null) return null;
  try {
    const v = mjsEval(s);
    const num = Number(v);
    return Number.isFinite(num) ? num : null;
  } catch {
    return null;
  }
};

const fmt = (v: number): string => {
  if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity';
  return String(Number(v.toPrecision(10)));
};

const isInfinite = (s: string | null): boolean => !!s && /Infinity|inf/i.test(s);
const isNanLike = (s: string | null): boolean => !s || /nan|undefined/i.test(s);

/** Разделить числитель/знаменатель верхнего уровня: `sin(x)/x` → [sin(x), x]. */
function splitFraction(expr: string): [string, string] | null {
  let depth = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i] as string;
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (depth === 0 && ch === '/') return [expr.slice(0, i), expr.slice(i + 1)];
  }
  return null;
}

/** Оценка предела численно: h → 0 или x → ∞. */
function numericLimit(expr: string, v: string, p: string): string {
  const at = (x: number): number | null => toNumber(subAt(expr, v, String(x)));
  if (/^-?Infinity$/i.test(p) || p === '∞') {
    const sign = /^-/.test(p) ? -1 : 1;
    const seq = [1e6, 1e9, 1e12].map((x) => at(sign * x));
    const last = seq[seq.length - 1];
    if (last === null || last === undefined) return 'undefined';
    if (Math.abs(last) < 1e-9) return '0';
    return fmt(last);
  }
  const pn = toNumber(p);
  if (pn === null) return 'undefined';
  let left: number | null = null;
  let right: number | null = null;
  for (const h of [1e-3, 1e-4, 1e-5, 1e-6]) {
    const l = at(pn - h);
    const r = at(pn + h);
    if (l !== null && r !== null) {
      left = l;
      right = r;
    }
  }
  if (left === null || right === null) return 'undefined';
  const avg = (left + right) / 2;
  const spread = Math.abs(left - right);
  if (!Number.isFinite(avg)) return 'undefined';
  // расхождение слева/справа больше процента — предел не существует
  if (spread > 1e-3 * Math.max(1, Math.abs(avg))) return 'undefined';
  return fmt(avg);
}

/** Предел: подстановка, затем Лопиталь для дробей, затем численно. */
export function symbolicLimit(expr: string, v: string, point: string): string {
  const frac = splitFraction(expr);
  const denAt = frac ? subAt(frac[1], v, point) : null;
  const denZero = denAt !== null && Math.abs(toNumber(denAt) ?? NaN) < 1e-12;
  const direct = subAt(expr, v, point);
  // 0/0 nerdamer иногда упрощает до 0: при нулевом знаменателе подстановке не верим.
  if (!denZero && !isNanLike(direct) && !isInfinite(direct)) {
    const num = toNumber(direct);
    if (num !== null) return fmt(num);
  }

  if (frac) {
    let [num, den] = frac;
    for (let k = 0; k < 6; k++) {
      const nv = subAt(num, v, point);
      const dv = subAt(den, v, point);
      const nz = toNumber(nv);
      const dz = toNumber(dv);
      const zeroZero = nz !== null && dz !== null && Math.abs(nz) < 1e-12 && Math.abs(dz) < 1e-12;
      const infInf = isInfinite(nv) && isInfinite(dv);
      if (!zeroZero && !infInf) break;
      num = diffOf(num, v);
      den = diffOf(den, v);
    }
    const after = subAt(`(${num})/(${den})`, v, point);
    const an = toNumber(after);
    if (an !== null) return fmt(an);
    if (after !== null && isInfinite(after)) return after;
  }
  return numericLimit(expr, v, point);
}

/** Ряд Тейлора до порядка order (включительно) вокруг point. */
export function symbolicSeries(expr: string, v: string, point: string, order = 6): string {
  const k = Math.max(0, Math.min(30, Math.floor(order)));
  const parts: string[] = [];
  let d = expr;
  let fact = 1;
  for (let i = 0; i <= k; i++) {
    const val = subAt(d, v, point);
    if (val !== null && val !== '0') {
      const pow = i === 0 ? '' : `*(${v}-(${point}))^${i}`;
      parts.push(`(${val})${pow}/${fact}`);
    }
    d = diffOf(d, v);
    fact *= i + 1;
  }
  if (!parts.length) return '0';
  try {
    return n(parts.join('+')).expand().toString();
  } catch {
    return parts.join(' + ');
  }
}

/** Разделить сумму на слагаемые верхнего уровня, сохраняя знаки. */
function splitSum(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] as string;
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (depth === 0 && (ch === '+' || ch === '-') && i > start) {
      const prev = s[i - 1] as string;
      const next = s[i + 1] ?? '';
      if ((prev === 'e' || prev === 'E') && /\d/.test(next)) continue;
      if ('*/^('.includes(prev)) continue;
      out.push(s.slice(start, i));
      start = i;
    }
  }
  out.push(s.slice(start));
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Коэффициент в начале слагаемого: `2*`, `-1/3*`, отсутствует → 1. */
function splitCoef(term: string): { coef: string; rest: string } {
  const m = /^([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:\/[\d.]+)?)\*/.exec(term);
  if (m) return { coef: m[1] as string, rest: term.slice(m[0].length) };
  if (term.startsWith('-')) return { coef: '-1', rest: term.slice(1) };
  return { coef: '1', rest: term };
}

/** a из `a*t` / `t` (для sin/cos/exp аргумента). */
function rateOf(arg: string): string | null {
  const a = arg.trim();
  if (a === 't') return '1';
  if (a.endsWith('*t')) return a.slice(0, -2);
  return null;
}

/** Константа под s²+a²: 4 → 2, 2 → sqrt(2). */
function sqrtExpr(c: string): string {
  const num = Number(c);
  if (Number.isFinite(num)) {
    const s = Math.sqrt(num);
    if (Math.abs(s - Math.round(s)) < 1e-12) return String(Math.round(s));
  }
  return `sqrt(${c})`;
}

/** Прямое преобразование Лапласа для одного слагаемого. */
function laplaceTerm(term: string): string | null {
  const { coef, rest } = splitCoef(term.replace(/\s+/g, ''));
  let body = rest;
  let tPow = 0;
  let expRate: string | null = null;
  let trig: { kind: 'sin' | 'cos' | 'sinh' | 'cosh'; a: string } | null = null;

  const tMatch = /^t(?:\^(\d+))?/.exec(body);
  if (tMatch) {
    tPow = tMatch[1] ? Number(tMatch[1]) : 1;
    body = body.slice(tMatch[0].length);
    if (body.startsWith('*')) body = body.slice(1);
  }
  const expMatch =
    /^exp\(([^)]+)\)/.exec(body) ?? /^e\^\(([^)]+)\)/.exec(body) ?? /^e\^(.+)$/.exec(body);
  if (expMatch) {
    expRate = rateOf(expMatch[1] as string);
    if (expRate === null) return null;
    body = body.slice(expMatch[0].length);
    if (body.startsWith('*')) body = body.slice(1);
  }
  const trigMatch = /^(sin|cos|sinh|cosh)\(([^)]+)\)$/.exec(body);
  if (trigMatch) {
    const a = rateOf(trigMatch[2] as string);
    if (a === null) return null;
    trig = { kind: trigMatch[1] as 'sin', a };
    body = '';
  }
  if (body !== '') return null;

  const fact = (k: number): number => {
    let f = 1;
    for (let i = 2; i <= k; i++) f *= i;
    return f;
  };
  if (trig) {
    if (tPow !== 0 || expRate !== null) return null;
    const { kind, a } = trig;
    if (kind === 'sin') return `${coef}*${a}/(s^2+${a}^2)`;
    if (kind === 'cos') return `${coef}*s/(s^2+${a}^2)`;
    if (kind === 'sinh') return `${coef}*${a}/(s^2-${a}^2)`;
    return `${coef}*s/(s^2-${a}^2)`;
  }
  if (expRate !== null) {
    return `${coef}*${fact(tPow)}/(s-(${expRate}))^${tPow + 1}`;
  }
  if (tPow > 0) return `${coef}*${fact(tPow)}/s^${tPow + 1}`;
  return `${coef}/s`;
}

/** Прямое преобразование Лапласа (таблица + линейность). */
export function symbolicLaplace(expr: string, tVar: string, sVar: string): string {
  const expanded = (() => {
    try {
      return n(expr).expand().toString();
    } catch {
      return expr;
    }
  })();
  const terms = splitSum(expanded);
  const parts: string[] = [];
  for (const term of terms) {
    const mapped = laplaceTerm(term.replace(new RegExp(`\\b${tVar}\\b`, 'g'), 't'));
    if (mapped === null) {
      throw new Error(`Laplace: не поддержано слагаемое ${term}`);
    }
    parts.push(mapped.replace(/\bs\b/g, sVar));
  }
  try {
    return n(parts.join('+')).simplify().toString();
  } catch {
    return parts.join(' + ');
  }
}

/** Обратное преобразование Лапласа: простые дроби табличного вида. */
export function symbolicInverseLaplace(expr: string, sVar: string, tVar: string): string {
  const src = sVar === 's' ? expr : expr.replace(new RegExp(`\\b${sVar}\\b`, 'g'), 's');
  const terms = splitSum(src.replace(/\s+/g, ''));
  const out: string[] = [];
  for (const term of terms) {
    const { coef, rest } = splitCoef(term);
    let m = /^s\/\(s\^2\+(\d+(?:\.\d+)?)\)$/.exec(rest);
    if (m) {
      const a = sqrtExpr(m[1] as string);
      out.push(`${coef}*cos(${a}*t)`);
      continue;
    }
    m = /^1\/\(s\^2\+(\d+(?:\.\d+)?)\)$/.exec(rest);
    if (m) {
      const a = sqrtExpr(m[1] as string);
      out.push(`${coef}/(${a})*sin(${a}*t)`);
      continue;
    }
    m = /^1\/\(s-\((.+)\)\)$/.exec(rest) ?? /^1\/\(s\+(\d+(?:\.\d+)?)\)$/.exec(rest);
    if (m) {
      const a = /^1\/\(s\+/.test(rest) ? `-${m[1]}` : (m[1] as string);
      out.push(`${coef}*exp((${a})*t)`);
      continue;
    }
    m = /^1\/s\^(\d+)$/.exec(rest);
    if (m) {
      const k = Number(m[1]);
      let f = 1;
      for (let i = 2; i < k; i++) f *= i;
      out.push(`${coef}*t^${k - 1}/${f}`);
      continue;
    }
    throw new Error(`Обратный Laplace: не поддержано ${term}`);
  }
  try {
    return n(out.join('+').replace(/\bt\b/g, tVar)).simplify().toString();
  } catch {
    return out.join(' + ');
  }
}

/** Решение уравнения относительно переменной: список решений строками. */
export function symbolicSolve(expr: string, v: string): string[] {
  const solved = (
    nerdamer(expr) as unknown as { solveFor: (x: string) => { text: () => string } }
  ).solveFor(v);
  const text = solved.text().trim();
  if (!text || text === '{}') return [];
  if (!text.startsWith('{') || !text.endsWith('}')) return [text];
  const inner = text.slice(1, -1);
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

/** Упростить для подписи/тестов. */
export function symbolicSimplify(expr: string): string {
  return sax(expr);
}
