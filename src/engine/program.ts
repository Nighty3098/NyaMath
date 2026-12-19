/**
 * Программные блоки.
 *
 * Синтаксис (по одной конструкции на строку, отступы — для читаемости):
 *   x := expr        локальное присваивание (также `x <- expr`)
 *   expr             выражение (значение запоминается; последнее = результат)
 *   return expr      вернуть значение досрочно
 *   assert cond      контракт: ошибка с номером строки, если условие ложно
 *   if cond          ... [else ...] end
 *   for i in expr    ... end      (expr: вектор, матрица, `a..b`, число n → 1..n)
 *   while cond       ... end      (лимит 100000 итераций)
 *   break / continue
 *   breakpoint       точка останова для отладчика (на выполнение не влияет)
 *
 * Диапазоны: `1..10`, `0,0.5..2` (включительно). Читает глобалы документа,
 * пишет только в локалы; наружу уходит result (+ exportName на уровне стора).
 */
import {
  math,
  getCompiledPre,
  convertToUnit,
  extractDependencies,
  formatResult,
  humanizeMathError,
  preprocessJ,
  preprocessRanges,
  resolveUnit,
  splitOffUnit,
  splitOnError,
  stripOnError,
} from './mathEngine';
import { isBigNumberLike, type Scope } from './core';
import type { EvalFunction } from 'mathjs';
import { t } from '../i18n';

const MAX_WHILE = 100000;
const MAX_FOR = 100000;
const MAX_LINES = 2000;

interface CodeLine {
  no: number;
  text: string;
}

function toLines(src: string): CodeLine[] {
  return src
    .split('\n')
    .map((raw, i) => {
      const cut = raw.split('//')[0];
      return { no: i + 1, text: cut.trim() };
    })
    .filter((l) => l.text !== '');
}

const ASSIGN_RE = /^([A-Za-z_]\w*)\s*(:=|<-)\s*(.+)$/;
/** Mathcad-программы пишут элементы массива как `A[i] := …` / `M[i,j] := …`. */
const INDEX_ASSIGN_RE = /^([A-Za-z_]\w*)\s*\[([^\]]+)\]\s*(:=|<-)\s*(.+)$/;
/** Локальная функция внутри программы: `f(x) := x^2` (в т.ч. рекурсивная). */
const LOCAL_FN_RE = /^([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(:=|<-)\s*(.+)$/;
const FOR_RE = /^for\s+([A-Za-z_]\w*)\s+in\s+(.+)$/i;
const IF_RE = /^if\s+(.+)$/i;
const ELSE_IF_RE = /^else\s+if\s+(.+)$/i;
const WHILE_RE = /^while\s+(.+)$/i;
const RETURN_RE = /^return\b\s*(.*)$/i;
const ASSERT_RE = /^assert\s+(.+)$/i;
const TRACE_RE = /^trace\s+(.+)$/i;
const BREAKPOINT_RE = /^breakpoint$/i;

export interface ProgramAnalysis {
  dependencies: string[];
  assigned: string[];
}

/* ---------- кэш разбора программ (#7) ----------
 * analyzeProgram дёргается на каждый пересчёт для каждого program-блока
 * (fingerprint + выполнение). Ключ — исходник целиком; наружу отдаём копии.
 */
const ANALYSIS_CACHE_LIMIT = 500;
const analysisCache = new Map<string, ProgramAnalysis>();

function analysisPut(key: string, v: ProgramAnalysis): void {
  if (analysisCache.has(key)) analysisCache.delete(key);
  else if (analysisCache.size >= ANALYSIS_CACHE_LIMIT) {
    const oldest = analysisCache.keys().next();
    if (!oldest.done) analysisCache.delete(oldest.value);
  }
  analysisCache.set(key, v);
}

/** Только разбор: зависимости от глобалей (имена, не покрытые локальными присваиваниями).
 *  `skip` — параметры функции: они задаются вызовом, а не документом. */
export function analyzeProgram(src: string, skip?: ReadonlySet<string>): ProgramAnalysis {
  const skipKey = skip?.size ? `|skip:${[...skip].sort().join(',')}` : '';
  const hit = analysisCache.get(src + skipKey);
  if (hit) return { dependencies: hit.dependencies.slice(), assigned: hit.assigned.slice() };
  const out = analyzeProgramUncached(src, skip);
  analysisPut(src + skipKey, out);
  return { dependencies: out.dependencies.slice(), assigned: out.assigned.slice() };
}

function analyzeProgramUncached(src: string, skip?: ReadonlySet<string>): ProgramAnalysis {
  const lines = toLines(src).slice(0, MAX_LINES);
  const definitelyAssigned = new Set<string>();
  const allAssigned = new Set<string>();
  for (const l of lines) {
    const a = l.text.match(ASSIGN_RE) ?? l.text.match(INDEX_ASSIGN_RE);
    if (a) allAssigned.add(a[1]);
    const lf = l.text.match(LOCAL_FN_RE);
    if (lf) allAssigned.add(lf[1]);
    const f = l.text.match(FOR_RE);
    if (f) allAssigned.add(f[1]);
  }
  const deps = new Set<string>();
  const partOf = (t: string): string => {
    const lf = t.match(LOCAL_FN_RE);
    if (lf) return lf[4];
    const ia = t.match(INDEX_ASSIGN_RE);
    if (ia) return `${ia[2]}, ${stripOnError(ia[4])}`;
    const a = t.match(ASSIGN_RE);
    if (a) return stripOnError(a[3]);
    const f = t.match(FOR_RE);
    if (f) return rangeToSeq(f[2]);
    const iff = t.match(IF_RE);
    if (iff) return iff[1];
    const eif = t.match(ELSE_IF_RE);
    if (eif) return eif[1];
    const w = t.match(WHILE_RE);
    if (w) return w[1];
    const r = t.match(RETURN_RE);
    if (r) return r[1];
    const am = t.match(ASSERT_RE);
    if (am) return am[1];
    const tr = t.match(TRACE_RE);
    if (tr) return tr[1];
    if (BREAKPOINT_RE.test(t)) return '';
    if (/^(end|else(\s+if\b.*)?|break|continue)$/i.test(t)) return '';
    return stripOnError(t);
  };
  const frames: { kind: 'if' | 'loop'; parent: Set<string> }[] = [];
  for (const l of lines) {
    if (/^end$/i.test(l.text)) {
      const frame = frames.pop();
      if (frame) {
        definitelyAssigned.clear();
        for (const name of frame.parent) definitelyAssigned.add(name);
      }
      continue;
    }
    if (/^else(?:\s+if\b.*)?$/i.test(l.text)) {
      const frame = frames[frames.length - 1];
      if (frame?.kind === 'if') {
        definitelyAssigned.clear();
        for (const name of frame.parent) definitelyAssigned.add(name);
      }
    }
    const lf = l.text.match(LOCAL_FN_RE);
    const part = partOf(l.text);
    if (part) {
      const params = lf
        ? lf[2]
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      for (const d of extractDependencies(part, params)) {
        if (!definitelyAssigned.has(d) && !skip?.has(d)) deps.add(d);
      }
    }
    const assignment = l.text.match(ASSIGN_RE) ?? l.text.match(INDEX_ASSIGN_RE);
    if (assignment) definitelyAssigned.add(assignment[1]);
    if (lf) definitelyAssigned.add(lf[1] as string);
    const loop = l.text.match(FOR_RE);
    if (loop) {
      frames.push({ kind: 'loop', parent: new Set(definitelyAssigned) });
      definitelyAssigned.add(loop[1]);
    } else if (IF_RE.test(l.text)) {
      frames.push({ kind: 'if', parent: new Set(definitelyAssigned) });
    } else if (WHILE_RE.test(l.text)) {
      frames.push({ kind: 'loop', parent: new Set(definitelyAssigned) });
    }
  }
  return { dependencies: [...deps], assigned: [...allAssigned] };
}

/** `a..b` / `a,s..b` с произвольными (вычисляемыми) концами → seq-выражение. */
function rangeToSeq(expr: string): string {
  const t = expr.trim();
  const m3 = t.match(/^(.*?),(.*?)\.\.(.*)$/);
  if (m3) return `seq(${m3[1]},${m3[3]},${m3[2]})`;
  const m2 = t.match(/^(.*?)\.\.(.*)$/);
  if (m2) return `seq(${m2[1]},${m2[2]})`;
  return t;
}

/** Неглубоко скопировать значение в обычный изменяемый массив (не трогаем аргумент функции). */
function toMutableArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v.map((x) => (Array.isArray(x) ? x.slice() : x));
  if (v !== null && typeof v === 'object' && 'toArray' in (v as object)) {
    const a = (v as { toArray: () => unknown }).toArray();
    return Array.isArray(a) ? a.map((x) => (Array.isArray(x) ? x.slice() : x)) : [];
  }
  return [];
}

/** Записать значение по индексам (1 или 2) в массив, создавая строки при необходимости.
 *  Индексы приходят из mathjs-выражений (1-based), внутренний массив — 0-based.
 *  Для вектора-столбца/строки один индекс пишет ЭЛЕМЕНТ, а не всю строку. */
/**
 * Можно ли `V := stack(V, …)` дописывать на месте: имя не должно быть
 * алиасом другой переменной. Разрешаем только присваивания V, `stack(V,` и
 * голое V (возврат) в тексте программы.
 */
function canAppendInPlace(src: string, name: string): boolean {
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${name}(?![\\p{L}\\p{N}_])`, 'u');
  const assign = new RegExp(`^${name}\\s*:=`);
  for (const line of src.split('\n')) {
    const s = line.trim();
    if (!re.test(s)) continue;
    if (assign.test(s) || s === name || s.includes(`stack(${name},`)) continue;
    return false;
  }
  return true;
}

/**
 * 1×1 Matrix → скаляр: иначе `A[i] := xor(...)` пишет в массив матрицы-обёртки,
 * и следующая операция получает «массив из матриц».
 */
function scalarize(v: unknown): unknown {
  try {
    const m = v as { isMatrix?: boolean; size?: () => number[]; get?: (i: number[]) => unknown };
    if (v !== null && typeof v === 'object' && m.isMatrix && m.size && m.get) {
      const s = m.size();
      if (s.length <= 2 && s.every((x) => x === 1)) return m.get(s.map(() => 0));
    }
  } catch {
    /* оставляем как есть */
  }
  return v;
}

function setIndexed(target: unknown[], indices: number[], value: unknown): void {
  if (!indices.length) return;
  const val = scalarize(value);
  const zero = indices.map((i) => i - 1);
  if (zero.length === 1) {
    const z = zero[0] as number;
    // вектор-строка 1×n
    if (target.length === 1 && Array.isArray(target[0])) {
      const row = target[0] as unknown[];
      for (let k = row.length; k < z; k++) row[k] = 0;
      row[z] = val;
      return;
    }
    // вектор-столбец n×1 (или строка единичной длины)
    if (Array.isArray(target[z]) && (target[z] as unknown[]).length === 1) {
      (target[z] as unknown[])[0] = val;
      return;
    }
  }
  let cur = target;
  for (let k = 0; k < zero.length - 1; k++) {
    const idx = zero[k] as number;
    if (!Array.isArray(cur[idx])) cur[idx] = [];
    cur = cur[idx] as unknown[];
  }
  const last = zero[zero.length - 1] as number;
  // Mathcad авто-инициализирует незаданные элементы нулём. Заполняем только
  // НОВЫЕ позиции (cur.length..last): иначе каждое присваивание в растущий
  // вектор было O(n), а весь цикл — O(n²) (digital_signal: 50k → 105 c).
  for (let k = cur.length; k < last; k++) cur[k] = 0;
  cur[last] = val;
}

export interface ProgramResult {
  value: unknown;
  error: string | null;
  errorLine: number | null;
  /** Лог trace-операторов (до 50 записей) */
  trace?: string[] | null;
}

/** Один шаг отладчика: выполненный оператор + слепок локалов после него. */
export interface DebugStep {
  /** порядковый номер шага */
  n: number;
  line: number;
  text: string;
  kind: 'assign' | 'expr' | 'return' | 'breakpoint';
  value: string;
  locals: Record<string, string>;
}

export interface DebugResult {
  steps: DebugStep[];
  /** true, если шагов больше лимита и запись оборвана */
  truncated: boolean;
  error: string | null;
  errorLine: number | null;
}

type Signal = null | 'break' | 'continue' | { ret: unknown };

export function runProgram(
  src: string,
  globals: Scope,
  onStep?: (s: Omit<DebugStep, 'n'>) => void,
): ProgramResult {
  const lines = toLines(src);
  if (lines.length > MAX_LINES) {
    return { value: null, error: t('e.progTooLong', { n: MAX_LINES }), errorLine: null };
  }
  // Единый мутабельный scope на весь прогон (#3): копия глобалей + локалы.
  // Раньше scopeOf() делал {...globals, ...local} на КАЖДОЕ вычисление —
  // в цикле на 100k итераций это 100k спредов + 100k parse внутри evaluate.
  const local: Scope = {};
  const scope: Scope = { ...globals };
  /**
   * Изменяемые копии массивов для индексных присваиваний: `A[i] := …` в цикле
   * не должен копировать весь A на каждой итерации (было O(n²)).
   * Сбрасывается при обычном присваивании того же имени.
   */
  const mutableArrays = new Map<string, unknown[]>();

  /** Предобработка без on-error/unit-разбора (для trace: часть считается целиком, как раньше). */
  interface PlainPrep {
    pre: string;
    code: EvalFunction | null;
  }
  const plainCache = new Map<string, PlainPrep>();
  const getPlain = (raw: string): PlainPrep => {
    const hit = plainCache.get(raw);
    if (hit) return hit;
    const pre = preprocessRanges(preprocessJ(raw, false));
    const p: PlainPrep = { pre, code: getCompiledPre(pre) };
    plainCache.set(raw, p);
    return p;
  };
  /** Предразбор выражения (#B): on-error/unit-границы + pre + код — один раз на текст. */
  interface ExprPrep {
    main: string;
    fallback: string | null;
    convLhs: string;
    convUnit: string | null;
    /** pre/код полной main-строки и отдельно convLhs (выбор — по факту резолва юнита, как раньше) */
    preMain: string;
    codeMain: EvalFunction | null;
    preConv: string;
    codeConv: EvalFunction | null;
    fbPre: string;
    fbCode: EvalFunction | null;
  }
  const prepCache = new Map<string, ExprPrep>();
  const getPrep = (expr: string): ExprPrep => {
    const hit = prepCache.get(expr);
    if (hit) return hit;
    // `expr on error fallback`: при ошибке main считаем fallback
    const [main, fallback] = splitOnError(expr);
    // перевод единиц `x := 10cm = m`
    const [convLhs, convUnit] = splitOffUnit(main.replace(/=+\s*$/, '').trim());
    const preMain = preprocessRanges(preprocessJ(main, false));
    const preConv = convUnit ? preprocessRanges(preprocessJ(convLhs, false)) : '';
    const fbPre = fallback ? preprocessRanges(preprocessJ(fallback, false)) : '';
    const p: ExprPrep = {
      main,
      fallback,
      convLhs,
      convUnit,
      preMain,
      codeMain: getCompiledPre(preMain),
      preConv,
      codeConv: convUnit ? getCompiledPre(preConv) : null,
      fbPre,
      fbCode: fallback ? getCompiledPre(fbPre) : null,
    };
    prepCache.set(expr, p);
    return p;
  };

  /**
   * Быстрое вычисление с кэшированной компиляцией (#1 + #4).
   * Экзотика (присваивания `=` внутри выражений) идёт медленным путём
   * math.evaluate в КОПИИ scope — как раньше (присваивание теряется).
   */
  const evalFast = (pre: string, code: EvalFunction | null): unknown => {
    if (code) return code.evaluate(scope);
    return math.evaluate(pre, { ...scope });
  };

  const evalExpr = (expr: string, lineNo: number): unknown => {
    const p = getPrep(expr);
    // цель перевода зависит от scope (переменная может держать Unit) — не кэшируем;
    // pre выбираем по факту резолва, как раньше (неизвестный юнит → вычисляем main целиком).
    const convTarget = p.convUnit ? resolveUnit(p.convUnit, scope) : null;
    const useConv = p.convUnit !== null && convTarget !== null;
    const pre = useConv ? p.preConv : p.preMain;
    const code = useConv ? p.codeConv : p.codeMain;
    try {
      const v = evalFast(pre, code);
      if (useConv) return convertToUnit(v, p.convUnit as string, p.main);
      return v;
    } catch (err) {
      if (p.fallback) {
        try {
          return evalFast(p.fbPre, p.fbCode);
        } catch (err2) {
          throw { line: lineNo, msg: humanizeMathError(err2) };
        }
      }
      throw { line: lineNo, msg: humanizeMathError(err) };
    }
  };

  const traceLog: string[] = [];
  const snapLocals = (): Record<string, string> => {
    const out: Record<string, string> = {};
    const keys = Object.keys(local).slice(0, 24);
    for (const k of keys) {
      try {
        out[k] = formatResult(local[k]);
      } catch {
        out[k] = '?';
      }
    }
    return out;
  };
  const step = (kind: DebugStep['kind'], lineNo: number, text: string, v: unknown): void => {
    if (!onStep) return;
    let value = '';
    try {
      value = formatResult(v);
    } catch {
      value = '?';
    }
    onStep({ line: lineNo, text, kind, value, locals: snapLocals() });
  };
  const doTrace = (text: string): void => {
    if (traceLog.length >= 50) return;
    const parts = text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const p of parts) {
      let v: unknown = null;
      try {
        const gp = getPlain(p);
        v = gp.code ? gp.code.evaluate(scope) : math.evaluate(gp.pre, { ...scope });
      } catch {
        v = '<?>'; // hmm — локализация не нужна, технический маркер
      }
      traceLog.push(`${p} = ${formatResult(v)}`);
    }
  };

  const truthy = (v: unknown, lineNo: number): boolean => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (isBigNumberLike(v)) return v.isFinite() && !v.isZero();
    if (v !== null && typeof v === 'object' && 're' in v && 'im' in v) {
      const c = v as { re: number; im: number };
      return c.re !== 0 || c.im !== 0;
    }
    throw { line: lineNo, msg: t('e.condLogic') };
  };

  /** Разделить по запятой верхнего уровня (для ленивого if). */
  const splitTop = (s: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let quote = false;
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i] as string;
      if (ch === '"') quote = !quote;
      else if (!quote && '([{'.includes(ch)) depth++;
      else if (!quote && ')]}'.includes(ch)) depth--;
      else if (!quote && depth === 0 && ch === ',') {
        out.push(s.slice(start, i));
        start = i + 1;
      }
    }
    out.push(s.slice(start));
    return out;
  };

  /**
   * Ленивый `if(c, a, b)` для тел локальных функций: mathjs вычисляет
   * аргументы жадно, из-за чего рекурсия `fact(n) := if(n <= 1, 1, n*fact(n-1))`
   * уходила в бесконечность. Верхнеуровневый if раскрываем вручную.
   */
  const evalLazyIf = (body: string, lineNo: number): unknown => {
    const m = /^if\s*\(([\s\S]*)\)$/.exec(body.trim());
    if (m) {
      const parts = splitTop(m[1] as string);
      if (parts.length === 3) {
        return truthy(evalExpr(parts[0] as string, lineNo), lineNo)
          ? evalExpr(parts[1] as string, lineNo)
          : evalExpr(parts[2] as string, lineNo);
      }
    }
    return evalExpr(body, lineNo);
  };

  const toArray = (v: unknown, lineNo: number): unknown[] => {
    if (typeof v === 'number' || isBigNumberLike(v)) {
      const value = typeof v === 'number' ? v : v.toNumber();
      const n = Math.floor(value);
      if (!isFinite(n) || n < 0 || n > MAX_FOR)
        throw { line: lineNo, msg: t('e.forNumber', { max: MAX_FOR }) };
      return Array.from({ length: n }, (_, k) => k + 1);
    }
    if (math.isMatrix(v)) return (v as { toArray: () => unknown[] }).toArray().flat(Infinity);
    if (Array.isArray(v)) return v.flat(Infinity);
    throw { line: lineNo, msg: t('e.forExpect') };
  };

  // exec(start, end) — выполнить lines[start..end), вернуть сигнал
  interface LineMatches {
    lf: RegExpMatchArray | null;
    ia: RegExpMatchArray | null;
    a: RegExpMatchArray | null;
    r: RegExpMatchArray | null;
    am: RegExpMatchArray | null;
    tr: RegExpMatchArray | null;
    iff: RegExpMatchArray | null;
    f: RegExpMatchArray | null;
    w: RegExpMatchArray | null;
    elseIf: RegExpMatchArray | null;
    isElse: boolean;
    isEnd: boolean;
    isBreak: boolean;
    isContinue: boolean;
    isBreakpoint: boolean;
  }
  /**
   * Разбор строки один раз на прогон: в цикле на 100k итераций те же строки
   * матчатся заново миллионы раз (12 regex на оператор).
   */
  const lineMatchCache = new Map<string, LineMatches>();
  const matchesOf = (text: string): LineMatches => {
    const hit = lineMatchCache.get(text);
    if (hit) return hit;
    const v: LineMatches = {
      lf: text.match(LOCAL_FN_RE),
      ia: text.match(INDEX_ASSIGN_RE),
      a: text.match(ASSIGN_RE),
      r: text.match(RETURN_RE),
      am: text.match(ASSERT_RE),
      tr: text.match(TRACE_RE),
      iff: text.match(IF_RE),
      f: text.match(FOR_RE),
      w: text.match(WHILE_RE),
      elseIf: text.match(ELSE_IF_RE),
      isElse: /^else$/i.test(text),
      isEnd: /^end$/i.test(text),
      isBreak: /^break$/i.test(text),
      isContinue: /^continue$/i.test(text),
      isBreakpoint: BREAKPOINT_RE.test(text),
    };
    lineMatchCache.set(text, v);
    return v;
  };

  const exec = (start: number, end: number): { sig: Signal; last: unknown } => {
    let last: unknown = null;
    let i = start;
    while (i < end) {
      const { no, text } = lines[i];
      const mm = matchesOf(text);

      // --- локальная функция: f(x) := … (видна ниже и может рекурсировать) ---
      const lf = mm.lf;
      if (lf) {
        const fnName = lf[1] as string;
        const params = (lf[2] ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => /^[A-Za-z_]\w*$/.test(s));
        const fnBody = lf[4] as string;
        const fn = (...args: unknown[]): unknown => {
          const savedLocal = params.map((p) => local[p]);
          const savedScope = params.map((p) => scope[p]);
          params.forEach((p, k) => {
            local[p] = args[k];
            scope[p] = args[k];
          });
          try {
            return evalLazyIf(fnBody, no);
          } finally {
            params.forEach((p, k) => {
              if (savedLocal[k] === undefined) delete local[p];
              else local[p] = savedLocal[k];
              if (savedScope[k] === undefined) delete scope[p];
              else scope[p] = savedScope[k];
            });
          }
        };
        local[fnName] = fn;
        scope[fnName] = fn;
        mutableArrays.delete(fnName);
        last = fn;
        step('assign', no, text, fn);
        i++;
        continue;
      }
      // --- присваивание элемента массива: A[i] := … / M[i,j] := … ---
      const ia = mm.ia;
      if (ia) {
        // Mathcad-индексы целочисленные; Td/T в циклах даёт 0.999999… из-за
        // плавающей точки — округляем, иначе в массиве остаются дыры (null).
        const indices = ia[2]
          .split(',')
          .map((s) => Math.round(Number(evalExpr(s.trim(), no))))
          .filter((v) => Number.isFinite(v));
        const value = evalExpr(ia[4], no);
        const name = ia[1] as string;
        let arr = mutableArrays.get(name);
        if (!arr) {
          arr = toMutableArray(scope[name] ?? local[name]);
          mutableArrays.set(name, arr);
        }
        setIndexed(arr, indices, value);
        local[name] = arr;
        scope[name] = arr;
        last = value;
        step('assign', no, text, value);
        i++;
        continue;
      }
      // --- присваивание ---
      const a = mm.a;
      if (a) {
        const name = a[1] as string;
        // V := stack(V, …) в цикле: дописываем строки на месте (иначе O(n²)).
        const st = /^stack\(\s*([A-Za-z_]\w*)\s*,\s*([\s\S]+)\)\s*$/.exec(a[3] as string);
        if (
          st &&
          st[1] === name &&
          splitTop(st[2] as string).length === 1 &&
          canAppendInPlace(src, name)
        ) {
          let rows = mutableArrays.get(name);
          if (!rows) {
            const cur = toMutableArray(scope[name] ?? local[name]);
            rows = cur.length && Array.isArray(cur[0]) ? cur : cur.length ? [cur] : [];
            mutableArrays.set(name, rows);
          }
          const addVal = evalExpr(st[2] as string, no);
          const addArr = toMutableArray(addVal);
          const addRows = addArr.length && Array.isArray(addArr[0]) ? addArr : [addArr];
          (rows as unknown[]).push(...addRows);
          local[name] = rows;
          scope[name] = rows;
          last = rows;
          step('assign', no, text, rows);
          i++;
          continue;
        }
        last = evalExpr(a[3], no);
        // Если значение — кэшированный массив, он теперь доступен и под другим
        // именем: дальнейшие in-place присваивания не должны менять алиас.
        for (const [k, arr] of mutableArrays) {
          if (arr === last) mutableArrays.delete(k);
        }
        mutableArrays.delete(name);
        local[name] = last;
        scope[name] = last;
        step('assign', no, text, last);
        i++;
        continue;
      }
      // --- return / break / continue / trace / breakpoint ---
      const r = mm.r;
      if (r) {
        const v = r[1] ? evalExpr(r[1], no) : last;
        step('return', no, text, v);
        return { sig: { ret: v }, last: v };
      }
      if (mm.isBreak) return { sig: 'break', last };
      if (mm.isContinue) return { sig: 'continue', last };
      // --- assert: контракт, ложь = ошибка с номером строки ---
      const am = mm.am;
      if (am) {
        const ok = truthy(evalExpr(am[1], no), no);
        if (!ok) throw { line: no, msg: t('e.assertFail', { cond: am[1].slice(0, 80) }) };
        i++;
        continue;
      }
      if (mm.isBreakpoint) {
        step('breakpoint', no, text, last);
        i++;
        continue;
      }
      const tr = mm.tr;
      if (tr) {
        doTrace(tr[1]);
        i++;
        continue;
      }

      // --- if / else if-цепочка ---
      const iff = mm.iff;
      if (iff) {
        const { elseIdx, endIdx } = findIfBounds(i, end, no);
        if (truthy(evalExpr(iff[1], no), no)) {
          const res = exec(i + 1, elseIdx >= 0 ? elseIdx : endIdx);
          if (res.sig) return res;
          last = res.last;
        } else if (elseIdx >= 0) {
          // цепочка else if … else: идём по else-узлам на той же глубине
          let k = elseIdx;
          for (;;) {
            const lk = lines[k].text;
            const m2 = matchesOf(lk).elseIf;
            if (!m2) {
              // голый else
              const res = exec(k + 1, endIdx);
              if (res.sig) return res;
              last = res.last;
              break;
            }
            const b2 = findIfBounds(k, endIdx + 1, lines[k].no);
            const stop2 = b2.elseIdx >= 0 ? b2.elseIdx : b2.endIdx;
            if (truthy(evalExpr(m2[1], lines[k].no), lines[k].no)) {
              const res = exec(k + 1, stop2);
              if (res.sig) return res;
              last = res.last;
              break;
            }
            if (b2.elseIdx < 0) break;
            k = b2.elseIdx;
          }
        }
        i = endIdx + 1;
        continue;
      }

      // --- for ---
      const f = mm.f;
      if (f) {
        const endIdx = findEnd(i, end, no);
        const arr = toArray(evalExpr(rangeToSeq(f[2]), no), no);
        if (arr.length > MAX_FOR) throw { line: no, msg: t('e.forIters', { max: MAX_FOR }) };
        for (const item of arr) {
          // переменная цикла меняется: кэш изменяемых массивов для неё невалиден
          mutableArrays.delete(f[1] as string);
          local[f[1]] = item;
          scope[f[1]] = item;
          const res = exec(i + 1, endIdx);
          if (res.sig === 'break') break;
          if (res.sig === 'continue') continue;
          if (res.sig && typeof res.sig === 'object') return res;
          last = res.last;
        }
        i = endIdx + 1;
        continue;
      }

      // --- while ---
      const w = mm.w;
      if (w) {
        const endIdx = findEnd(i, end, no);
        let iter = 0;
        while (truthy(evalExpr(w[1], no), no)) {
          if (++iter > MAX_WHILE) throw { line: no, msg: t('e.whileLimit', { max: MAX_WHILE }) };
          const res = exec(i + 1, endIdx);
          if (res.sig === 'break') break;
          if (res.sig === 'continue') continue;
          if (res.sig && typeof res.sig === 'object') return res;
          last = res.last;
        }
        i = endIdx + 1;
        continue;
      }

      if (mm.isEnd || mm.isElse || mm.elseIf) {
        throw { line: no, msg: t('e.strayEnd', { text }) };
      }

      // --- выражение ---
      last = evalExpr(text, no);
      step('expr', no, text, last);
      i++;
    }
    return { sig: null, last };
  };

  /** Найти парный end (и else для if) с учётом вложенности. */
  const blockEnd = (from: number, end: number, lineNo: number): number => {
    let depth = 0;
    for (let k = from + 1; k < end; k++) {
      const t = lines[k].text;
      if (IF_RE.test(t) || FOR_RE.test(t) || WHILE_RE.test(t)) depth++;
      else if (/^end$/i.test(t)) {
        if (depth === 0) return k;
        depth--;
      }
    }
    throw { line: lineNo, msg: t('e.noEnd') };
  };
  const findEnd = blockEnd;
  const findIfBounds = (
    from: number,
    end: number,
    lineNo: number,
  ): { elseIdx: number; endIdx: number } => {
    let depth = 0;
    let elseIdx = -1;
    for (let k = from + 1; k < end; k++) {
      const t = lines[k].text;
      if (IF_RE.test(t) || FOR_RE.test(t) || WHILE_RE.test(t)) depth++;
      else if (/^end$/i.test(t)) {
        if (depth === 0) return { elseIdx, endIdx: k };
        depth--;
      } else if (/^else(\s+if\b.*)?$/i.test(t) && depth === 0 && elseIdx < 0) {
        // только первый else-узел: дальше цепочку разбирает exec
        elseIdx = k;
      }
    }
    throw { line: lineNo, msg: t('e.noEndIf') };
  };

  try {
    if (!lines.length) return { value: null, error: null, errorLine: null };
    const { sig, last } = exec(0, lines.length);
    const value = sig && typeof sig === 'object' ? sig.ret : last;
    return { value, error: null, errorLine: null, trace: traceLog.length ? [...traceLog] : null };
  } catch (e) {
    const ce = e as { line?: number; msg?: string };
    if (ce && typeof ce.line === 'number') {
      return {
        value: null,
        error: t('e.lineErr', { line: ce.line, msg: ce.msg ?? t('e.lineErrDefault') }),
        errorLine: ce.line,
        trace: traceLog.length ? [...traceLog] : null,
      };
    }
    return {
      value: null,
      error: humanizeMathError(e),
      errorLine: null,
      trace: traceLog.length ? [...traceLog] : null,
    };
  }
}

const MAX_DEBUG_STEPS = 500;

/**
 * Пошаговое выполнение для отладчика: все выполненные операторы
 * (включая итерации циклов и ветки) со слепками локалов после каждого шага.
 * `breakpoint` в тексте помечается kind='breakpoint' — UI останавливается на нём.
 */
export function debugProgram(src: string, globals: Scope, maxSteps = MAX_DEBUG_STEPS): DebugResult {
  const steps: DebugStep[] = [];
  let truncated = false;
  let n = 0;
  const r = runProgram(src, globals, (s) => {
    if (n >= maxSteps) {
      truncated = true;
      return;
    }
    n++;
    steps.push({ n, ...s });
  });
  return { steps, truncated, error: r.error, errorLine: r.errorLine };
}
