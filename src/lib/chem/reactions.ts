/**
 * lib/chem/reactions — каталог сбалансированных химических реакций.
 * Формулы проверяются тестами на баланс атомов; ΔH — энтальпия реакции
 * в кДж на моль уравнения в указанной записи (справочные значения).
 */
import { parseFormula, elementColor } from './elements';

export type ReactionType =
  | 'combustion'
  | 'synthesis'
  | 'decomposition'
  | 'exchange'
  | 'redox'
  | 'electrolysis'
  | 'biological'
  | 'reversible'
  | 'custom';

export type SpeciesState = 'g' | 'l' | 's' | 'aq';

export interface ReactionSpecies {
  formula: string;
  nameRu: string;
  nameEn: string;
  /** Стехиометрический коэффициент (целое ≥ 1). */
  coefficient: number;
  state: SpeciesState;
  /** Необязательная ссылка на вещество каталога (для 3D-модели). */
  catalogId?: string;
}

export interface ReactionEntry {
  id: string;
  type: ReactionType;
  titleRu: string;
  titleEn: string;
  descriptionRu: string;
  descriptionEn: string;
  left: ReactionSpecies[];
  right: ReactionSpecies[];
  conditionsRu: string;
  conditionsEn: string;
  /** Энтальпия реакции, кДж/моль (отрицательная — экзотермическая). */
  deltaH: number | null;
  reversible: boolean;
}

export type ReactionBalanceError =
  'arrow' | 'species' | 'formula' | 'unbalanceable' | 'ambiguous' | 'coefficient';

export type ReactionBalanceResult =
  | { ok: true; reaction: ReactionEntry; equation: string }
  | { ok: false; error: ReactionBalanceError };

const MAX_REACTION_FORMULA_ATOMS = 128;

function sp(
  coefficient: number,
  formula: string,
  nameRu: string,
  nameEn: string,
  state: SpeciesState,
  catalogId?: string,
): ReactionSpecies {
  return { coefficient, formula, nameRu, nameEn, state, ...(catalogId ? { catalogId } : {}) };
}

export const REACTIONS: ReactionEntry[] = [
  {
    id: 'methane_combustion',
    type: 'combustion',
    titleRu: 'Горение метана',
    titleEn: 'Methane combustion',
    descriptionRu: 'Полное окисление природного газа с выделением тепла и света.',
    descriptionEn: 'Complete oxidation of natural gas releasing heat and light.',
    left: [
      sp(1, 'CH4', 'метан', 'methane', 'g', 'methane'),
      sp(2, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    right: [
      sp(1, 'CO2', 'углекислый газ', 'carbon dioxide', 'g', 'carbon_dioxide'),
      sp(2, 'H2O', 'вода', 'water', 'g', 'water'),
    ],
    conditionsRu: 'горение, искра',
    conditionsEn: 'combustion, spark',
    deltaH: -890.3,
    reversible: false,
  },
  {
    id: 'water_synthesis',
    type: 'synthesis',
    titleRu: 'Синтез воды',
    titleEn: 'Water synthesis',
    descriptionRu: 'Гремучая смесь водорода и кислорода; реакция идёт со взрывом.',
    descriptionEn: 'Oxyhydrogen mixture of hydrogen and oxygen; the reaction is explosive.',
    left: [
      sp(2, 'H2', 'водород', 'hydrogen', 'g', 'hydrogen'),
      sp(1, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    right: [sp(2, 'H2O', 'вода', 'water', 'g', 'water')],
    conditionsRu: 'искра / пламя',
    conditionsEn: 'spark / flame',
    deltaH: -571.6,
    reversible: false,
  },
  {
    id: 'water_electrolysis',
    type: 'electrolysis',
    titleRu: 'Электролиз воды',
    titleEn: 'Electrolysis of water',
    descriptionRu: 'Разложение воды постоянным током на водород и кислород.',
    descriptionEn: 'Splitting water with direct current into hydrogen and oxygen.',
    left: [sp(2, 'H2O', 'вода', 'water', 'l', 'water')],
    right: [
      sp(2, 'H2', 'водород', 'hydrogen', 'g', 'hydrogen'),
      sp(1, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    conditionsRu: 'электрический ток',
    conditionsEn: 'electric current',
    deltaH: 571.6,
    reversible: false,
  },
  {
    id: 'photosynthesis',
    type: 'biological',
    titleRu: 'Фотосинтез',
    titleEn: 'Photosynthesis',
    descriptionRu: 'Световая фаза и цикл Кальвина: растения запасают энергию в глюкозе.',
    descriptionEn: 'Light reactions and the Calvin cycle store solar energy in glucose.',
    left: [
      sp(6, 'CO2', 'углекислый газ', 'carbon dioxide', 'g', 'carbon_dioxide'),
      sp(6, 'H2O', 'вода', 'water', 'l', 'water'),
    ],
    right: [
      sp(1, 'C6H12O6', 'глюкоза', 'glucose', 'aq', 'glucose'),
      sp(6, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    conditionsRu: 'свет, хлорофилл',
    conditionsEn: 'light, chlorophyll',
    deltaH: 2870,
    reversible: false,
  },
  {
    id: 'glucose_oxidation',
    type: 'biological',
    titleRu: 'Клеточное дыхание',
    titleEn: 'Cellular respiration',
    descriptionRu: 'Аэробное окисление глюкозы — основной источник АТФ в клетке.',
    descriptionEn: 'Aerobic oxidation of glucose — the main source of ATP in cells.',
    left: [
      sp(1, 'C6H12O6', 'глюкоза', 'glucose', 'aq', 'glucose'),
      sp(6, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    right: [
      sp(6, 'CO2', 'углекислый газ', 'carbon dioxide', 'g', 'carbon_dioxide'),
      sp(6, 'H2O', 'вода', 'water', 'l', 'water'),
    ],
    conditionsRu: 'ферменты, 37 °C',
    conditionsEn: 'enzymes, 37 °C',
    deltaH: -2803,
    reversible: false,
  },
  {
    id: 'haber',
    type: 'reversible',
    titleRu: 'Синтез аммиака (Габер–Бош)',
    titleEn: 'Ammonia synthesis (Haber–Bosch)',
    descriptionRu: 'Промышленный способ фиксации азота; равновесие смещено вправо давлением.',
    descriptionEn:
      'Industrial nitrogen fixation; high pressure shifts the equilibrium to the right.',
    left: [
      sp(1, 'N2', 'азот', 'nitrogen', 'g', 'nitrogen'),
      sp(3, 'H2', 'водород', 'hydrogen', 'g', 'hydrogen'),
    ],
    right: [sp(2, 'NH3', 'аммиак', 'ammonia', 'g', 'ammonia')],
    conditionsRu: 'Fe-катализатор, 400–500 °C, 200 атм',
    conditionsEn: 'Fe catalyst, 400–500 °C, 200 atm',
    deltaH: -92.4,
    reversible: true,
  },
  {
    id: 'ammonia_oxidation',
    type: 'redox',
    titleRu: 'Каталитическое окисление аммиака',
    titleEn: 'Catalytic oxidation of ammonia',
    descriptionRu: 'Ключевая стадия производства азотной кислоты (метод Оствальда).',
    descriptionEn: 'Key step in nitric acid manufacture (Ostwald process).',
    left: [
      sp(4, 'NH3', 'аммиак', 'ammonia', 'g', 'ammonia'),
      sp(5, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    right: [
      sp(4, 'NO', 'оксид азота(II)', 'nitric oxide', 'g'),
      sp(6, 'H2O', 'вода', 'water', 'g', 'water'),
    ],
    conditionsRu: 'Pt/Rh-катализатор, 800–900 °C',
    conditionsEn: 'Pt/Rh catalyst, 800–900 °C',
    deltaH: -905.2,
    reversible: false,
  },
  {
    id: 'acid_base',
    type: 'exchange',
    titleRu: 'Нейтрализация соляной кислоты',
    titleEn: 'Hydrochloric acid neutralisation',
    descriptionRu: 'Реакция обмена между сильной кислотой и сильным основанием.',
    descriptionEn: 'Double displacement between a strong acid and a strong base.',
    left: [
      sp(1, 'HCl', 'соляная кислота', 'hydrochloric acid', 'aq', 'hydrogen_chloride'),
      sp(1, 'NaOH', 'гидроксид натрия', 'sodium hydroxide', 'aq', 'sodium_hydroxide'),
    ],
    right: [
      sp(1, 'NaCl', 'хлорид натрия', 'sodium chloride', 'aq'),
      sp(1, 'H2O', 'вода', 'water', 'l', 'water'),
    ],
    conditionsRu: 'водный раствор, 25 °C',
    conditionsEn: 'aqueous solution, 25 °C',
    deltaH: -57.3,
    reversible: false,
  },
  {
    id: 'chalk_acid',
    type: 'exchange',
    titleRu: 'Действие кислоты на мел',
    titleEn: 'Acid on chalk',
    descriptionRu: 'Карбонат кальция растворяется с бурным выделением углекислого газа.',
    descriptionEn: 'Calcium carbonate dissolves with vigorous release of carbon dioxide.',
    left: [
      sp(1, 'CaCO3', 'карбонат кальция', 'calcium carbonate', 's'),
      sp(2, 'HCl', 'соляная кислота', 'hydrochloric acid', 'aq', 'hydrogen_chloride'),
    ],
    right: [
      sp(1, 'CaCl2', 'хлорид кальция', 'calcium chloride', 'aq'),
      sp(1, 'H2O', 'вода', 'water', 'l', 'water'),
      sp(1, 'CO2', 'углекислый газ', 'carbon dioxide', 'g', 'carbon_dioxide'),
    ],
    conditionsRu: 'раствор кислоты',
    conditionsEn: 'acid solution',
    deltaH: -15.1,
    reversible: false,
  },
  {
    id: 'limestone_decomposition',
    type: 'decomposition',
    titleRu: 'Обжиг известняка',
    titleEn: 'Limestone calcination',
    descriptionRu: 'Термическое разложение CaCO₃ — основа производства извести.',
    descriptionEn: 'Thermal decomposition of CaCO₃ — the basis of lime production.',
    left: [sp(1, 'CaCO3', 'карбонат кальция', 'calcium carbonate', 's')],
    right: [
      sp(1, 'CaO', 'оксид кальция', 'calcium oxide', 's'),
      sp(1, 'CO2', 'углекислый газ', 'carbon dioxide', 'g', 'carbon_dioxide'),
    ],
    conditionsRu: '900–1000 °C',
    conditionsEn: '900–1000 °C',
    deltaH: 178.5,
    reversible: false,
  },
  {
    id: 'thermite',
    type: 'redox',
    titleRu: 'Термитная реакция',
    titleEn: 'Thermite reaction',
    descriptionRu: 'Алюмотермия: алюминий восстанавливает железо с выделением большого тепла.',
    descriptionEn: 'Aluminothermic reduction of iron releases a large amount of heat.',
    left: [
      sp(2, 'Al', 'алюминий', 'aluminium', 's'),
      sp(1, 'Fe2O3', 'оксид железа(III)', 'iron(III) oxide', 's'),
    ],
    right: [
      sp(1, 'Al2O3', 'оксид алюминия', 'aluminium oxide', 's'),
      sp(2, 'Fe', 'железо', 'iron', 'l'),
    ],
    conditionsRu: 'поджиг, ~2500 °C',
    conditionsEn: 'ignition, ~2500 °C',
    deltaH: -851.5,
    reversible: false,
  },
  {
    id: 'ethanol_combustion',
    type: 'combustion',
    titleRu: 'Горение этанола',
    titleEn: 'Ethanol combustion',
    descriptionRu: 'Экзотермическое окисление спирта до углекислого газа и воды.',
    descriptionEn: 'Exothermic oxidation of ethanol to carbon dioxide and water.',
    left: [
      sp(1, 'C2H6O', 'этанол', 'ethanol', 'l', 'ethanol'),
      sp(3, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    right: [
      sp(2, 'CO2', 'углекислый газ', 'carbon dioxide', 'g', 'carbon_dioxide'),
      sp(3, 'H2O', 'вода', 'water', 'g', 'water'),
    ],
    conditionsRu: 'пламя, избыток O₂',
    conditionsEn: 'flame, excess O₂',
    deltaH: -1367,
    reversible: false,
  },
  {
    id: 'hcl_synthesis',
    type: 'synthesis',
    titleRu: 'Синтез хлороводорода',
    titleEn: 'Hydrogen chloride synthesis',
    descriptionRu: 'Хлор и водород соединяются на свету; продукт дымит во влажном воздухе.',
    descriptionEn: 'Chlorine and hydrogen combine in light; the product fumes in moist air.',
    left: [
      sp(1, 'H2', 'водород', 'hydrogen', 'g', 'hydrogen'),
      sp(1, 'Cl2', 'хлор', 'chlorine', 'g', 'chlorine'),
    ],
    right: [sp(2, 'HCl', 'хлороводород', 'hydrogen chloride', 'g', 'hydrogen_chloride')],
    conditionsRu: 'свет или нагревание',
    conditionsEn: 'light or heating',
    deltaH: -184.6,
    reversible: false,
  },
  {
    id: 'co_oxidation',
    type: 'combustion',
    titleRu: 'Окисление угарного газа',
    titleEn: 'Carbon monoxide oxidation',
    descriptionRu: 'Дожигание CO; важно для очистки выхлопных газов и катализаторов.',
    descriptionEn: 'Afterburning CO; important in exhaust clean-up and catalysis.',
    left: [
      sp(2, 'CO', 'угарный газ', 'carbon monoxide', 'g', 'carbon_monoxide'),
      sp(1, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    right: [sp(2, 'CO2', 'углекислый газ', 'carbon dioxide', 'g', 'carbon_dioxide')],
    conditionsRu: 'катализатор, ~300 °C',
    conditionsEn: 'catalyst, ~300 °C',
    deltaH: -566,
    reversible: false,
  },
  {
    id: 'contact_process',
    type: 'reversible',
    titleRu: 'Контактный процесс (SO₂ → SO₃)',
    titleEn: 'Contact process (SO₂ → SO₃)',
    descriptionRu: 'Окисление сернистого газа — стадия получения серной кислоты.',
    descriptionEn: 'Oxidation of sulfur dioxide — a step in sulfuric acid production.',
    left: [
      sp(2, 'SO2', 'сернистый газ', 'sulfur dioxide', 'g', 'sulfur_dioxide'),
      sp(1, 'O2', 'кислород', 'oxygen', 'g', 'oxygen'),
    ],
    right: [sp(2, 'SO3', 'серный ангидрид', 'sulfur trioxide', 'g')],
    conditionsRu: 'V₂O₅, 450 °C, 1–2 атм',
    conditionsEn: 'V₂O₅, 450 °C, 1–2 atm',
    deltaH: -198,
    reversible: true,
  },
];

export const REACTION_TYPES: readonly ReactionType[] = [
  'combustion',
  'synthesis',
  'decomposition',
  'exchange',
  'redox',
  'electrolysis',
  'biological',
  'reversible',
  'custom',
];

/** Найти реакцию по id (с откатом на первую). */
export function findReaction(id: string): ReactionEntry {
  return REACTIONS.find((r) => r.id === id) ?? (REACTIONS[0] as ReactionEntry);
}

interface Fraction {
  n: bigint;
  d: bigint;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function fraction(n: bigint, d = 1n): Fraction {
  if (d === 0n) throw new Error('division by zero');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcdBigInt(n, d) || 1n;
  return { n: n / g, d: d / g };
}

const fSub = (a: Fraction, b: Fraction) => fraction(a.n * b.d - b.n * a.d, a.d * b.d);
const fMul = (a: Fraction, b: Fraction) => fraction(a.n * b.n, a.d * b.d);
const fDiv = (a: Fraction, b: Fraction) => fraction(a.n * b.d, a.d * b.n);
const fNeg = (a: Fraction) => fraction(-a.n, a.d);

function parseReactionSide(raw: string): ReactionSpecies[] | null {
  const parts = raw.split('+').map((part) => part.trim());
  if (!parts.length || parts.length > 8 || parts.some((part) => !part)) return null;
  const out: ReactionSpecies[] = [];
  for (const part of parts) {
    let formula = part;
    let state: SpeciesState = 'g';
    const stateMatch = /\((aq|g|l|s)\)$/i.exec(formula);
    if (stateMatch) {
      state = stateMatch[1]?.toLowerCase() as SpeciesState;
      formula = formula.slice(0, stateMatch.index).trim();
    }
    const coefficientMatch = /^\d+\s*(?=[A-Z])/.exec(formula);
    if (coefficientMatch) {
      if (Number.parseInt(coefficientMatch[0], 10) < 1) return null;
      formula = formula.slice(coefficientMatch[0].length).trim();
    }
    try {
      const parsed = parseFormula(formula);
      if (
        !Number.isSafeInteger(parsed.totalAtoms) ||
        parsed.totalAtoms > MAX_REACTION_FORMULA_ATOMS
      ) {
        return null;
      }
    } catch {
      return null;
    }
    out.push({
      formula,
      nameRu: formula,
      nameEn: formula,
      coefficient: 1,
      state,
    });
  }
  return out;
}

/**
 * Balance a user-provided equation with exact rational row reduction.
 * The products must be supplied by the user; this only derives stoichiometric
 * coefficients and does not predict which products a reaction will form.
 */
export function balanceReactionEquation(raw: string): ReactionBalanceResult {
  const input = raw.trim();
  const arrows = [...input.matchAll(/<=>|->|=>|→|⇌|⇄/g)];
  if (arrows.length !== 1) return { ok: false, error: 'arrow' };
  const arrow = arrows[0]?.[0] ?? '';
  const arrowIndex = arrows[0]?.index ?? -1;
  const left = parseReactionSide(input.slice(0, arrowIndex));
  const right = parseReactionSide(input.slice(arrowIndex + arrow.length));
  if (!left || !right) {
    const sides =
      input.slice(0, arrowIndex).trim() && input.slice(arrowIndex + arrow.length).trim();
    return { ok: false, error: sides ? 'formula' : 'species' };
  }

  const species = [...left, ...right];
  const atoms = new Map(species.map((s) => [s, parseFormula(s.formula).atoms] as const));
  const elements = [...new Set([...atoms.values()].flatMap((a) => Object.keys(a)))];
  const matrix = elements.map((el) =>
    species.map((s, i) => {
      const count = BigInt(atoms.get(s)?.[el] ?? 0);
      return fraction(i < left.length ? count : -count);
    }),
  );

  const pivotColumns: number[] = [];
  let pivotRow = 0;
  for (let col = 0; col < species.length && pivotRow < matrix.length; col++) {
    const found = matrix.findIndex((row, i) => i >= pivotRow && row[col]?.n !== 0n);
    if (found < 0) continue;
    [matrix[pivotRow], matrix[found]] = [
      matrix[found] as Fraction[],
      matrix[pivotRow] as Fraction[],
    ];
    const pivot = matrix[pivotRow]?.[col];
    if (!pivot) continue;
    matrix[pivotRow] = (matrix[pivotRow] as Fraction[]).map((v) => fDiv(v, pivot));
    for (let row = 0; row < matrix.length; row++) {
      if (row === pivotRow) continue;
      const factor = matrix[row]?.[col];
      if (!factor || factor.n === 0n) continue;
      matrix[row] = (matrix[row] as Fraction[]).map((v, j) =>
        fSub(v, fMul(factor, (matrix[pivotRow] as Fraction[])[j] as Fraction)),
      );
    }
    pivotColumns.push(col);
    pivotRow++;
  }

  const freeColumns = species.map((_, i) => i).filter((i) => !pivotColumns.includes(i));
  if (!freeColumns.length) return { ok: false, error: 'unbalanceable' };
  if (freeColumns.length !== 1) return { ok: false, error: 'ambiguous' };

  const freeColumn = freeColumns[0] as number;
  const solution = species.map(() => fraction(0n));
  solution[freeColumn] = fraction(1n);
  pivotColumns.forEach((col, row) => {
    solution[col] = fNeg((matrix[row] as Fraction[])[freeColumn] as Fraction);
  });
  if (solution.some((v) => v.n === 0n)) return { ok: false, error: 'unbalanceable' };
  if (solution.every((v) => v.n < 0n)) {
    for (let i = 0; i < solution.length; i++) solution[i] = fNeg(solution[i] as Fraction);
  }
  if (solution.some((v) => v.n < 0n)) return { ok: false, error: 'unbalanceable' };

  const lcm = solution.reduce((acc, v) => (acc * v.d) / gcdBigInt(acc, v.d), 1n);
  const coefficients = solution.map((v) => (v.n * lcm) / v.d);
  const divisor = coefficients.reduce((acc, v) => gcdBigInt(acc, v), 0n) || 1n;
  const reduced = coefficients.map((v) => v / divisor);
  if (reduced.some((v) => v > 1_000_000n)) return { ok: false, error: 'coefficient' };

  left.forEach((s, i) => {
    s.coefficient = Number(reduced[i]);
  });
  right.forEach((s, i) => {
    s.coefficient = Number(reduced[left.length + i]);
  });
  const reversible = arrow === '<=>' || arrow === '⇌' || arrow === '⇄';
  const formatSide = (side: ReactionSpecies[]) =>
    side
      .map(
        (s) =>
          `${s.coefficient > 1 ? `${s.coefficient} ` : ''}${s.formula}${s.state === 'g' ? '(g)' : `(${s.state})`}`,
      )
      .join(' + ');
  const equation = `${formatSide(left)} ${reversible ? '⇌' : '→'} ${formatSide(right)}`;
  return {
    ok: true,
    equation,
    reaction: {
      id: 'custom',
      type: 'custom',
      titleRu: 'Пользовательская реакция',
      titleEn: 'Custom reaction',
      descriptionRu: 'Коэффициенты уравнения рассчитаны по сохранению атомов.',
      descriptionEn: 'Equation coefficients balanced by conservation of atoms.',
      left,
      right,
      conditionsRu: 'Условия реакции не заданы.',
      conditionsEn: 'Reaction conditions not specified.',
      deltaH: null,
      reversible,
    },
  };
}

/** Атомный баланс уравнения (с учётом коэффициентов). */
export function reactionAtomCounts(r: ReactionEntry): {
  left: Record<string, number>;
  right: Record<string, number>;
} {
  const side = (list: ReactionSpecies[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const s of list) {
      const p = parseFormula(s.formula);
      for (const [el, n] of Object.entries(p.atoms)) out[el] = (out[el] ?? 0) + n * s.coefficient;
    }
    return out;
  };
  return { left: side(r.left), right: side(r.right) };
}

/** Сбалансирована ли реакция по атомам (тесты/валидатор данных). */
export function isReactionBalanced(r: ReactionEntry): boolean {
  const { left, right } = reactionAtomCounts(r);
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const k of keys) if ((left[k] ?? 0) !== (right[k] ?? 0)) return false;
  return true;
}

/** Цвета для мини-превью формулы (по элементам). */
export function formulaColors(
  formula: string,
  scheme: 'cpk' | 'pastel' | 'mono' = 'cpk',
): string[] {
  try {
    return parseFormula(formula).order.map((el) => elementColor(el, scheme));
  } catch {
    return ['#7c8b9a'];
  }
}
