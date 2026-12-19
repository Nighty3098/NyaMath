/**
 * NyaMath Math Engine — кастомный evaluator на базе mathjs.
 *
 * Поддерживает синтаксис листа:
 *  - `a := expr`        — определение переменной / функции `f(x) := ...`
 *  - `expr =` / `x =`   — вывод результата ( trailing `=` )
 *  - `j` как мнимая единица (алиас `i`), включая `3+4j`, `4*j`
 *  - константы pi, e; функции sqrt/sin/cos/atan/Re/Im/abs/log/ln
 *  - порядок вычислений строго сверху-вниз по Y (см. dependencies.ts)
 */
import {
  create,
  all,
  type EvalFunction,
  type BigNumber,
  type MathJsInstance,
  type MathNode,
  type Unit,
} from 'mathjs';
import { buildPackScope, PACK_NAMES } from './packs';
import { buildMathcadScope } from './mathcadCompat';

import { t, getLang } from '../i18n';
import type { Scope } from './core';
import { formatBigNumberWith, formatNumberWith, normalizeNumFmt } from './format';
import {
  DEFAULT_CALC_PRECISION,
  normalizeCalcPrecision,
  type CalculationPrecision,
} from './precision';
import {
  calculateAcos,
  calculateAsin,
  calculateAtan,
  calculateCatalan,
  calculateExp,
  calculateGamma,
  calculateLn,
  calculateLog10,
  calculatePi,
  calculateSinCos,
  calculateZeta,
} from './highPrecision';
import {
  clearSymbolicDefinitions,
  evaluateSymbolic,
  isSymbolicDefinitionUnsupported,
  isSupportedSymbolicFunction,
  markSymbolicDefinitionUnsupported,
  setSymbolicDefinition,
} from './symbolicEngine';
import { localizeFunctionNames } from './ruAliases';

export type { Scope } from './core';
export type { CalculationPrecision, CalculationPrecisionMode } from './precision';

export const math: MathJsInstance = create(all, {});

/* ---------------- Mathcad-индексация и ORIGIN ---------------- */

export type Origin = 0 | 1;

/** ORIGIN листа: 0 или 1 (по умолчанию 1, как исторически в NyaMath). */
let origin: Origin = 1;

export function getOrigin(): Origin {
  return origin;
}

/**
 * Сменить ORIGIN. Кэши разбора зависят от индексации, поэтому чистим их:
 * иначе `A[0]` вернул бы старое значение из кэша compiledPre.
 */
export function setOrigin(o: Origin): void {
  const next: Origin = o === 0 ? 0 : 1;
  if (next === origin) return;
  origin = next;
  compiledPreCache.clear();
  plotExprCache.clear();
  depsCache.clear();
  latexCache.clear();
}

/* ---------------- FRAME анимации (Mathcad Prime) ---------------- */

let frame = 0;

/** Текущий кадр анимации: доступен на листе как переменная `FRAME`. */
export function setFrame(n: number): void {
  frame = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

export function getFrame(): number {
  return frame;
}

/** mathjs-индекс (0-based для subset) из пользовательского с учётом ORIGIN. */
function shiftedIndex(raw: unknown): number | number[] | string {
  if (typeof raw === 'number') return raw - origin;
  if (Array.isArray(raw)) return raw.flat(Infinity).map((v) => Number(v) - origin);
  if (raw && typeof raw === 'object') {
    if ((raw as { isRange?: boolean }).isRange) {
      const out: number[] = [];
      for (const v of raw as unknown as Iterable<number>) out.push(v - origin);
      return out;
    }
    if ('toArray' in raw) {
      const a = (raw as { toArray: () => unknown }).toArray();
      if (Array.isArray(a)) return a.flat(Infinity).map((v) => Number(v) - origin);
    }
  }
  return String(raw);
}

/**
 * Mathcad-семантика индексов: один индекс у вектора-столбца/строки даёт
 * элемент (mathjs на 2D-матрице вернул бы подматрицу или ошибку), у матрицы —
 * строку; два индекса — обычный subset. Плюс сдвиг на ORIGIN.
 */
export function mcIndex(value: unknown, ...dims: unknown[]): unknown {
  const parts = dims.map(shiftedIndex);
  if (parts.some((p) => typeof p === 'string')) {
    return (value as Record<string, unknown>)[parts[0] as string];
  }
  // Обычный JS-массив индексируем напрямую: math.subset на нём ~0.6 мс
  // (typed-function + валидация), а на 50k обращений это десятки секунд.
  if (Array.isArray(value)) {
    if (parts.length === 1 && typeof parts[0] === 'number') {
      const z = parts[0];
      const first = value[0];
      if (Array.isArray(first)) {
        if (first.length === 1) return (value[z] as unknown[] | undefined)?.[0];
        if (value.length === 1) return (value[0] as unknown[])[z];
        return value[z];
      }
      return value[z];
    }
    if (parts.every((p) => typeof p === 'number')) {
      let cur: unknown = value;
      for (const p of parts as number[]) {
        if (!Array.isArray(cur)) return undefined;
        cur = cur[p];
      }
      return cur;
    }
  }
  let size: number[] = [];
  try {
    size = math.size(value as never) as number[];
  } catch {
    size = [];
  }
  if (parts.length === 1 && size.length === 2) {
    const [rows, cols] = size as [number, number];
    const p = parts[0];
    if (typeof p === 'number') {
      if (cols === 1) return math.subset(value as never, math.index(p, 0));
      if (rows === 1) return math.subset(value as never, math.index(0, p));
      return math.row(value as never, p);
    }
    // Диапазон/список индексов: Mathcad возвращает вектор, а не матрицу-столбец.
    if (Array.isArray(p)) {
      const col = (v: unknown): unknown => {
        try {
          const m = v as { isMatrix?: boolean; size?: () => number[]; toArray?: () => unknown[][] };
          const s = m.size?.() ?? [];
          if (m.isMatrix && s.length === 2 && s[1] === 1) {
            return (m.toArray?.() ?? []).map((row) => row[0]);
          }
        } catch {
          /* оставляем как есть */
        }
        return v;
      };
      if (cols === 1) return col(math.subset(value as never, math.index(p, 0)));
      if (rows === 1) return math.subset(value as never, math.index(0, p));
      return math.subset(value as never, math.index(p, [...Array(cols).keys()]));
    }
  }
  const index = math.index(...(parts as never[]));
  return math.subset(value as never, index);
}

/**
 * Переписать все AccessorNode (`A[i]`, `M[i, j]`) в вызов `mcIndex(...)`.
 * Делается один раз при разборе выражения; компилятор mathjs дальше работает
 * как обычно. Так индексация везде одна: лист, программы, графики, MCP.
 */
function rewriteIndexing(node: MathNode): MathNode {
  const FunctionNode = (
    math as unknown as {
      FunctionNode: new (fn: MathNode, args: MathNode[]) => MathNode;
    }
  ).FunctionNode;
  const SymbolNode = (math as unknown as { SymbolNode: new (name: string) => MathNode }).SymbolNode;
  // Сначала дети, потом узел: вложенный `M[2][1]` должен стать
  // `mcIndex(mcIndex(M, 2), 1)`, а не `mcIndex(M[2], 1)`.
  const mapped = (node as MathNode & { map: (cb: (child: MathNode) => MathNode) => MathNode }).map(
    (child) => rewriteIndexing(child),
  );
  const acc = mapped as unknown as {
    isAccessorNode?: boolean;
    object?: MathNode;
    index?: { dimensions?: MathNode[] };
  };
  if (!acc.isAccessorNode || !acc.object || !acc.index?.dimensions?.length) return mapped;
  return new FunctionNode(new SymbolNode('mcIndex'), [acc.object, ...acc.index.dimensions]);
}

const nativeParse = math.parse.bind(math) as typeof math.parse;
(math as unknown as { parse: typeof math.parse }).parse = ((expr: string, options?: unknown) =>
  rewriteIndexing(
    options === undefined ? nativeParse(expr) : nativeParse(expr, options as never),
  )) as typeof math.parse;

math.import({ mcIndex }, { override: true });
const nativeMathFns = math as unknown as Record<string, (...args: unknown[]) => unknown>;
const nativeLog = nativeMathFns['log'];
const nativeLog10 = nativeMathFns['log10'];
const nativeExp = nativeMathFns['exp'];
const nativePow = nativeMathFns['pow'];
const nativeZeta = nativeMathFns['zeta'];
const nativeGamma = nativeMathFns['gamma'];

let calcPrecision: CalculationPrecision = { ...DEFAULT_CALC_PRECISION };
let arbitraryPi: BigNumber | null = null;
let arbitraryCatalan: BigNumber | null = null;
const ARITHMETIC_GUARD_DIGITS = 128;
const workingDigits = (): number => calcPrecision.digits + ARITHMETIC_GUARD_DIGITS;

interface BigNumberConstructor {
  precision: number;
  set(config: { precision: number }): void;
}

function setBigNumberPrecision(precision: number): void {
  const constructor = math.bignumber(0).constructor as unknown as BigNumberConstructor;
  constructor.set({ precision });
}

function withGuardDigits<T>(calculate: () => T, extraDigits = 0): T {
  const constructor = math.bignumber(0).constructor as unknown as BigNumberConstructor;
  const previousPrecision = constructor.precision;
  setBigNumberPrecision(workingDigits() + 30 + extraDigits);
  try {
    const result = calculate();
    const round = (value: unknown): unknown => {
      if (math.isBigNumber(value)) {
        return (value as BigNumber).toSignificantDigits(workingDigits());
      }
      if (Array.isArray(value)) return value.map(round);
      return value;
    };
    return round(result) as T;
  } finally {
    setBigNumberPrecision(previousPrecision);
  }
}

export function setCalcPrecision(value: CalculationPrecision): void {
  calcPrecision = normalizeCalcPrecision(value);
  const configuredPrecision = Math.min(calcPrecision.digits, 1000);
  setBigNumberPrecision(configuredPrecision);
  math.config({
    number: calcPrecision.mode === 'arbitrary' ? 'BigNumber' : 'number',
    precision: configuredPrecision,
  });
  if (calcPrecision.mode === 'arbitrary') {
    setBigNumberPrecision(workingDigits());
    arbitraryPi = calculatePi(math.bignumber, workingDigits() + 20);
    arbitraryCatalan = null;
  } else {
    arbitraryPi = null;
    arbitraryCatalan = null;
  }
}

export function getCalcPrecision(): CalculationPrecision {
  return { ...calcPrecision };
}

function getArbitraryPi(): BigNumber {
  if (!arbitraryPi) throw new Error('Arbitrary-precision constants are not initialized');
  return arbitraryPi;
}

function getArbitraryCatalan(): BigNumber {
  if (!arbitraryCatalan) {
    arbitraryCatalan = withGuardDigits(() =>
      calculateCatalan(math.bignumber, workingDigits() + 20),
    );
  }
  return arbitraryCatalan;
}

function getArbitrarySinCos(value: BigNumber): [BigNumber, BigNumber] {
  const exponent = (value as BigNumber & { e?: number | null }).e ?? 0;
  const extraDigits = Math.max(0, exponent);
  return withGuardDigits(() => {
    const pi =
      extraDigits === 0
        ? getArbitraryPi()
        : calculatePi(math.bignumber, workingDigits() + 20 + extraDigits);
    const radians = angleMode === 'deg' ? value.mul(pi.div(180)) : value;
    return calculateSinCos(math.bignumber, radians, pi, workingDigits() + 20 + extraDigits);
  }, extraDigits);
}

function getArbitraryAtan(value: BigNumber): BigNumber {
  return withGuardDigits(() =>
    calculateAtan(math.bignumber, value, getArbitraryPi(), workingDigits() + 20),
  );
}

function ensureNamedHighPrecisionConstants(scope: object, expression: string): void {
  if (calcPrecision.mode !== 'arbitrary' || !/\bCatalan\b/.test(expression)) return;
  const record = scope as Record<string, unknown>;
  if (record['Catalan'] === undefined) record['Catalan'] = getArbitraryCatalan();
}

// rawArgs-решатели паков: mathjs решает raw/eager на этапе компиляции
// по math-namespace, поэтому импортируем их туда явно (флаг rawArgs сохраняется).
// Поштучно и в try/catch: часть имён (напр. grad) зарезервирована внутри mathjs —
// тогда остаётся scope-версия из createBaseScope (у неё приоритет при вычислении).
// Лениво (не на импорте модуля): buildPackScope читает NyaMath.db,
// которая в браузере готова только после await initDb() в main.tsx.
let packImportsDone = false;
function ensurePackImports(): void {
  if (packImportsDone) return;
  packImportsDone = true;
  const packScope = {
    ...buildPackScope(math),
    ...buildMathcadScope(math),
  } as Record<string, unknown>;
  // Имена, которые уже есть в mathjs, но должны использовать Mathcad-семантику.
  for (const k of ['vectorSum', 'if', 'xor']) {
    try {
      math.import({ [k]: packScope[k] } as never, { override: true });
    } catch {
      /* fallback — scope-версия */
    }
  }
  for (const k of [
    'nlsolve',
    'find',
    'minerr',
    'minimize',
    'maximize',
    'root',
    'bvp',
    'ndiff',
    'nint',
    'nsum',
    'nprod',
    'numdiff',
    'numint',
    'numsum',
    'numprod',
    'vectorize',
    'taylor',
    'limit',
    'numgrad',
    'uMC',
  ]) {
    try {
      math.import({ [k]: packScope[k] } as never, { override: false });
    } catch {
      /* уже есть в mathjs — используем scope-версию */
    }
  }
}

// --- Кастомные функции / короткие алиасы ---
// mathjs из коробки: sin cos tan asin acos atan sqrt abs exp re im conj arg ...
// Добавляем регистронезависимые Re/Im, инженерный ln/log.
math.import(
  {
    // Re(z), Im(z) — вещественная / мнимая часть
    Re: (x: unknown) => (math as unknown as { re: (v: unknown) => unknown }).re(x),
    Im: (x: unknown) => (math as unknown as { im: (v: unknown) => unknown }).im(x),
    // ln(x) — натуральный логарифм
    ln: (x: unknown) => (math.isBigNumber(x) ? nativeLog(x) : Math.log(Number(x))),
    // log(x) / log(x, base) — если один аргумент, то десятичный (инженерный);
    // с двумя — по основанию base. Перегружаем поверх mathjs.
    log10_: (x: unknown) => (math.isBigNumber(x) ? nativeLog10(x) : Math.log10(Number(x))),
  },
  { override: false },
);

// Переопределяем log через import с override, чтобы работало внутри evaluate():
// log(x) = lg (инженерный), log(x, base) — по основанию base.
math.import(
  {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    log: (x: unknown, base?: unknown) => {
      if (math.isBigNumber(x)) {
        return base === undefined ? nativeLog10(x) : nativeLog(x, base);
      }
      const v = Number(x);
      if (base === undefined) return Math.log10(v);
      return Math.log(v) / Math.log(Number(base));
    },
    ln: (x: unknown) => (math.isBigNumber(x) ? nativeLog(x) : Math.log(Number(x))),
    log10: (x: unknown) => (math.isBigNumber(x) ? nativeLog10(x) : Math.log10(Number(x))),
  },
  { override: true },
);

math.import(
  {
    exp: (x: unknown) =>
      math.isBigNumber(x)
        ? withGuardDigits(() => calculateExp(math.bignumber, x as BigNumber, workingDigits() + 20))
        : nativeExp?.(x),
    ln: (x: unknown) =>
      math.isBigNumber(x) && (x as BigNumber).gt(0)
        ? withGuardDigits(() => calculateLn(math.bignumber, x as BigNumber, workingDigits() + 20))
        : nativeLog?.(x),
    log10: (x: unknown) =>
      math.isBigNumber(x) && (x as BigNumber).gt(0)
        ? withGuardDigits(() =>
            calculateLog10(math.bignumber, x as BigNumber, workingDigits() + 20),
          )
        : nativeLog10?.(x),
    log: (x: unknown, base?: unknown) => {
      if (!math.isBigNumber(x) || (x as BigNumber).lte(0)) {
        return base === undefined ? nativeLog10?.(x) : nativeLog?.(x, base);
      }
      return withGuardDigits(() => {
        const value = x as BigNumber;
        if (base === undefined) {
          return calculateLog10(math.bignumber, value, workingDigits() + 20);
        }
        const baseValue = math.isBigNumber(base)
          ? (base as BigNumber)
          : math.bignumber(Number(base));
        return calculateLn(math.bignumber, value, workingDigits() + 20).div(
          calculateLn(math.bignumber, baseValue, workingDigits() + 20),
        );
      });
    },
  },
  { override: true },
);

const nativePowSignatures = (
  nativePow as unknown as {
    signatures: Record<string, (...args: unknown[]) => unknown>;
  }
).signatures;
const highPrecisionPow = math.typed('pow', {
  ...nativePowSignatures,
  'BigNumber,BigNumber': (base: BigNumber, exponent: BigNumber) => {
    if (!base.gt(0) || exponent.isInteger()) return nativePow?.(base, exponent);
    return withGuardDigits(() => {
      const power = exponent.times(calculateLn(math.bignumber, base, workingDigits() + 20));
      return calculateExp(math.bignumber, power, workingDigits() + 20);
    });
  },
});
math.import({ pow: highPrecisionPow }, { override: true });

math.import(
  {
    zeta: (x: unknown) =>
      math.isBigNumber(x)
        ? withGuardDigits(() => calculateZeta(math.bignumber, x as BigNumber, workingDigits() + 20))
        : nativeZeta?.(x),
    gamma: (x: unknown) =>
      math.isBigNumber(x)
        ? withGuardDigits(() => calculateGamma(math.bignumber, x as BigNumber, getArbitraryPi()))
        : nativeGamma?.(x),
    Gamma: (x: unknown) =>
      math.isBigNumber(x)
        ? withGuardDigits(() => calculateGamma(math.bignumber, x as BigNumber, getArbitraryPi()))
        : nativeGamma?.(x),
  },
  { override: true },
);

// --- Режим углов для тригонометрии (калькуляторный паттерн DEG/RAD) ---
// rad — как раньше (mathjs из коробки); deg — sin/cos/tan принимают градусы,
// asin/acos/atan/atan2 возвращают градусы. Не-числа (комплексные, матрицы,
// массивы, юниты) считает исходный mathjs в радианах — как раньше.
export type AngleMode = 'rad' | 'deg';
let angleMode: AngleMode = 'rad';

/** Установить режим углов (стор + воркер-протокол; влияет на значения). */
export function setAngleMode(m: AngleMode): void {
  angleMode = m === 'deg' ? 'deg' : 'rad';
}

export function getAngleMode(): AngleMode {
  return angleMode;
}

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

// Исходники mathjs до override (им же делегируем не-числа ниже).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const _trig = math as unknown as Record<string, (...a: any[]) => unknown>;
const oSin = _trig['sin'];
const oCos = _trig['cos'];
const oTan = _trig['tan'];
const oAsin = _trig['asin'];
const oAcos = _trig['acos'];
const oAtan = _trig['atan'];
const oAtan2 = _trig['atan2'];

/** Вещественный asin/acos: вне [−1, 1] — ошибка области, а не тихий комплекс. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function realInvTrig(fn: 'asin' | 'acos', x: any, orig: (...a: any[]) => unknown): unknown {
  if (math.isBigNumber(x)) {
    const value = x as BigNumber;
    if (value.abs().gt(1)) throw new Error(t('e.trigDomain', { fn }));
    const result = withGuardDigits(() =>
      fn === 'asin'
        ? calculateAsin(math.bignumber, value, getArbitraryPi(), workingDigits() + 20)
        : calculateAcos(math.bignumber, value, getArbitraryPi(), workingDigits() + 20),
    );
    return angleMode === 'deg'
      ? (result as BigNumber).mul(math.bignumber(180).div(getArbitraryPi()))
      : result;
  }
  if (typeof x === 'number') {
    if (Math.abs(x) > 1) throw new Error(t('e.trigDomain', { fn }));
    return angleMode === 'deg' ? Number(orig(x)) * R2D : orig(x);
  }
  return orig(x);
}

math.import(
  {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sin: (x: any) =>
      math.isBigNumber(x)
        ? getArbitrarySinCos(x)[0]
        : typeof x === 'number'
          ? oSin(angleMode === 'deg' ? x * D2R : x)
          : oSin(x),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    cos: (x: any) =>
      math.isBigNumber(x)
        ? getArbitrarySinCos(x)[1]
        : typeof x === 'number'
          ? oCos(angleMode === 'deg' ? x * D2R : x)
          : oCos(x),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tan: (x: any) =>
      math.isBigNumber(x)
        ? (() => {
            const [sin, cos] = getArbitrarySinCos(x);
            return sin.div(cos);
          })()
        : typeof x === 'number'
          ? oTan(angleMode === 'deg' ? x * D2R : x)
          : oTan(x),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    asin: (x: any) => realInvTrig('asin', x, oAsin),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    acos: (x: any) => realInvTrig('acos', x, oAcos),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    atan: (x: any) =>
      math.isBigNumber(x)
        ? angleMode === 'deg'
          ? getArbitraryAtan(x).mul(math.bignumber(180).div(getArbitraryPi()))
          : getArbitraryAtan(x)
        : typeof x === 'number'
          ? angleMode === 'deg'
            ? Number(oAtan(x)) * R2D
            : oAtan(x)
          : oAtan(x),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    atan2: (y: any, x: any) =>
      math.isBigNumber(y) && math.isBigNumber(x)
        ? (() => {
            const pi = getArbitraryPi();
            const halfPi = pi.div(2);
            let result: BigNumber;
            if (x.isZero()) {
              result = y.isZero() ? math.bignumber(0) : y.isNegative() ? halfPi.neg() : halfPi;
            } else {
              result = getArbitraryAtan(y.div(x));
              if (x.isNegative()) result = result.plus(y.isNegative() ? pi.neg() : pi);
            }
            return angleMode === 'deg' ? result.mul(math.bignumber(180).div(pi)) : result;
          })()
        : typeof y === 'number' && typeof x === 'number'
          ? angleMode === 'deg'
            ? Number(oAtan2(y, x)) * R2D
            : oAtan2(y, x)
          : oAtan2(y, x),
  },
  { override: true },
);

/* ---------- LRU-кэши горячего пути (#4) ----------
 * parse / compile / deps / LaTeX одной и той же строки повторяются на каждый
 * пересчёт (печать, слайдер, ресемплинг). Кэшируем по строке с обрезкой размера.
 * Значения немутабельны для вызывающего кода: массивы отдаём копией,
 * EvalFunction делит только код (scope передаётся в evaluate).
 */
const CACHE_LIMIT = 2000;

function lruSet<K, V>(m: Map<K, V>, k: K, v: V): void {
  if (m.has(k)) m.delete(k);
  else if (m.size >= CACHE_LIMIT) {
    const oldest = m.keys().next();
    if (!oldest.done) m.delete(oldest.value);
  }
  m.set(k, v);
}

function promoteScopedNumbers(value: unknown): unknown {
  if (typeof value === 'number' && Number.isFinite(value)) return math.bignumber(value);
  if (Array.isArray(value)) return value.map(promoteScopedNumbers);
  if (value !== null && typeof value === 'object' && math.isMatrix(value)) {
    const matrix = value as { map: (fn: (item: unknown) => unknown) => unknown };
    if (math.isSparseMatrix(value)) {
      return (
        matrix as { map: (fn: (item: unknown) => unknown, skipZeros?: boolean) => unknown }
      ).map(promoteScopedNumbers, true);
    }
    return matrix.map(promoteScopedNumbers);
  }
  return value;
}

export function normalizeScopePrecision(scope: object, names?: Iterable<string>): void {
  if (calcPrecision.mode !== 'arbitrary') return;
  const mapScope = scope as {
    get?: (key: string) => unknown;
    forEach?: (cb: (value: unknown, key: string) => void) => void;
    set?: (key: string, value: unknown) => void;
  };
  const normalize = (key: string, value: unknown) => {
    if (typeof value !== 'number' && !Array.isArray(value) && !math.isMatrix(value)) return;
    const promoted = promoteScopedNumbers(value);
    if (typeof mapScope.set === 'function') mapScope.set(key, promoted);
    else (scope as Record<string, unknown>)[key] = promoted;
  };
  if (names && typeof mapScope.get === 'function') {
    for (const key of names) normalize(key, mapScope.get(key));
    return;
  }
  if (names) {
    const record = scope as Record<string, unknown>;
    for (const key of names) normalize(key, record[key]);
    return;
  }
  if (typeof mapScope.forEach === 'function' && typeof mapScope.set === 'function') {
    const entries: [string, unknown][] = [];
    mapScope.forEach((value, key) => entries.push([key, value]));
    for (const [key, value] of entries) normalize(key, value);
    return;
  }
  const record = scope as Record<string, unknown>;
  for (const key of Object.keys(record)) normalize(key, record[key]);
}

function precisionAwareCompile(code: EvalFunction, symbols: string[]): EvalFunction {
  return {
    evaluate(scope) {
      if (scope && typeof scope === 'object') {
        ensureNamedHighPrecisionConstants(scope, symbols.join(' '));
        normalizeScopePrecision(scope, symbols);
      }
      return code.evaluate(scope);
    },
  };
}

function symbolNames(node: MathNode): string[] {
  const names = new Set<string>();
  node.traverse((child: unknown) => {
    const symbol = child as { isSymbolNode?: boolean; name?: string };
    if (symbol.isSymbolNode && symbol.name) names.add(symbol.name);
  });
  return [...names];
}

const compiledPreCache = new Map<string, EvalFunction | null>();
const plotExprCache = new Map<string, CompiledPlotExpr | null>();
const depsCache = new Map<string, string[]>();
const latexCache = new Map<string, string>();

/**
 * Скомпилировать ПРЕДОБРАБОТАННОЕ выражение с кэшем.
 * null — не парсится или содержит присваивания (для таких вызывающий код
 * использует медленный путь math.evaluate, семантика не меняется).
 */
export function getCompiledPre(pre: string): EvalFunction | null {
  const hit = compiledPreCache.get(pre);
  if (hit !== undefined) return hit;
  let out: EvalFunction | null = null;
  try {
    const node = math.parse(pre);
    let assign = false;
    try {
      node.traverse((n: unknown) => {
        if ((n as { isAssignmentNode?: boolean }).isAssignmentNode) assign = true;
      });
    } catch {
      out = null;
      lruSet(compiledPreCache, pre, out);
      return out;
    }
    out = assign
      ? null
      : precisionAwareCompile(
          (node as MathNode & { compile: (m: MathJsInstance) => EvalFunction }).compile(math),
          symbolNames(node),
        );
  } catch {
    out = null;
  }
  lruSet(compiledPreCache, pre, out);
  return out;
}

/** Сырое выражение → препроцессинг (j, диапазоны) + кэшированная компиляция. */
export function compileRawExpr(raw: string): EvalFunction | null {
  return getCompiledPre(preprocessRanges(preprocessJ(raw, false)));
}

/** Диапазоны стиля листа: `a..b` и `a,step..b` → seq(a,b,step). Только числовые литералы. */
export function preprocessRanges(expr: string): string {
  return expr
    .replace(
      /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)/g,
      'seq($1,$3,$2)',
    )
    .replace(/(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)/g, 'seq($1,$2)');
}

export interface CompiledPlotExpr {
  code: EvalFunction;
  /** свободные переменные выражения */
  freeVars: string[];
}

/**
 * Однократная компиляция выражения для сэмплинга графиков.
 * Старый путь (parse+compile на каждую точку) в ~68 раз медленнее замера;
 * точки гоняем через один scope-объект. null — не парсится или содержит
 * присваивания (для них точечная подстановка неприменима).
 * Предобработку (preprocessJ/preprocessRanges) делает вызывающий код.
 */
export function compilePlotExpr(pre: string): CompiledPlotExpr | null {
  const hit = plotExprCache.get(pre);
  if (hit !== undefined) return hit;
  let out: CompiledPlotExpr | null;
  let node;
  try {
    node = math.parse(pre);
  } catch {
    out = null;
    lruSet(plotExprCache, pre, out);
    return out;
  }
  const free = new Set<string>();
  let assign = false;
  try {
    node.traverse((n: unknown) => {
      const nn = n as { isSymbolNode?: boolean; isAssignmentNode?: boolean; name?: string };
      if (nn.isAssignmentNode) assign = true;
      else if (nn.isSymbolNode && nn.name) free.add(String(nn.name));
    });
    if (assign) out = null;
    else
      out = {
        code: precisionAwareCompile(
          (node as MathNode & { compile: (m: MathJsInstance) => EvalFunction }).compile(math),
          [...free],
        ),
        freeVars: [...free],
      };
  } catch {
    out = null;
  }
  lruSet(plotExprCache, pre, out);
  return out;
}

/** Базовый scope: j/i, константы физики и функции паков (статистика, телеком, ...). */
export function createBaseScope(): Scope {
  ensurePackImports();
  return {
    // Мнимая единица под двумя именами
    i: math.complex(0, 1),
    j: math.complex(0, 1),
    // Mathcad-индексация (ORIGIN, векторы) для всех вычислений
    mcIndex,
    // Кадр анимации: Mathcad-листы используют FRAME в формулах и графиках
    FRAME: frame,
    ...(calcPrecision.mode === 'arbitrary'
      ? {
          pi: getArbitraryPi(),
          e: withGuardDigits(() =>
            calculateExp(math.bignumber, math.bignumber(1), workingDigits() + 20),
          ),
          phi: math.bignumber(1).plus(math.bignumber(5).sqrt()).div(2),
        }
      : {}),
    ...buildPackScope(math),
    ...buildMathcadScope(math),
  };
}

export interface ParsedLine {
  kind: 'assign' | 'output' | 'eval';
  /** имя переменной или сигнатура функции `f(x,y)` для assign */
  lhs: string;
  /** выражение справа (или всё выражение для eval/output) */
  expr: string;
  /** имя определяемой переменной (без параметров), null если функция/вывод */
  definedVar: string | null;
  /** параметры функции, если lhs вида f(x) */
  fnParams: string[];
  isFunctionDef: boolean;
  /** строка кончается на `=`: `delta := atan(x) =` — определить И показать результат */
  show: boolean;
  /** Символьный вывод через `→`, с optional численным приближением float,n. */
  symbolic?: boolean;
  floatDigits?: number;
}

/**
 * Предобработка: поддержка `4j`, `3 + 4j`, `j` как мнимой единицы.
 * Аккуратно: не трогаем идентификаторы, содержащие j (например `ej`, `zeta_eq`).
 *  - `(\d)j\b` -> `$1*i`
 *  - отдельный токен `j` -> `i`, КРОМЕ lhs присваивания `j := ...`
 */
export function preprocessJ(input: string, lhsIsJ: boolean): string {
  let s = localizeFunctionNames(input);
  // 3j, 4 j, (2)j — число непосредственно перед j
  s = s.replace(/(\d)\s*j\b/g, '$1*i');
  if (!lhsIsJ) {
    s = s.replace(/\bj\b/g, 'i');
  } else {
    // защищаем lhs: временно заменяем первое вхождение `j :=` на маркер
    // проще: заменяем j->i только после `:=` и в eval-части
    const idx = s.indexOf(':=');
    if (idx >= 0) {
      const head = s.slice(0, idx);
      const tail = s.slice(idx).replace(/\bj\b/g, 'i');
      s = head + tail;
    } else {
      s = s.replace(/\bj\b/g, 'i');
    }
  }
  return s;
}

const FN_DEF_RE = /^([A-Za-z_]\w*)\s*\(([^)]*)\)$/;

/**
 * Разбить `expr on error fallback` на [main, fallback] (null если нет).
 * Ищет `on error` на нулевой глубине скобок и вне строк.
 */
export function splitOnError(text: string): [string, string | null] {
  let depth = 0;
  let instr: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (instr) {
      if (c === instr) instr = null;
      else if (c === '\\') i++;
      continue;
    }
    if (c === '"' || c === "'") {
      instr = c;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (c === 'o' || c === 'O')) {
      const m = text.slice(i).match(/^on\s+error\b/i);
      if (m && (i === 0 || /[\s(=,;+\-*/^<>!]/.test(text[i - 1]))) {
        const main = text.slice(0, i).trim();
        const fb = text.slice(i + m[0].length).trim();
        if (main && fb) return [main, fb];
        return [text, null];
      }
    }
  }
  return [text, null];
}

/** Убрать `on error ...` для анализа зависимостей. */
export function stripOnError(text: string): string {
  return splitOnError(text)[0];
}

/**
 * Правая часть, похожая на единицу измерения: `cm`, `m/s`, `kg*m/s^2`, `degC`.
 * Без `+`/`-` (чтобы `x = 2+2` не путать с переводом) и без сравнений.
 */
const UNIT_RHS_RE = /^[A-Za-z_µΩ°][A-Za-z_0-9µΩ°\s.*/()^*]*$/;

/**
 * Отщепить суффикс перевода единиц `expr = unit` (стиль: `L = cm`,
 * `g := 10cm = m`). Возвращает [lhs, unit] или [text, null].
 * Чисто синтаксический разбор: `==`, `<=`, `>=`, `!=`, `:=` переводом не считаются.
 */
export function splitOffUnit(text: string): [string, string | null] {
  let depth = 0;
  let instr: string | null = null;
  let eqPos = -1;
  let eqCount = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (instr) {
      if (c === instr) instr = null;
      else if (c === '\\') i++;
      continue;
    }
    if (c === '"' || c === "'") {
      instr = c;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
    else if (c === '=' && depth === 0) {
      const prev = text[i - 1];
      const next = text[i + 1];
      // `:=`, `==`, `<=`, `>=`, `!=` — не перевод
      if (
        prev === ':' ||
        prev === '=' ||
        prev === '!' ||
        prev === '<' ||
        prev === '>' ||
        next === '='
      ) {
        return [text, null];
      }
      eqPos = i;
      eqCount++;
    }
  }
  if (eqCount !== 1 || eqPos < 0) return [text, null];
  const lhs = text.slice(0, eqPos).trim();
  const rhs = text.slice(eqPos + 1).trim();
  if (!lhs || !rhs || !UNIT_RHS_RE.test(rhs)) return [text, null];
  return [lhs, rhs];
}

/**
 * Распознать единицу: сначала значение-переменная из scope (если это Unit),
 * иначе разбор строкой через mathjs (`cm`, `m/s`, `kWh`, `degC`, `lbf`, ...).
 */
export function resolveUnit(rhs: string, scope: Scope): Unit | null {
  const t = rhs.trim();
  if (/^[A-Za-z_]\w*$/.test(t)) {
    const v = (scope as Record<string, unknown>)[t];
    if (v !== null && typeof v === 'object' && math.isUnit(v)) return v as Unit;
  }
  try {
    return math.unit(t);
  } catch {
    return null;
  }
}

/** Привести значение к единице: Unit → .to(), число → math.unit(n, unit). */
export function convertToUnit(value: unknown, unitStr: string, exprSlice: string): Unit {
  if (value !== null && typeof value === 'object' && math.isUnit(value)) {
    return (value as Unit).to(unitStr);
  }
  if (math.isBigNumber(value)) {
    return math.unit(value, unitStr);
  }
  if (typeof value === 'number' && isFinite(value)) {
    return math.unit(value, unitStr);
  }
  throw new Error(t('e.unitConvert', { q: exprSlice.slice(0, 40), u: unitStr }));
}

/** Разобрать одну строку. Многострочный ввод бьётся вызывающим кодом. */
/** Позиция одиночного `=` (маркер вывода): пропускаем `:=`, `==`, `<=`, `>=`, `!=`. */
function indexOfBareEq(s: string): number {
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '=') continue;
    const prev = s[i - 1];
    const next = s[i + 1];
    if (
      prev === ':' ||
      prev === '=' ||
      prev === '!' ||
      prev === '<' ||
      prev === '>' ||
      next === '='
    )
      continue;
    return i;
  }
  return -1;
}

export function parseLine(rawInput: string): ParsedLine {
  const trimmed = rawInput.trim();
  const symbolicOutput = trimmed.match(/^(.*?)\s*→(?:\s*float\s*,\s*(\d+)\s*)?$/i);
  if (symbolicOutput) {
    return {
      kind: 'output',
      lhs: '',
      expr: symbolicOutput[1].trim(),
      definedVar: null,
      fnParams: [],
      isFunctionDef: false,
      show: true,
      symbolic: true,
      ...(symbolicOutput[2] ? { floatDigits: Number(symbolicOutput[2]) } : {}),
    };
  }
  if (trimmed.includes(':=')) {
    const idx = trimmed.indexOf(':=');
    const lhs = trimmed.slice(0, idx).trim();
    const expr = trimmed.slice(idx + 2).trim();
    // висячее `=` в конце: `delta := atan(x) =` — определить и показать
    const show = /=+\s*$/.test(expr);
    const m = lhs.match(FN_DEF_RE);
    if (m) {
      const params = m[2]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        kind: 'assign',
        lhs,
        expr,
        definedVar: m[1],
        fnParams: params,
        isFunctionDef: true,
        show,
      };
    }
    return { kind: 'assign', lhs, expr, definedVar: lhs, fnParams: [], isFunctionDef: false, show };
  }
  // `... =` — запрос на вывод. Обрезаем все висящие `=` справа.
  if (trimmed.includes('=')) {
    // убеждаемся, что это не `==`, `<=`, `>=`, `!=`
    const withoutTrailing = trimmed.replace(/=+\s*$/, '').trim();
    // если после обрезки остался `=` внутри (напр. `x = 2+2`), берём левую часть как запрос?
    // Семантика: `x =` показывает x. `2+2 =` показывает 6.
    // Значит вычисляем именно левую часть до первого одиночного `=`
    // (`<=`, `>=`, `!=`, `==` — операторы, а не маркер: `2 <= 3 =` считает всё).
    const firstEq = indexOfBareEq(withoutTrailing);
    const expr =
      firstEq >= 0 ? withoutTrailing.slice(0, firstEq).trim() || withoutTrailing : withoutTrailing;
    // особый случай `x = 2+2` (полное равенство с RHS): если справа что-то было — вычисляем RHS?
    // Для простоты: если исходник вида `name = <expr>` и name — валидный идентификатор,
    // а справа непусто — трактуем как eval всего RHS и НЕ присваиваем (чистый вывод).
    const origEqIdx = indexOfBareEq(trimmed);
    const rhs = trimmed
      .slice(origEqIdx + 1)
      .replace(/=+\s*$/, '')
      .trim();
    if (/^[A-Za-z_]\w*$/.test(withoutTrailing.split('=')[0]?.trim() ?? '') && rhs !== '') {
      return {
        kind: 'output',
        lhs: '',
        expr: rhs,
        definedVar: null,
        fnParams: [],
        isFunctionDef: false,
        show: true,
      };
    }
    return {
      kind: 'output',
      lhs: '',
      expr: expr || withoutTrailing,
      definedVar: null,
      fnParams: [],
      isFunctionDef: false,
      show: true,
    };
  }
  return {
    kind: 'eval',
    lhs: '',
    expr: trimmed,
    definedVar: null,
    fnParams: [],
    isFunctionDef: false,
    show: false,
  };
}

/** Имена встроенных символов, которые НЕ считаются зависимостями. */
const BUILTINS = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'sqrt',
  'cbrt',
  'abs',
  'exp',
  'log',
  'ln',
  'log10',
  'log10_',
  're',
  'im',
  'Re',
  'Im',
  'conj',
  'arg',
  'round',
  'floor',
  'ceil',
  'sign',
  'min',
  'max',
  'sum',
  'prod',
  'mean',
  'median',
  'mode',
  'std',
  'var',
  'quantileSeq',
  'cumsum',
  'det',
  'inv',
  'transpose',
  'identity',
  'concat',
  'flatten',
  'sort',
  'filter',
  'zeros',
  'ones',
  'eye',
  'size',
  'length',
  'dot',
  'cross',
  'norm',
  'reshape',
  'kron',
  'pi',
  'e',
  'i',
  'j',
  'true',
  'false',
  'null',
  'Complex',
  'Matrix',
  'pi_',
  'range',
  'round',
  'clone',
  'to',
  'in',
  'convertTo',
  'inUnits',
  'hasUnit',
  'uMean',
  'nuMean',
  'uRect',
  'uTri',
  'uNorm',
  'uUshape',
  'uComb',
  'nuEff',
  'normQuant',
  'tStud',
  'kCov',
  'uExpand',
  'uncRound',
  'resRound',
  'roundSig',
  'ceilSig',
  'mi1317',
  'miRes',
  'confEps',
  'thetaComb',
  'deltaComb',
  'grubbsCrit',
  'grubbs',
  'dixonCrit',
  'dixon',
  'pmgSumAbs',
  'pmgRSS',
  'pmgExpand',
  'repLim',
  'uTopDown',
  'prec5725',
  'expand',
  'sfactor',
  'sint',
  'simplify',
  'sderiv',
  'find',
  'numdiff',
  'numint',
  'numsum',
  'numprod',
  ...PACK_NAMES,
]);

/** Извлечь зависимости (имена переменных) из выражения через AST mathjs. */
export function extractDependencies(expr: string, fnParams: string[] = []): string[] {
  const key = fnParams.length ? `${expr}\x00${fnParams.join(',')}` : expr;
  const hit = depsCache.get(key);
  if (hit !== undefined) return hit.slice();
  const deps = extractDependenciesUncached(expr, fnParams);
  lruSet(depsCache, key, deps);
  return deps.slice();
}

function extractDependenciesUncached(expr: string, fnParams: string[] = []): string[] {
  const deps = new Set<string>();
  let node;
  try {
    // висячее `=` показа (`x := 5 =`) — не часть выражения
    const clean = expr.replace(/=+\s*$/, '').trim();
    node = math.parse(preprocessRanges(preprocessJ(clean || expr, false)));
  } catch {
    return [];
  }
  const excluded = new Set([...BUILTINS, ...fnParams]);
  node.traverse((n: unknown) => {
    const nn = n as {
      isSymbolNode?: boolean;
      isFunctionNode?: boolean;
      name?: string;
      fn?: unknown;
    };
    if (nn.isSymbolNode) {
      const name = String(nn.name ?? '');
      if (name && !excluded.has(name)) deps.add(name);
    } else if (nn.isFunctionNode) {
      const f = nn.fn as { name?: string } | string | undefined;
      const fname = typeof f === 'string' ? f : f?.name;
      if (fname && !excluded.has(fname)) deps.add(fname);
    }
  });
  // имена функций (sin и т.п.) уже исключены; но вызов f(x) где f — пользовательская — остаётся
  return [...deps];
}

/** Проверить, валидно ли имя переменной. */
export function isValidVarName(name: string): boolean {
  return /^[A-Za-z_]\w*$/.test(name);
}

export interface EvalResult {
  value: unknown;
  error: string | null;
}

/** Вычислить одну строку в заданном scope (scope мутируется при `:=`). */
export function evaluateLine(rawInput: string, scope: Scope): EvalResult {
  const input = rawInput.trim();
  if (input === '' || input.startsWith('//') || input.startsWith('#')) {
    return { value: null, error: null };
  }
  // `expr on error fallback`: при ошибке main считаем fallback
  const [main, fallback] = splitOnError(input);
  const r = evaluateMain(main, scope);
  if (r.error && fallback) return evaluateLine(fallback, scope);
  return r;
}

function validateSymbolicExpression(expression: string, scope: Scope): void {
  let node: MathNode;
  try {
    node = math.parse(expression);
  } catch {
    return;
  }
  let unsupported: string | null = null;
  node.traverse((current: MathNode) => {
    if (unsupported) return;
    const candidate = current as MathNode & {
      isFunctionNode?: boolean;
      isSymbolNode?: boolean;
      isUnitNode?: boolean;
      fn?: unknown;
      name?: string;
    };
    if (candidate.isUnitNode) {
      unsupported = 'units are not supported by symbolic calculations';
      return;
    }
    if (candidate.isFunctionNode) {
      const fn = candidate.fn;
      const name =
        typeof fn === 'string'
          ? fn
          : fn && typeof fn === 'object' && 'name' in fn
            ? String(fn.name)
            : '';
      if (name && !isSupportedSymbolicFunction(name)) unsupported = `unsupported function: ${name}`;
      return;
    }
    if (!candidate.isSymbolNode) return;
    const name = String(candidate.name ?? '');
    if (!name || name === 'i' || name === 'pi' || name === 'e') return;
    if (isSymbolicDefinitionUnsupported(scope, name)) {
      unsupported = `no exact symbolic form is available for: ${name}`;
      return;
    }
    if (Object.hasOwn(scope, name)) {
      const value = scope[name];
      if (
        typeof value === 'function' ||
        math.isUnit(value) ||
        math.isMatrix(value) ||
        Array.isArray(value)
      ) {
        unsupported = `unsupported symbolic value: ${name}`;
      }
      return;
    }
    try {
      math.unit(name);
      unsupported = `units are not supported by symbolic calculations: ${name}`;
    } catch {
      // Unknown identifiers are valid free symbolic variables.
    }
  });
  if (unsupported) throw new Error(unsupported);
}

/** Вычислить предобработанное выражение (#C): кэшированная компиляция,
 * fallback — math.evaluate (присваивания внутри, новые юниты после defunit). */
function evalPre(pre: string, scope: Scope): unknown {
  const code = getCompiledPre(pre);
  if (code) return code.evaluate(scope);
  return math.evaluate(pre, scope);
}

/** Собственно вычисление строки без on-error (fallback — через evaluateLine). */
function evaluateMain(input: string, scope: Scope): EvalResult {
  try {
    const parsed = parseLine(input);
    if (parsed.symbolic) {
      try {
        const expression = preprocessJ(parsed.expr, false);
        validateSymbolicExpression(expression, scope);
        return {
          value: evaluateSymbolic(scope, expression, parsed.floatDigits),
          error: null,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { value: null, error: t('e.symbolic', { msg: message }) };
      }
    }
    ensureNamedHighPrecisionConstants(scope, parsed.expr);
    normalizeScopePrecision(scope);
    const lhsIsJ = parsed.kind === 'assign' && parsed.lhs.trim() === 'j';
    const pre = preprocessJ(input, lhsIsJ);

    if (parsed.kind === 'assign') {
      // висячее `=` (`x := 5 =`) — только флаг показа, в вычислении не участвует
      const rhsClean = parsed.expr.replace(/=+\s*$/, '').trim();
      if (rhsClean === '') {
        return { value: null, error: t('e.emptyRight') };
      }
      if (parsed.isFunctionDef) {
        // f(x) := body  ->  f(x) = body для mathjs
        const mathExpr = `${parsed.lhs} = ${preprocessRanges(preprocessJ(rhsClean, false))}`;
        math.evaluate(mathExpr, scope);
        clearSymbolicDefinitions(scope, [parsed.definedVar as string]);
        // значение функции — сама функция
        return { value: scope[parsed.definedVar as string] ?? null, error: null };
      }
      if (!isValidVarName(parsed.lhs)) {
        return { value: null, error: t('e.badVar', { name: parsed.lhs }) };
      }
      if (parsed.lhs === 'i') {
        return { value: null, error: t('e.constI') };
      }
      const rhsPre = preprocessRanges(preprocessJ(rhsClean, false));
      // суффикс перевода `g := 10cm = m`: значение приводим к единице
      const [convLhs, convUnit] = splitOffUnit(rhsClean);
      const convTarget = convUnit ? resolveUnit(convUnit, scope) : null;
      let value: unknown;
      if (convUnit && convTarget) {
        const inner = evalPre(preprocessRanges(preprocessJ(convLhs, false)), scope);
        value = convertToUnit(inner, convUnit, rhsClean);
      } else {
        value = evalPre(rhsPre, scope);
      }
      // math.evaluate с присваиванием `x = ...` внутри уже кладёт в scope,
      // но у нас `:=` — делаем вручную для надёжности:
      scope[parsed.lhs] = value; // особый случай `j := sqrt(-1)` — синхронизируем i
      if (parsed.lhs === 'j') {
        scope['i'] = value;
      }
      try {
        validateSymbolicExpression(rhsPre, scope);
        setSymbolicDefinition(scope, parsed.lhs, rhsPre);
      } catch {
        markSymbolicDefinitionUnsupported(scope, parsed.lhs);
      }
      void pre;
      return { value, error: null };
    }
    // output / eval
    // суффикс перевода `L = cm`: показать значение в заданной единице
    // (разбираем исходную строку — parseLine уже отрезал бы RHS)
    const noShow = input.replace(/=+\s*$/, '').trim();
    const [outLhs, outUnit] = splitOffUnit(noShow);
    const outTarget = outUnit && !noShow.includes(':=') ? resolveUnit(outUnit, scope) : null;
    if (outUnit && outTarget) {
      try {
        const inner = evalPre(preprocessRanges(preprocessJ(outLhs, false)), scope);
        return { value: convertToUnit(inner, outUnit, noShow), error: null };
      } catch (e) {
        // LHS не определён, а RHS случайно парсится как единица
        // (`M_fix = F*L`: фарад·литр) — это метка вывода, а не перевод:
        // считаем RHS как обычное выражение ниже.
        const m = e instanceof Error ? e.message : String(e);
        if (!/Undefined symbol/i.test(m)) throw e;
      }
    }
    const exprPre = preprocessRanges(preprocessJ(parsed.expr, false));
    if (exprPre === '') return { value: null, error: null };
    const value = evalPre(exprPre, scope);
    return { value, error: null };
  } catch (err) {
    return { value: null, error: humanizeMathError(err, Object.keys(scope)) };
  }
}

/** Человекочитаемые сообщения об ошибках mathjs (локализованы через i18n).
 *  scopeNames — имена из scope для подсказки «возможно, имелось в виду?» при опечатке. */
export function humanizeMathError(err: unknown, scopeNames?: string[]): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/Undefined symbol/i.test(msg)) {
    const m = msg.match(/Undefined symbol\s+(\S+)/i);
    const name = m?.[1]?.replace(/[^\wа-яё]+/gi, '');
    const sug = name ? suggestName(name, scopeNames ?? []) : null;
    const base = name ? t('e.undefVar', { name }) : t('e.undef');
    return sug ? base + t('e.didYouMean', { suggest: sug }) : base;
  }
  if (/Division by zero/i.test(msg)) return t('e.divZero');
  if (/Units do not match/i.test(msg)) return t('e.unitsMismatch', { msg: msg.slice(0, 160) });
  if (/Cannot convert|Unexpected|Value expected|Parenthesis|Syntax/i.test(msg))
    return t('e.syntax', { msg });
  if (/cyclic|recursion|stack/i.test(msg)) return t('e.cyclic');
  return msg.slice(0, 220);
}

/** Расстояние Левенштейна (для подсказки имени при опечатке). */
function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= n; j++) {
      const up = prev[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(up + 1, prev[j - 1] + 1, diag + cost);
      diag = up;
    }
  }
  return prev[n];
}

/**
 * Похожее имя из scope для опечатки: точное совпадение без учёта регистра,
 * иначе ближайший по Левенштейну (порог — треть длины, минимум 1).
 * null = ничего похожего нет, подсказку не показываем.
 */
export function suggestName(name: string, candidates: string[]): string | null {
  const n = name.toLowerCase();
  if (n.length < 2) return null;
  const CAPPED = candidates.length > 500 ? candidates.slice(0, 500) : candidates;
  for (const c of CAPPED) {
    if (c.toLowerCase() === n && c !== name) return c;
  }
  const maxD = Math.max(2, Math.floor(name.length / 3));
  let best: string | null = null;
  let bestD = maxD + 1;
  for (const c of CAPPED) {
    if (c === name || c.length < 2) continue;
    if (!/^[A-Za-z_а-яёА-ЯЁ][\wа-яёА-ЯЁ]*$/.test(c)) continue;
    const d = editDistance(n, c.toLowerCase());
    if (d < bestD || (d === bestD && best !== null && c.length < best.length)) {
      best = c;
      bestD = d;
    }
  }
  if (best && bestD <= maxD) return best;
  // запасной вариант: префикс (alp → alpha)
  const pref = CAPPED.filter((c) => c.toLowerCase().startsWith(n) && c !== name).sort(
    (a, b) => a.length - b.length,
  )[0];
  return pref ?? null;
}

/** Формат чисел в выводе: auto — legacy, sig — значащие цифры, fixed — знаки после запятой. */
export type NumFmtMode = 'auto' | 'sig' | 'fixed';
export interface NumFmt {
  mode: NumFmtMode;
  digits: number;
}
const DEFAULT_FMT: NumFmt = { mode: 'auto', digits: 6 };
let numFmt: NumFmt = { ...DEFAULT_FMT };

/** Установить формат чисел (стор + воркер-протокол; влияет только на отображение). */
export function setNumFmt(f: NumFmt): void {
  numFmt = normalizeNumFmt(f);
}

export function getNumFmt(): NumFmt {
  return { ...numFmt };
}

function fmtTag(): string {
  return `${numFmt.mode}:${numFmt.digits}`;
}

/** Кэш-партиция пересчёта: язык + формат чисел + система единиц + вид комплексных + углы. */
export function envTag(): string {
  return `${getLang()}|${fmtTag()}|${unitSys}|${complexFmt}|${angleMode}|${calcPrecision.mode}:${calcPrecision.digits}`;
}

/** Система единиц для отображения результатов: none — как введено (Prime 11-паттерн). */
export type UnitSys = 'none' | 'SI' | 'US' | 'CGS';
let unitSys: UnitSys = 'none';

/** Установить систему единиц отображения (стор + воркер-протокол). */
export function setUnitSys(s: UnitSys): void {
  unitSys = s === 'SI' || s === 'US' || s === 'CGS' ? s : 'none';
}

export function getUnitSys(): UnitSys {
  return unitSys;
}

/** Вид комплексных чисел в выводе (Maple Flow-паттерн для электриков):
 *  rect — `3 + 4·j`, polar — `5 ∠ 36.87°`, both — `3 + 4·j (5 ∠ 36.87°)`. */
export type ComplexFmt = 'rect' | 'polar' | 'both';
let complexFmt: ComplexFmt = 'rect';

/** Установить вид комплексных (стор + воркер-протокол; влияет только на отображение). */
export function setComplexFmt(f: ComplexFmt): void {
  complexFmt = f === 'polar' || f === 'both' ? f : 'rect';
}

export function getComplexFmt(): ComplexFmt {
  return complexFmt;
}

/** Модуль и фаза (градусы, (−180, 180]) комплексного — для phasor-вида. */
export function complexPolar(re: number, im: number): { mag: number; deg: number } {
  const mag = Math.hypot(re, im);
  let deg = (Math.atan2(im, re) * 180) / Math.PI;
  if (deg <= -180) deg += 360;
  if (deg > 180) deg -= 360;
  if (Object.is(deg, -0)) deg = 0;
  return { mag, deg };
}

/** Единицы отображения по размерности (первое совместимое побеждает). */
const SYS_UNITS: Record<Exclude<UnitSys, 'none'>, string[]> = {
  SI: [
    'm',
    'm^2',
    'm^3',
    'kg',
    's',
    'A',
    'K',
    'mol',
    'Hz',
    'N',
    'Pa',
    'J',
    'W',
    'C',
    'V',
    'F',
    'ohm',
    'S',
    'T',
    'H',
    'm/s',
    'm/s^2',
    'kg/m^3',
  ],
  US: [
    'ft',
    'ft^2',
    'ft^3',
    'lbm',
    's',
    'A',
    'degF',
    'mol',
    'Hz',
    'lbf',
    'psi',
    'BTU',
    'hp',
    'gal',
    'ft/s',
    'ft/s^2',
    'lbm/ft^3',
  ],
  CGS: [
    'cm',
    'cm^2',
    'cm^3',
    'g',
    's',
    'A',
    'degC',
    'mol',
    'Hz',
    'dyn',
    'dyn/cm^2',
    'erg',
    'C',
    'V',
    'F',
    'ohm',
    'S',
    'T',
    'H',
    'cm/s',
    'cm/s^2',
    'g/cm^3',
  ],
};

/** Перевести единицу в систему отображения; несовместимого нет — вернуть как есть. */
function toSystemUnit(u: Unit): Unit {
  if (unitSys === 'none') return u;
  for (const cand of SYS_UNITS[unitSys]) {
    try {
      const c = math.unit(cand);
      if (u.equalBase(c)) return u.to(cand);
    } catch {
      /* кандидат не подошёл — следующий */
    }
  }
  return u;
}

/** Форматирование результата для отображения (числа, комплексные, матрицы). */
export function formatResult(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'function') return t('e.funcDefined');
  try {
    // mathjs Complex
    if (math.isComplex(value)) {
      const c = value as { re: number; im: number };
      return formatComplex(c.re, c.im);
    }
    if (math.isBigNumber(value)) {
      return formatBigNumberWith(value, numFmt);
    }
    if (typeof value === 'number') {
      if (!isFinite(value)) return String(value);
      return formatNumber(value);
    }
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'string') return value;
    // Единицы измерения: «5.3 m», «44.48 N» — с разумной точностью
    if (math.isUnit(value)) {
      try {
        return math.format(toSystemUnit(value), { precision: fmtPrecision() });
      } catch {
        return String(value);
      }
    }
    // Matrix / Array
    if (math.isMatrix(value)) {
      const arr = (value as { toArray: () => unknown }).toArray();
      const p = fmtPrecision();
      return JSON.stringify(arr, (_, v) => (typeof v === 'number' ? Number(v.toPrecision(p)) : v));
    }
    if (Array.isArray(value)) {
      return JSON.stringify(value.map((v) => (math.isComplex(v) ? formatResult(v) : v)));
    }
    if (typeof value === 'object' && value !== null && 're' in value && 'im' in value) {
      const c = value as { re: number; im: number };
      return formatComplex(Number(c.re), Number(c.im));
    }
    return math.format(value as never, { precision: fmtPrecision() });
  } catch {
    return String(value);
  }
}

/** Точность для math.format/toPrecision: legacy 6, иначе знаки формата. */
function fmtPrecision(): number {
  return numFmt.mode === 'auto' ? 6 : numFmt.digits;
}

/**
 * Unit → значение в SI и подпись единицы ('' для безразмерного).
 * Шкала тиков графика ожидает базовые единицы SI: подпись оси «см» делит
 * значение на 0.01. Только публичный API mathjs.
 */
export function unitToSI(v: unknown): { value: number; unit: string } | null {
  if (typeof v === 'number') return isFinite(v) ? { value: v, unit: '' } : null;
  if (math.isBigNumber(v)) {
    const n = (v as BigNumber).toNumber();
    return isFinite(n) ? { value: n, unit: '' } : null;
  }
  try {
    if (v !== null && typeof v === 'object' && math.isUnit(v)) {
      const si = (v as Unit).toSI();
      const unit = si.formatUnits();
      const n = si.toNumber(unit);
      return isFinite(n) ? { value: n, unit } : null;
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Unit → число в единицах СИ (сэмплинг графиков: `h·c/x` рисуем числом,
 * а не null). Числа проходят как есть, всё остальное → null.
 */
export function unitToNumber(v: unknown): number | null {
  return unitToSI(v)?.value ?? null;
}

function formatNumber(n: number): string {
  // Единая реализация — в engine/format.ts (там же тесты поведения).
  return formatNumberWith(n, numFmt);
}

function formatComplex(re: number, im: number): string {
  const r = Math.abs(re) < 1e-12 ? 0 : re;
  const imA = Math.abs(im) < 1e-12 ? 0 : im;
  if (imA === 0) return formatNumber(r);
  const rect =
    r === 0
      ? `${formatNumber(imA)}·j`
      : `${formatNumber(r)} ${imA >= 0 ? '+' : '−'} ${formatNumber(Math.abs(imA))}·j`;
  if (complexFmt === 'rect') return rect;
  const { mag, deg } = complexPolar(r, imA);
  // минус — типографский, как в rect-ветке
  const polar = `${formatNumber(mag)} ∠ ${formatNumber(deg).replace(/^-/, '−')}°`;
  return complexFmt === 'polar' ? polar : `${rect} (${polar})`;
}

/** Сгенерировать LaTeX для отображения через KaTeX (mathjs toTex + инженерные замены). */
export function toLatex(rawInput: string): string {
  const key = rawInput.trim();
  if (!key) return '';
  const hit = latexCache.get(key);
  if (hit !== undefined) return hit;
  const out = toLatexUncached(key);
  lruSet(latexCache, key, out);
  return out;
}

function toLatexUncached(input: string): string {
  // Комментарии и обычный текст (включая кириллицу) — НЕ математика:
  // оборачиваем в \text, иначе KaTeX ругается unicodeTextInMathMode.
  if (input.startsWith('//') || input.startsWith('#') || /[А-Яа-яЁё]/.test(input)) {
    const text = input.replace(/^(\/\/|#)\s?/, '').slice(0, 200);
    return `\\text{${escapeLatex(text)}}`;
  }
  try {
    const symbolicOutput = input.match(/^(.*?)\s*→(?:\s*float\s*,\s*(\d+)\s*)?$/i);
    if (symbolicOutput) {
      const arrow = symbolicOutput[2]
        ? `\\xrightarrow{\\mathrm{float},\\;${symbolicOutput[2]}}`
        : '\\to';
      return `${safeTex(preprocessJ(symbolicOutput[1].trim(), false))} ${arrow}`;
    }
    // перевод единиц `L = cm`, `g := 10cm = m`: единицу — прямым текстом
    const noShowL = input.replace(/=+\s*$/, '').trim();
    const [texLhs, texUnit] = splitOffUnit(noShowL);
    if (texUnit) {
      const unitTex = `\\mathrm{${escapeLatex(texUnit)}}`;
      if (texLhs.includes(':=')) {
        const idx = texLhs.indexOf(':=');
        const l = texLhs.slice(0, idx).trim();
        const r = texLhs.slice(idx + 2).trim();
        const showT = /=+\s*$/.test(input);
        return `${safeTex(l)} := ${safeTex(preprocessJ(r, false))} = ${unitTex}${showT ? ' =' : ''}`;
      }
      return `${safeTex(preprocessJ(texLhs, false))} = ${unitTex}`;
    }
    if (input.includes(':=')) {
      const idx = input.indexOf(':=');
      const lhs = input.slice(0, idx).trim();
      const rhs = input.slice(idx + 2).trim();
      // `delta := atan(x) =` — висячее `=` показываем, но в формулу не парсим
      const showT = /=+\s*$/.test(rhs);
      const rhsClean = rhs.replace(/=+\s*$/, '').trim();
      const texL = safeTex(lhs);
      const texR = safeTex(preprocessJ(rhsClean, false));
      return `${texL} := ${texR}${showT ? ' =' : ''}`;
    }
    if (/=\s*$/.test(input)) {
      const expr = input.replace(/=+\s*$/, '').trim();
      return `${safeTex(preprocessJ(expr, false))} =`;
    }
    return safeTex(preprocessJ(input, false));
  } catch {
    return `\\text{${escapeLatex(input.slice(0, 200))}}`;
  }
}

/** Греческие имена → буквы (показывает α вместо alpha). */
const GREEK_TEX: Record<string, string> = {
  alpha: '\\alpha',
  beta: '\\beta',
  gamma: '\\gamma',
  delta: '\\delta',
  epsilon: '\\epsilon',
  zeta: '\\zeta',
  eta: '\\eta',
  theta: '\\theta',
  iota: '\\iota',
  kappa: '\\kappa',
  lambda: '\\lambda',
  mu: '\\mu',
  nu: '\\nu',
  xi: '\\xi',
  pi: '\\pi',
  rho: '\\rho',
  sigma: '\\sigma',
  tau: '\\tau',
  upsilon: '\\upsilon',
  phi: '\\phi',
  chi: '\\chi',
  psi: '\\psi',
  omega: '\\omega',
  Alpha: '\\Alpha',
  Beta: '\\Beta',
  Gamma: '\\Gamma',
  Delta: '\\Delta',
  Epsilon: '\\Epsilon',
  Zeta: '\\Zeta',
  Eta: '\\Eta',
  Theta: '\\Theta',
  Iota: '\\Iota',
  Kappa: '\\Kappa',
  Lambda: '\\Lambda',
  Mu: '\\Mu',
  Nu: '\\Nu',
  Xi: '\\Xi',
  Pi: '\\Pi',
  Rho: '\\Rho',
  Sigma: '\\Sigma',
  Tau: '\\Tau',
  Upsilon: '\\Upsilon',
  Phi: '\\Phi',
  Chi: '\\Chi',
  Psi: '\\Psi',
  Omega: '\\Omega',
  // короткие алиасы из конспектов и кода
  eps: '\\epsilon',
  Eps: '\\Epsilon',
};

/** Отдельное греческое слово: eps → \epsilon (не трогаем \epsilon, eps_r, eps2). */
const GREEK_WORD_RE = new RegExp(
  `(?<![A-Za-z\\\\])(${Object.keys(GREEK_TEX)
    .sort((a, b) => b.length - a.length)
    .join('|')})(?![A-Za-z0-9_])`,
  'g',
);
/** lambda0 → \lambda_{0}: греческое имя + цифровой хвост, без подчёркивания. */
const GREEK_SUFFIX_RE = new RegExp(
  `(?<![A-Za-z\\\\])(${Object.keys(GREEK_TEX)
    .sort((a, b) => b.length - a.length)
    .join('|')})([0-9]+)(?![A-Za-z0-9])`,
  'g',
);

/** numsum("тело", "k", низ, верх) целиком — знак Σ с пределами. */
const NUMSUM_RE =
  /^numsum\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"([A-Za-z][A-Za-z0-9]*)"\s*,\s*(.+?)\s*,\s*(.+?)\s*\)$/;

/** Первый строковый аргумент численных функций — тело выражения: рисуем
 * настоящей математикой, а не печатным \mathtt (иначе ^2 там плоское). */
const MATH_STR_FUNCS = [
  'limit',
  'numint',
  'numdiff',
  'numprod',
  'root',
  'taylor',
  'sderiv',
  'sint',
  'expand',
  'sfactor',
  'bvp',
  'minimize',
  'find',
  'numgrad',
];
const MATH_STR_ARG_RE = new RegExp(
  `\\\\mathrm\\{(${MATH_STR_FUNCS.join('|')})\\}\\\\left\\(\\\\mathtt\\{"((?:[^"\\\\]|\\\\.)*)"\\}`,
);

function sigmaTex(expr: string): string | null {
  const m = expr.trim().match(NUMSUM_RE);
  if (!m) return null;
  const [, body, v, lo, hi] = m;
  return `\\sum_{${v}=${safeTex(lo.trim())}}^{${safeTex(hi.trim())}}{${safeTex(body.replace(/\\"/g, '"'))}}`;
}

/** numint("тело", "x", a, b) целиком — знак ∫ с пределами. */
const NUMINT_RE =
  /^numint\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"([A-Za-z][A-Za-z0-9]*)"\s*,\s*(.+?)\s*,\s*(.+?)\s*\)$/;

function intTex(expr: string): string | null {
  const m = expr.trim().match(NUMINT_RE);
  if (!m) return null;
  const [, body, v, lo, hi] = m;
  return `\\int_{${safeTex(lo.trim()).trim()}}^{${safeTex(hi.trim()).trim()}}{${safeTex(body.replace(/\\"/g, '"'))}}\\,d${v}`;
}

/** limit("тело", "x", a[, dir]) целиком — lim с переходом. */
const LIMIT_RE =
  /^limit\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"([A-Za-z][A-Za-z0-9]*)"\s*,\s*(.+?)\s*(?:,\s*[^()]+\s*)?\)$/;

function limitTex(expr: string): string | null {
  const m = expr.trim().match(LIMIT_RE);
  if (!m) return null;
  const [, body, v, to] = m;
  return `\\lim_{${v} \\to ${safeTex(to.trim())}}{${safeTex(body.replace(/\\"/g, '"'))}}`;
}

/** Постобработка toTex: i→j, греческие имена, экранирование \text. Общая для safeTex и подстановок. */
function postprocessTex(tex: string): string {
  tex = tex.replace(/\\mathrm\{i\}/g, 'j');
  // тело выражения в строковом аргументе — настоящей математикой
  tex = tex.replace(MATH_STR_ARG_RE, (_, fn: string, inner: string) => {
    try {
      // mathjs уже превратил ^ в \textasciicircum{} внутри \mathtt — вернуть назад
      const clean = inner
        .replace(/\\"/g, '"')
        .replace(/\\textasciicircum\{\}/g, '^')
        .replace(/\\textasciitilde\{\}/g, '');
      return `\\mathrm{${fn}}\\left(${safeTex(clean)}`;
    } catch {
      return _;
    }
  });
  // alpha_10 → \alpha_{10}, tg_delta → tg_{\delta}, x_1 → x_{1}:
  // имя и суффикс после _ маппятся в греческие независимо
  // (имя в scope не меняется)
  tex = tex.replace(
    /([A-Za-z]+)\\_([A-Za-z0-9]+)/g,
    (_, name: string, sub: string) => `${GREEK_TEX[name] ?? name}_{${GREEK_TEX[sub] ?? sub}}`,
  );
  // lambda0 → \lambda_{0}: греческое имя с цифровым хвостом без _.
  // Только греческие (q1, v0, log10 не трогаем) и только целый хвост.
  tex = tex.replace(
    GREEK_SUFFIX_RE,
    (_, name: string, sub: string) => `${GREEK_TEX[name]}_{${sub}}`,
  );
  // отдельное слово: eps → \epsilon (уже готовые \epsilon, eps_r, eps2 не трогаем)
  tex = tex.replace(GREEK_WORD_RE, (_, name: string) => GREEK_TEX[name]);
  // сырой ^ внутри \text{...} (строковые аргументы limit/nsum) — экранировать,
  // иначе KaTeX падает с textasciicircum
  tex = tex.replace(/\\text\{([^{}]*)\}/g, (_, inner: string) => `\\text{${escapeLatex(inner)}}`);
  // mathjs сам кладёт \textasciicircum{}/\textasciitilde{} внутрь \mathtt{...} —
  // старый KaTeX их не знает, меняем на \^ / \~
  tex = tex.replace(/\\textasciicircum\{\}/g, '\\^{}').replace(/\\textasciitilde\{\}/g, '\\~{}');
  return tex;
}

/** Выражение листа → LaTeX (mathjs toTex + инженерные замены).
 *  Экспортируется для рендера шагов решателя (lib/traceLatex.ts):
 *  подынтегральные выражения и уравнения в треке — той же математикой,
 *  что основная строка блока. Не бросает: при ошибке парсинга — escape. */
export function safeTex(expr: string): string {
  try {
    const sig = sigmaTex(expr);
    if (sig) return sig;
    const int = intTex(expr);
    if (int) return int;
    const lim = limitTex(expr);
    if (lim) return lim;
    const node = math.parse(expr);
    return postprocessTex(node.toTex());
  } catch {
    return escapeLatex(expr);
  }
}

function escapeLatex(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/([&%$#_{}])/g, '\\$1')
    .replace(/\^/g, '\\^{}')
    .replace(/~/g, '\\~{}');
}

/* ---------------- LaTeX для РЕЗУЛЬТАТОВ (матрицы, векторы, комплексные) ---------------- */

/** Число в LaTeX: 0.5 → 0.5, 1.2e-7 → 1.2\cdot 10^{-7} */
function numLatex(n: number): string {
  if (!isFinite(n)) return `\\text{${String(n)}}`;
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e-3 && abs < 1e6) return String(Number(n.toPrecision(10)));
  const [m, e] = n.toExponential(4).split('e');
  const exp = Number(e);
  const mant = String(Number(m));
  if (mant === '1') return `10^{${exp}}`;
  return `${mant}\\cdot 10^{${exp}}`;
}

function complexLatex(re: number, im: number): string {
  const r = Math.abs(re) < 1e-12 ? 0 : re;
  const imA = Math.abs(im) < 1e-12 ? 0 : im;
  if (imA === 0) return numLatex(r);
  const rect =
    r === 0
      ? `${numLatex(imA)}j`
      : imA >= 0
        ? `${numLatex(r)}+${numLatex(imA)}j`
        : `${numLatex(r)}-${numLatex(Math.abs(imA))}j`;
  if (complexFmt === 'rect') return rect;
  const { mag, deg } = complexPolar(r, imA);
  const polar = `${numLatex(mag)}\\angle ${numLatex(deg)}^{\\circ}`;
  return complexFmt === 'polar' ? polar : `${rect}\\,(${polar})`;
}

function entryLatex(v: unknown): string {
  if (typeof v === 'number') return numLatex(v);
  if (typeof v === 'boolean') return `\\text{${v}}`;
  if (v !== null && typeof v === 'object' && 're' in v && 'im' in v) {
    return complexLatex(Number((v as { re: number }).re), Number((v as { im: number }).im));
  }
  if (typeof v === 'string') return `\\text{${escapeLatex(v).slice(0, 24)}}`;
  return `\\text{${escapeLatex(String(v)).slice(0, 24)}}`;
}

/** Значение → LaTeX для красивого вывода результата (KaTeX). '' = нечего показать. */
export function valueToLatex(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'function') return t('e.funcDefinedTex');
  if (typeof value === 'number') return numLatex(value);
  if (typeof value === 'boolean') return `\\text{${value}}`;
  if (typeof value === 'string') {
    // строка может быть символьным результатом (simplify/deriv): пробуем как математику
    try {
      const tex = math.parse(value).toTex();
      if (tex && !/\\mathrm\{\\text/.test(tex)) return tex;
    } catch {
      /* не математика — ниже как текст */
    }
    return `\\text{${escapeLatex(value).slice(0, 120)}}`;
  }
  if (typeof value === 'object' && value !== null && math.isUnit(value)) {
    try {
      return math.parse(math.format(value)).toTex();
    } catch {
      return `\\text{${escapeLatex(math.format(value)).slice(0, 60)}}`;
    }
  }
  if (math.isComplex(value)) {
    const c = value as { re: number; im: number };
    return complexLatex(c.re, c.im);
  }
  let arr: unknown = null;
  if (math.isMatrix(value)) {
    arr = (value as { toArray: () => unknown }).toArray();
  } else if (Array.isArray(value)) {
    arr = value;
  }
  if (arr !== null) {
    const a = arr as unknown[];
    const is2D = a.length > 0 && Array.isArray(a[0]);
    const rowsArr: unknown[][] = is2D ? (a as unknown[][]) : [a];
    const total = rowsArr.reduce((s, r) => s + r.length, 0);
    if (total === 0) return '\\text{[] }';
    if (total > 24) {
      const preview = rowsArr.flat().slice(0, 6).map(entryLatex).join(',\\;');
      // \times внутри \text в KaTeX не работает, а Unicode × в математическом
      // режиме рендерится без предупреждений. Таблица всё равно показывается
      // отдельно — это запасной путь для экспорта/старых снимков.
      return `\\text{[}${rowsArr.length}×${rowsArr[0]?.length ?? total}\\text{]: }${preview},\\;\\dots`;
    }
    const rowCells = (r: unknown): unknown[] => {
      if (Array.isArray(r)) return r;
      if (r !== null && typeof r === 'object' && 'toArray' in r) {
        const q = (r as { toArray: () => unknown }).toArray();
        return Array.isArray(q) ? q : [q];
      }
      return [r];
    };
    const body = rowsArr
      .map((r) => rowCells(r).map(entryLatex).join(' & '))
      .join(' \\\\ ');
    return `\\begin{bmatrix}${body}\\end{bmatrix}`;
  }
  if (typeof value === 'object' && value !== null && 're' in value && 'im' in value) {
    const c = value as { re: number; im: number };
    return complexLatex(Number(c.re), Number(c.im));
  }
  return `\\text{${escapeLatex(String(value)).slice(0, 120)}}`;
}

/* ---------------- Таблица для матриц/векторов ---------------- */

/** Табличное представление матрицы/вектора для вывода в регионе. */
export interface MatrixTableData {
  rows: string[][];
  rowCount: number;
  colCount: number;
  truncated: boolean;
}

const TABLE_MAX_ROWS = 100;
const TABLE_MAX_COLS = 100;
const TABLE_MAX_CELL_CHARS = 48;

/** Матрица/вектор → данные для адаптивного вывода (ячейки уже текстом).
 *  Одностолбцовые векторы разворачиваются в строку — так же, как в Mathcad. */
export function valueToTable(value: unknown): MatrixTableData | null {
  let arr: unknown = null;
  if (math.isMatrix(value)) arr = (value as { toArray: () => unknown }).toArray();
  else if (Array.isArray(value)) arr = value;
  else return null;

  const a = arr as unknown[];
  if (a.length === 0) return { rows: [], rowCount: 0, colCount: 0, truncated: false };
  const is2D = Array.isArray(a[0]);
  const rawRows = is2D ? (a as unknown[][]) : [a];
  const rawCols = rawRows.reduce((m, r) => Math.max(m, Array.isArray(r) ? r.length : 1), 0);
  if (rawCols === 0) return { rows: [], rowCount: 0, colCount: 0, truncated: false };

  // Вектор-столбец показываем как вектор-строку: [1; 0; 1] → [1 0 1].
  const displayRows =
    rawRows.length > 1 && rawCols === 1
      ? [rawRows.map((r) => (Array.isArray(r) ? r[0] : r))]
      : rawRows;

  const displayCols = displayRows.reduce((m, r) => Math.max(m, r.length), 0);
  const rowCount = Math.min(displayRows.length, TABLE_MAX_ROWS);
  const colCount = Math.min(displayCols, TABLE_MAX_COLS);
  const truncated = rowCount < displayRows.length || colCount < displayCols;
  const rows = displayRows.slice(0, rowCount).map((r) => {
    const cells = Array.isArray(r) ? r : [r];
    return Array.from({ length: colCount }, (_, c) => {
      if (c >= cells.length) return '';
      const s = formatResult(cells[c]);
      return s.length > TABLE_MAX_CELL_CHARS ? `${s.slice(0, TABLE_MAX_CELL_CHARS - 1)}…` : s;
    });
  });
  return { rows, rowCount, colCount, truncated };
}

/* ---------------- Подстановка значений (Calcpad-стиль) ----------------
 * `m*a` при m=2, a=5 → `2 * 5`: AST-трансформация SymbolNode → константа.
 * Строковые аргументы ("x^2" в numint) не трогаем — это ConstantNode, а не
 * символы; имена функций (sin, пользовательские f в f(x)) пропускаем через
 * проверку parent.fn. Матрицы/векторы/функции не подставляем (только скаляры:
 * число/bool/Unit/Complex), иначе вывод раздувается.
 */

/** Подстановка значений переменных в выражение. */
export interface Substitution {
  /** текстовая форма замещённого выражения (`2 * 5`) */
  text: string;
  /** LaTeX замещённого выражения (`2\cdot 5`) */
  latex: string;
  /** имена подставленных переменных */
  names: string[];
}

/** Скаляр scope → ASCII-строка для повторного парса mathjs. null = не подставляем. */
function substScalar(v: unknown): string | null {
  if (typeof v === 'number') {
    if (!isFinite(v)) return null;
    return String(v);
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v !== null && typeof v === 'object') {
    if (math.isUnit(v)) {
      try {
        return math.format(v, { precision: 6 }) as string;
      } catch {
        return null;
      }
    }
    if (math.isComplex(v)) {
      const c = v as { re: number; im: number };
      if (Math.abs(c.im) < 1e-12) return String(c.re);
      const imA = Math.abs(c.im);
      const core = Math.abs(c.re) < 1e-12 ? `${imA}i` : `${c.re}${c.im >= 0 ? '+' : '-'}${imA}i`;
      return `(${core})`;
    }
  }
  return null;
}

/** Нужны ли скобки вокруг подставленного литерала (`-3`, `5 kg`, `a+b`). */
function substParens(s: string): boolean {
  if (s.startsWith('(') && s.endsWith(')')) return false;
  const t = s.replace(/[eE][+-]\d+$/, '');
  return /^[+-]/.test(t) || /[\s+\-*/^]/.test(t);
}

/** Совпадение контрольного значения (страховка от кривых замен). */
function substSame(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    if (!isFinite(a) || !isFinite(b)) return a === b;
    const tol = 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
    return Math.abs(a - b) <= tol;
  }
  try {
    return formatResult(a) === formatResult(b);
  } catch {
    return false;
  }
}

/**
 * Построить подстановку для выражения последней (выводимой) строки блока.
 * scope — значения ДО этой строки (снимок вызывающего кода).
 * expected — уже посчитанный результат строки: замещённое выражение обязано
 * дать то же значение, иначе null (fail-safe вместо неверных чисел).
 * null = подстановка не нужна/невозможна (одиночная переменная, перевод единиц,
 * только константы, матрицы, ошибка парса).
 */
export function buildSubstitution(
  rawExpr: string,
  scope: Scope,
  fnParams: string[] = [],
  expected?: unknown,
): Substitution | null {
  const expr = stripOnError(rawExpr)
    .replace(/=+\s*$/, '')
    .trim();
  if (!expr || expr.includes('=')) return null;
  if (/^[A-Za-z_]\w*$/.test(expr)) return null;
  const excluded = new Set([...BUILTINS, ...fnParams]);
  let node;
  try {
    node = math.parse(preprocessRanges(preprocessJ(expr, false)));
  } catch {
    return null;
  }
  const repl = new Map<string, string>();
  try {
    node.traverse((n: unknown) => {
      const nn = n as { isSymbolNode?: boolean; name?: string };
      if (!nn.isSymbolNode) return;
      const name = String(nn.name ?? '');
      if (!name || excluded.has(name) || repl.has(name)) return;
      const v = (scope as Record<string, unknown>)[name];
      if (v === undefined || typeof v === 'function') return;
      const s = substScalar(v);
      if (s === null) return;
      repl.set(name, s);
    });
  } catch {
    return null;
  }
  if (repl.size === 0) return null;
  let out: MathNode;
  try {
    out = node.transform((n: unknown, _path: unknown, parent: unknown): MathNode => {
      const nn = n as { isSymbolNode?: boolean; name?: string };
      if (nn.isSymbolNode) {
        const p = parent as { isFunctionNode?: boolean; fn?: unknown } | null | undefined;
        if (p && p.isFunctionNode && p.fn === n) return n as unknown as MathNode;
        const s = repl.get(String(nn.name ?? ''));
        if (s === undefined) return n as unknown as MathNode;
        const wrapped = substParens(s) ? `(${s})` : s;
        try {
          return math.parse(wrapped);
        } catch {
          return n as unknown as MathNode;
        }
      }
      return n as unknown as MathNode;
    });
  } catch {
    return null;
  }
  let text: string;
  try {
    text = out.toString();
  } catch {
    return null;
  }
  if (expected !== undefined) {
    try {
      const v2 = math.evaluate(preprocessRanges(preprocessJ(text, false)), scope);
      if (!substSame(v2, expected)) return null;
    } catch {
      return null;
    }
  }
  let latex: string;
  try {
    latex = sigmaTex(text) ?? intTex(text) ?? limitTex(text) ?? postprocessTex(out.toTex());
  } catch {
    return null;
  }
  return { text, latex, names: [...repl.keys()] };
}
