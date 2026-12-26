/**
 * lib/chem/elements — атомные массы, цвета CPK, радиусы и парсер формул.
 *
 * Чистый модуль без DOM: используется 2D/3D-рендерами, карточками веществ,
 * реакциями и тестами. Массы соответствуют таблице элементов NyaMath.db
 * (IUPAC/CIAAW, как в базе приложения).
 */

/** Символы в порядке атомного номера 1..118. */
export const ELEMENT_SYMBOLS = [
  'H',
  'He',
  'Li',
  'Be',
  'B',
  'C',
  'N',
  'O',
  'F',
  'Ne',
  'Na',
  'Mg',
  'Al',
  'Si',
  'P',
  'S',
  'Cl',
  'Ar',
  'K',
  'Ca',
  'Sc',
  'Ti',
  'V',
  'Cr',
  'Mn',
  'Fe',
  'Co',
  'Ni',
  'Cu',
  'Zn',
  'Ga',
  'Ge',
  'As',
  'Se',
  'Br',
  'Kr',
  'Rb',
  'Sr',
  'Y',
  'Zr',
  'Nb',
  'Mo',
  'Tc',
  'Ru',
  'Rh',
  'Pd',
  'Ag',
  'Cd',
  'In',
  'Sn',
  'Sb',
  'Te',
  'I',
  'Xe',
  'Cs',
  'Ba',
  'La',
  'Ce',
  'Pr',
  'Nd',
  'Pm',
  'Sm',
  'Eu',
  'Gd',
  'Tb',
  'Dy',
  'Ho',
  'Er',
  'Tm',
  'Yb',
  'Lu',
  'Hf',
  'Ta',
  'W',
  'Re',
  'Os',
  'Ir',
  'Pt',
  'Au',
  'Hg',
  'Tl',
  'Pb',
  'Bi',
  'Po',
  'At',
  'Rn',
  'Fr',
  'Ra',
  'Ac',
  'Th',
  'Pa',
  'U',
  'Np',
  'Pu',
  'Am',
  'Cm',
  'Bk',
  'Cf',
  'Es',
  'Fm',
  'Md',
  'No',
  'Lr',
  'Rf',
  'Db',
  'Sg',
  'Bh',
  'Hs',
  'Mt',
  'Ds',
  'Rg',
  'Cn',
  'Nh',
  'Fl',
  'Mc',
  'Lv',
  'Ts',
  'Og',
] as const;

/** Атомные массы (г/моль) в том же порядке, что ELEMENT_SYMBOLS. */
const WEIGHTS: readonly number[] = [
  1.008, 4.0026022, 6.94, 9.01218315, 10.81, 12.011, 14.007, 15.999, 18.9984031636, 20.17976,
  22.989769282, 24.305, 26.98153857, 28.085, 30.9737619985, 32.06, 35.45, 39.9481, 39.09831,
  40.0784, 44.9559085, 47.8671, 50.94151, 51.99616, 54.9380443, 55.8452, 58.9331944, 58.69344,
  63.5463, 65.382, 69.7231, 72.6308, 74.9215956, 78.9718, 79.904, 83.7982, 85.46783, 87.621,
  88.905842, 91.2242, 92.906372, 95.951, 98, 101.072, 102.905502, 106.421, 107.86822, 112.4144,
  114.8181, 118.7107, 121.7601, 127.603, 126.904473, 131.2936, 132.905451966, 137.3277, 138.905477,
  140.1161, 140.907662, 144.2423, 145, 150.362, 151.9641, 157.253, 158.925352, 162.5001, 164.930332,
  167.2593, 168.934222, 173.0451, 174.96681, 178.492, 180.947882, 183.841, 186.2071, 190.233,
  192.2173, 195.0849, 196.9665695, 200.5923, 204.38, 207.21, 208.980401, 209, 210, 222, 223, 226,
  227, 232.03774, 231.035882, 238.028913, 237, 244, 243, 247, 247, 251, 252, 257, 258, 259, 266,
  267, 268, 269, 270, 269, 278, 281, 282, 285, 286, 289, 289, 293, 294, 294,
];

export const ATOMIC_WEIGHTS: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(ELEMENT_SYMBOLS.map((s, i) => [s, WEIGHTS[i] as number])),
);

/** Русские названия элементов, которые чаще всего встречаются в молекулах. */
const ELEMENT_NAMES_RU: Readonly<Record<string, string>> = {
  H: 'водород',
  He: 'гелий',
  Li: 'литий',
  Be: 'бериллий',
  B: 'бор',
  C: 'углерод',
  N: 'азот',
  O: 'кислород',
  F: 'фтор',
  Ne: 'неон',
  Na: 'натрий',
  Mg: 'магний',
  Al: 'алюминий',
  Si: 'кремний',
  P: 'фосфор',
  S: 'сера',
  Cl: 'хлор',
  Ar: 'аргон',
  K: 'калий',
  Ca: 'кальций',
  Fe: 'железо',
  Cu: 'медь',
  Zn: 'цинк',
  Br: 'бром',
  Ag: 'серебро',
  I: 'йод',
  Ba: 'барий',
  Au: 'золото',
  Hg: 'ртуть',
  Pb: 'свинец',
  Ti: 'титан',
  Mn: 'марганец',
  Cr: 'хром',
  Co: 'кобальт',
  Ni: 'никель',
};

/** Классические цвета CPK (Jmol/CPK, слегка адаптированные для тёмной темы). */
const CPK: Readonly<Record<string, string>> = {
  H: '#f2f4f8',
  He: '#d9ffff',
  Li: '#cc80ff',
  Be: '#c2ff00',
  B: '#ffb5b5',
  C: '#50555f',
  N: '#3b6fff',
  O: '#ff3b30',
  F: '#7ee05a',
  Ne: '#b3e3f5',
  Na: '#ab5cf2',
  Mg: '#8aff00',
  Al: '#bfa6a6',
  Si: '#f0c8a0',
  P: '#ff8000',
  S: '#ffd43b',
  Cl: '#32d74b',
  Ar: '#80d1e3',
  K: '#8f40d4',
  Ca: '#3dff00',
  Ti: '#bfc2c7',
  Cr: '#8a99c7',
  Mn: '#9c7ac7',
  Fe: '#e06633',
  Co: '#f090a0',
  Ni: '#50d050',
  Cu: '#c88033',
  Zn: '#7d80b0',
  Br: '#a62929',
  Ag: '#c0c0c0',
  I: '#940094',
  Ba: '#00c900',
  Au: '#ffd123',
  Hg: '#b8b8d0',
  Pb: '#575961',
};

/** Ковалентные радиусы (Å) для оценки размеров шаров; остальные — 0.75. */
const COVALENT_RADII: Readonly<Record<string, number>> = {
  H: 0.31,
  B: 0.84,
  C: 0.76,
  N: 0.71,
  O: 0.66,
  F: 0.57,
  Si: 1.11,
  P: 1.07,
  S: 1.05,
  Cl: 1.02,
  Br: 1.2,
  I: 1.39,
  Na: 1.66,
  Mg: 1.41,
  Al: 1.21,
  K: 2.03,
  Ca: 1.76,
  Fe: 1.32,
  Cu: 1.32,
  Zn: 1.22,
};

function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x: number) =>
    Math.round(Math.max(0, Math.min(1, x)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

/** Устойчивый цвет элемента: CPK, пастель или монохром. */
export function elementColor(symbol: string, scheme: 'cpk' | 'pastel' | 'mono' = 'cpk'): string {
  if (scheme === 'mono') return '#7c8b9a';
  const idx = (ELEMENT_SYMBOLS as readonly string[]).indexOf(symbol);
  const hue = ((idx >= 0 ? idx : symbol.charCodeAt(0)) * 47) % 360;
  if (scheme === 'pastel') return hslToHex(hue, 0.55, 0.78);
  return CPK[symbol] ?? hslToHex(hue, 0.62, 0.56);
}

export function elementRadius(symbol: string): number {
  return COVALENT_RADII[symbol] ?? 0.75;
}

/** Контрастный цвет текста для заливки атома (hex). */
export function contrastText(hex: string): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return '#f8fafc';
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.42 ? '#111827' : '#f8fafc';
}

export function elementName(symbol: string): string {
  return ELEMENT_NAMES_RU[symbol] ?? symbol;
}

export function elementWeight(symbol: string): number | undefined {
  return ATOMIC_WEIGHTS[symbol];
}

export interface ParsedFormula {
  /** Число атомов каждого элемента. */
  atoms: Record<string, number>;
  /** Порядок первого появления элементов в формуле. */
  order: string[];
  totalAtoms: number;
  molarMass: number;
}

/** Ошибка разбора формулы: код переводит UI, детали — для тестов/отладки. */
export class FormulaError extends Error {
  readonly code: 'empty' | 'syntax' | 'unknown-element';
  constructor(code: FormulaError['code'], detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'FormulaError';
    this.code = code;
  }
}

interface GroupResult {
  counts: Record<string, number>;
  order: string[];
  next: number;
}

function elementAt(s: string, i: number): string | null {
  const c = s[i];
  if (!c || c < 'A' || c > 'Z') return null;
  const c2 = s[i + 1];
  return c2 && c2 >= 'a' && c2 <= 'z' ? c + c2 : c;
}

function parseGroup(s: string, start: number, closer: ')' | ']' | null): GroupResult {
  const counts: Record<string, number> = {};
  const order: string[] = [];
  const add = (el: string, n: number) => {
    if (!Object.hasOwn(ATOMIC_WEIGHTS, el)) throw new FormulaError('unknown-element', el);
    if (!counts[el]) order.push(el);
    counts[el] = (counts[el] ?? 0) + n;
  };
  let i = start;
  while (i < s.length) {
    const ch = s[i] as string;
    if (closer && ch === closer) return { counts, order, next: i + 1 };
    if (ch === ')' || ch === ']') throw new FormulaError('syntax', `unexpected ${ch}`);
    if (ch === '(' || ch === '[') {
      const close = ch === '(' ? ')' : ']';
      const inner = parseGroup(s, i + 1, close);
      if (!inner.order.length) throw new FormulaError('syntax', 'empty group');
      i = inner.next;
      let digits = '';
      while (i < s.length && s[i]! >= '0' && s[i]! <= '9') digits += s[i++];
      const mult = digits ? Number(digits) : 1;
      if (!Number.isFinite(mult) || mult < 1 || mult > 100000) throw new FormulaError('syntax');
      for (const el of inner.order) add(el, (inner.counts[el] ?? 0) * mult);
      continue;
    }
    const el = elementAt(s, i);
    if (!el) throw new FormulaError('syntax', ch);
    i += el.length;
    let digits = '';
    while (i < s.length && s[i]! >= '0' && s[i]! <= '9') digits += s[i++];
    const n = digits ? Number(digits) : 1;
    if (!Number.isFinite(n) || n < 1 || n > 100000) throw new FormulaError('syntax');
    add(el, n);
  }
  if (closer) throw new FormulaError('syntax', `missing ${closer}`);
  return { counts, order, next: i };
}

/**
 * Разобрать химическую формулу: C6H12O6, Ca(OH)2, CuSO4·5H2O, [Fe(CN)6].
 * Бросает FormulaError с кодом empty/syntax/unknown-element.
 */
export function parseFormula(input: string): ParsedFormula {
  const cleaned = (input ?? '').replace(/\s+/g, '');
  if (!cleaned) throw new FormulaError('empty');
  const atoms: Record<string, number> = {};
  const order: string[] = [];
  // Гидраты/сольваты: части через ·, *, . (точка не десятичная — формула целочисленна)
  for (const rawPart of cleaned.split(/[·*.]/)) {
    if (!rawPart) throw new FormulaError('syntax', 'empty hydrate part');
    let part = rawPart;
    let mult = 1;
    const lead = /^(\d+)(.+)$/.exec(part);
    if (lead) {
      mult = Number(lead[1]);
      part = lead[2] as string;
    }
    if (!Number.isFinite(mult) || mult < 1 || mult > 100000) throw new FormulaError('syntax');
    const g = parseGroup(part, 0, null);
    if (!g.order.length) throw new FormulaError('syntax');
    for (const el of g.order) {
      if (!atoms[el]) {
        if (!(el in atoms)) order.push(el);
        atoms[el] = 0;
      }
      atoms[el] = (atoms[el] ?? 0) + (g.counts[el] ?? 0) * mult;
    }
  }
  let totalAtoms = 0;
  let molarMass = 0;
  for (const el of order) {
    const n = atoms[el] ?? 0;
    totalAtoms += n;
    molarMass += (ATOMIC_WEIGHTS[el] ?? 0) * n;
  }
  return { atoms, order, totalAtoms, molarMass };
}

/** Безопасный вариант parseFormula: null вместо исключения. */
export function tryParseFormula(input: string): ParsedFormula | null {
  try {
    return parseFormula(input);
  } catch {
    return null;
  }
}

/** Формула с подстрочными индексами (юникод) для подписей/легенд. */
const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
export function prettyFormula(formula: string): string {
  return formula.replace(/(\d+)/g, (m) => [...m].map((d) => SUB_DIGITS[Number(d)] ?? d).join(''));
}
