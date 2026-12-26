/**
 * lib/chem/molecules — каталог веществ, кристаллических решёток и
 * автоматическая модель по формуле.
 *
 * Координаты молекул — в ångström (x вправо, y вверх, z на зрителя).
 * Водороды для органических скелетов расставляются детерминированно по
 * валентностям (autoHydrogens), поэтому каталог остаётся компактным и
 * проверяемым тестами (число атомов совпадает с формулой).
 */
import { parseFormula, type ParsedFormula } from './elements';
import { crystalModel } from './crystals';

export type MoleculeCategory = 'inorganic' | 'organic' | 'biomolecule' | 'crystal' | 'ion';

export interface MoleculeAtom {
  el: string;
  x: number;
  y: number;
  z: number;
  /** Формальный/ионный заряд для подписи (например, Na⁺ = +1). */
  charge?: number;
}

export interface MoleculeBond {
  a: number;
  b: number;
  order: 1 | 2 | 3;
  /** Ароматическая связь (для чередующихся двойных в кольце). */
  aromatic?: boolean;
}

export interface MoleculeEntry {
  id: string;
  formula: string;
  nameRu: string;
  nameEn: string;
  category: MoleculeCategory;
  descriptionRu: string;
  descriptionEn: string;
  atoms: MoleculeAtom[];
  bonds: MoleculeBond[];
  /** Кристаллическая решётка (показываем в каталоге как «кристалл»). */
  crystal?: boolean;
  /** Служебная модель для реакций (не в списке веществ). */
  hidden?: boolean;
  /** Формула не задана в каталоге — построена автоматически. */
  approximate?: boolean;
  parsed?: ParsedFormula;
}

export interface BuiltMolecule {
  atoms: MoleculeAtom[];
  bonds: MoleculeBond[];
}

type BondTuple = [number, number, (1 | 2 | 3)?, boolean?];
type AtomSeed = [el: string, x: number, y: number, z?: number];

const VALENCE: Readonly<Record<string, number>> = {
  B: 3,
  C: 4,
  N: 3,
  O: 2,
  P: 3,
  S: 2,
  Si: 4,
};

const H_LENGTH: Readonly<Record<string, number>> = {
  B: 1.19,
  C: 1.09,
  N: 1.01,
  O: 0.96,
  P: 1.42,
  S: 1.34,
  Si: 1.48,
};

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * Детерминированно достроить недостающие водороды по валентности.
 * Экспортируется для тестов и генератора произвольных формул.
 */
export function autoHydrogens(atomsIn: MoleculeAtom[], bondsIn: MoleculeBond[]): BuiltMolecule {
  const atoms = atomsIn.map((a) => ({ ...a }));
  const bonds = bondsIn.map((b) => ({ ...b }));
  const n = atoms.length;
  const sumOrder = new Array<number>(n).fill(0);
  for (const b of bonds) {
    sumOrder[b.a] = (sumOrder[b.a] ?? 0) + b.order;
    sumOrder[b.b] = (sumOrder[b.b] ?? 0) + b.order;
  }
  for (let i = 0; i < n; i++) {
    const a = atoms[i] as MoleculeAtom;
    const val = VALENCE[a.el];
    if (!val || a.el === 'H') continue;
    const free = val - (sumOrder[i] ?? 0);
    if (free <= 0 || free > 4) continue;
    // направления на существующих соседей
    let sx = 0;
    let sy = 0;
    let cnt = 0;
    for (const b of bonds) {
      const j = b.a === i ? b.b : b.b === i ? b.a : -1;
      if (j < 0) continue;
      const o = atoms[j] as MoleculeAtom;
      const dx = o.x - a.x;
      const dy = o.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      sx += dx / d;
      sy += dy / d;
      cnt++;
    }
    const base = cnt === 0 ? 0.6 : Math.atan2(-sy, -sx);
    const len = H_LENGTH[a.el] ?? 1.0;
    // углы: для 1–3 водородов веером вокруг противоположного биссектрисе луча
    const spread = free === 1 ? 0 : free === 2 ? 0.95 : 0.6 * (free - 1);
    for (let k = 0; k < free; k++) {
      const ang = base + (free === 1 ? 0 : -spread + (2 * spread * k) / (free - 1));
      // лёгкий выход из плоскости для объёмной модели
      const z =
        free === 1
          ? 0.22 * (i % 2 === 0 ? 1 : -1)
          : free === 2
            ? 0.36 * (k === 0 ? 1 : -1)
            : 0.3 * (k - 1);
      atoms.push({
        el: 'H',
        x: round3(a.x + Math.cos(ang) * len),
        y: round3(a.y + Math.sin(ang) * len),
        z: round3(a.z + z),
      });
      bonds.push({ a: i, b: atoms.length - 1, order: 1 });
    }
  }
  return { atoms, bonds };
}

interface MolOpts {
  autoH?: boolean;
  crystal?: boolean;
  hidden?: boolean;
  charges?: Record<number, number>;
}

function makeMolecule(
  id: string,
  formula: string,
  nameRu: string,
  nameEn: string,
  category: MoleculeCategory,
  descriptionRu: string,
  descriptionEn: string,
  atomSeeds: AtomSeed[],
  bondSeeds: BondTuple[],
  opts: MolOpts = {},
): MoleculeEntry {
  const atoms: MoleculeAtom[] = atomSeeds.map(([el, x, y, z = 0], idx) => {
    const atom: MoleculeAtom = { el, x, y, z };
    const ch = opts.charges?.[idx];
    if (ch) atom.charge = ch;
    return atom;
  });
  const bonds: MoleculeBond[] = bondSeeds.map(([a, b, order = 1, aromatic]) => {
    const bond: MoleculeBond = { a, b, order };
    if (aromatic) bond.aromatic = true;
    return bond;
  });
  const built = opts.autoH === false ? { atoms, bonds } : autoHydrogens(atoms, bonds);
  return {
    id,
    formula,
    nameRu,
    nameEn,
    category,
    descriptionRu,
    descriptionEn,
    atoms: built.atoms,
    bonds: built.bonds,
    ...(opts.crystal ? { crystal: true } : {}),
    ...(opts.hidden ? { hidden: true } : {}),
  };
}

/** Кольцо из n атомов углерода радиуса r в плоскости XY. */
function ring(n: number, r: number, startDeg = 30, z = 0): AtomSeed[] {
  const out: AtomSeed[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((startDeg + (360 * i) / n) * Math.PI) / 180;
    out.push(['C', round3(Math.cos(a) * r), round3(Math.sin(a) * r), z]);
  }
  return out;
}

/** Кольцо с чередующимися двойными связями. */
function aromaticRing(n: number): BondTuple[] {
  const out: BondTuple[] = [];
  for (let i = 0; i < n; i++) out.push([i, (i + 1) % n, i % 2 === 0 ? 2 : 1, true]);
  return out;
}

const inorganic: MoleculeEntry[] = [
  makeMolecule(
    'water',
    'H2O',
    'Вода',
    'Water',
    'inorganic',
    'Полярная молекула, угол H–O–H около 104,5°. Основа водных растворов и жизни.',
    'Polar bent molecule (H–O–H ≈ 104.5°); the basis of aqueous chemistry and life.',
    [
      ['O', 0, 0.12, 0],
      ['H', -0.757, -0.48, 0],
      ['H', 0.757, -0.48, 0],
    ],
    [
      [0, 1, 1],
      [0, 2, 1],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'hydrogen',
    'H2',
    'Водород',
    'Hydrogen',
    'inorganic',
    'Простейшая двухатомная молекула с одинарной ковалентной связью H–H.',
    'Simplest diatomic molecule with a single H–H covalent bond.',
    [
      ['H', -0.37, 0],
      ['H', 0.37, 0],
    ],
    [[0, 1, 1]],
    { autoH: false },
  ),
  makeMolecule(
    'oxygen',
    'O2',
    'Кислород',
    'Oxygen',
    'inorganic',
    'Двухатомный кислород с двойной связью O=O; парамагнитен в основном состоянии.',
    'Diatomic oxygen with an O=O double bond; paramagnetic in its ground state.',
    [
      ['O', -0.605, 0],
      ['O', 0.605, 0],
    ],
    [[0, 1, 2]],
    { autoH: false },
  ),
  makeMolecule(
    'nitrogen',
    'N2',
    'Азот',
    'Nitrogen',
    'inorganic',
    'Инертная молекула с прочной тройной связью N≡N (945 кДж/моль).',
    'Inert molecule with a very strong N≡N triple bond (945 kJ/mol).',
    [
      ['N', -0.55, 0],
      ['N', 0.55, 0],
    ],
    [[0, 1, 3]],
    { autoH: false },
  ),
  makeMolecule(
    'chlorine',
    'Cl2',
    'Хлор',
    'Chlorine',
    'inorganic',
    'Жёлто-зелёный газ, двухатомная молекула с одинарной связью Cl–Cl.',
    'Yellow-green gas; a diatomic molecule with a single Cl–Cl bond.',
    [
      ['Cl', -1.0, 0],
      ['Cl', 1.0, 0],
    ],
    [[0, 1, 1]],
    { autoH: false },
  ),
  makeMolecule(
    'hydrogen_chloride',
    'HCl',
    'Хлороводород',
    'Hydrogen chloride',
    'inorganic',
    'Полярная двухатомная молекула; в воде образует соляную кислоту.',
    'Polar diatomic molecule; dissolves in water to give hydrochloric acid.',
    [
      ['Cl', 0.38, 0],
      ['H', -0.9, 0],
    ],
    [[0, 1, 1]],
    { autoH: false, charges: { 0: -1, 1: 1 } },
  ),
  makeMolecule(
    'carbon_dioxide',
    'CO2',
    'Углекислый газ',
    'Carbon dioxide',
    'inorganic',
    'Линейная неполярная молекула O=C=O — продукт дыхания и горения.',
    'Linear non-polar O=C=O molecule — a product of respiration and combustion.',
    [
      ['C', 0, 0],
      ['O', -1.16, 0],
      ['O', 1.16, 0],
    ],
    [
      [0, 1, 2],
      [0, 2, 2],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'carbon_monoxide',
    'CO',
    'Угарный газ',
    'Carbon monoxide',
    'inorganic',
    'Токсичный газ с тройной связью C≡O и небольшой полярностью.',
    'Toxic gas with a C≡O triple bond and small dipole moment.',
    [
      ['C', -0.56, 0],
      ['O', 0.56, 0],
    ],
    [[0, 1, 3]],
    { autoH: false, charges: { 0: -1, 1: 1 } },
  ),
  makeMolecule(
    'methane',
    'CH4',
    'Метан',
    'Methane',
    'organic',
    'Простейший алкан; правильный тетраэдр с углом H–C–H ≈ 109,5°.',
    'Simplest alkane; a regular tetrahedron with H–C–H ≈ 109.5°.',
    [
      ['C', 0, 0, 0],
      ['H', 0.63, 0.63, 0.63],
      ['H', 0.63, -0.63, -0.63],
      ['H', -0.63, 0.63, -0.63],
      ['H', -0.63, -0.63, 0.63],
    ],
    [
      [0, 1, 1],
      [0, 2, 1],
      [0, 3, 1],
      [0, 4, 1],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'ammonia',
    'NH3',
    'Аммиак',
    'Ammonia',
    'inorganic',
    'Тригонально-пирамидальная полярная молекула с неподелённой парой у азота.',
    'Trigonal-pyramidal polar molecule with a lone pair on nitrogen.',
    [
      ['N', 0, 0.25, 0.1],
      ['H', 0.94, -0.22, 0.0],
      ['H', -0.47, -0.22, 0.81],
      ['H', -0.47, -0.22, -0.81],
    ],
    [
      [0, 1, 1],
      [0, 2, 1],
      [0, 3, 1],
    ],
    { autoH: false, charges: { 0: -1, 1: 1 } },
  ),
  makeMolecule(
    'sulfur_dioxide',
    'SO2',
    'Сернистый газ',
    'Sulfur dioxide',
    'inorganic',
    'Уголковая молекула с резонансными связями S–O и характерным запахом.',
    'Bent molecule with resonance S–O bonds and a pungent smell.',
    [
      ['S', 0, 0.25],
      ['O', -1.24, -0.35],
      ['O', 1.24, -0.35],
    ],
    [
      [0, 1, 2],
      [0, 2, 2],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'ozone',
    'O3',
    'Озон',
    'Ozone',
    'inorganic',
    'Уголковая аллотропная форма кислорода; сильный окислитель.',
    'Bent allotrope of oxygen; a strong oxidizer.',
    [
      ['O', 0, 0.45],
      ['O', -1.08, -0.2],
      ['O', 1.08, -0.2],
    ],
    [
      [0, 1, 2],
      [0, 2, 1],
    ],
    { autoH: false, charges: { 0: 1, 2: -1 } },
  ),
  makeMolecule(
    'hydrogen_peroxide',
    'H2O2',
    'Пероксид водорода',
    'Hydrogen peroxide',
    'inorganic',
    'Неполярная молекула с пероксидной связью O–O; антисептик и окислитель.',
    'Non-planar molecule with an O–O peroxide bond; antiseptic and oxidizer.',
    [
      ['O', -0.73, 0.05, 0.2],
      ['O', 0.73, 0.05, -0.2],
      ['H', -1.06, -0.85, 0.45],
      ['H', 1.06, -0.85, -0.45],
    ],
    [
      [0, 1, 1],
      [0, 2, 1],
      [1, 3, 1],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'hydrogen_sulfide',
    'H2S',
    'Сероводород',
    'Hydrogen sulfide',
    'inorganic',
    'Уголковая молекула, аналог воды; ядовитый газ с запахом тухлых яиц.',
    'Bent analogue of water; a toxic gas smelling of rotten eggs.',
    [
      ['S', 0, 0.2],
      ['H', -0.96, -0.6],
      ['H', 0.96, -0.6],
    ],
    [
      [0, 1, 1],
      [0, 2, 1],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'hydrogen_cyanide',
    'HCN',
    'Синильная кислота',
    'Hydrogen cyanide',
    'inorganic',
    'Линейная молекула H–C≡N; чрезвычайно ядовита.',
    'Linear H–C≡N molecule; extremely toxic.',
    [
      ['H', -1.6, 0],
      ['C', -0.53, 0],
      ['N', 0.63, 0],
    ],
    [
      [0, 1, 1],
      [1, 2, 3],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'sulfuric_acid',
    'H2SO4',
    'Серная кислота',
    'Sulfuric acid',
    'inorganic',
    'Сильная двухосновная кислота: два OH-лиганда и две связи S=O у серы.',
    'Strong diprotic acid: two OH ligands and two S=O bonds on sulfur.',
    [
      ['S', 0, 0, 0],
      ['O', 0, 1.43, 0],
      ['O', 0, -1.43, 0],
      ['O', 1.24, 0.62, 0.15],
      ['O', -1.24, 0.62, -0.15],
      ['H', 1.88, 1.15, 0.3],
      ['H', -1.88, 1.15, -0.3],
    ],
    [
      [0, 1, 2],
      [0, 2, 2],
      [0, 3, 1],
      [0, 4, 1],
      [3, 5, 1],
      [4, 6, 1],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'nitric_acid',
    'HNO3',
    'Азотная кислота',
    'Nitric acid',
    'inorganic',
    'Сильная одноосновная кислота; плоский нитратный фрагмент.',
    'Strong monoprotic acid with a planar nitrate group.',
    [
      ['N', 0, 0.1],
      ['O', 0, 1.31],
      ['O', 1.15, -0.5],
      ['O', -1.15, -0.5],
      ['H', -1.85, 0.12],
    ],
    [
      [0, 1, 2],
      [0, 2, 1],
      [0, 3, 1],
      [3, 4, 1],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'phosphoric_acid',
    'H3PO4',
    'Ортофосфорная кислота',
    'Phosphoric acid',
    'inorganic',
    'Трёхосновная кислота; тетраэдрический фосфатный центр.',
    'Triprotic acid with a tetrahedral phosphate centre.',
    [
      ['P', 0, 0, 0],
      ['O', 0, 1.48, 0],
      ['O', 1.2, -0.4, 0.55],
      ['O', -1.2, -0.4, 0.55],
      ['O', 0, -0.5, -1.35],
      ['H', 1.86, 0.12, 0.95],
      ['H', -1.86, 0.12, 0.95],
      ['H', 0, -0.1, -2.2],
    ],
    [
      [0, 1, 2],
      [0, 2, 1],
      [0, 3, 1],
      [0, 4, 1],
      [2, 5, 1],
      [3, 6, 1],
      [4, 7, 1],
    ],
    { autoH: false },
  ),
  makeMolecule(
    'sodium_hydroxide',
    'NaOH',
    'Гидроксид натрия',
    'Sodium hydroxide',
    'ion',
    'Сильная щёлочь; ионная пара Na⁺ и OH⁻ (модель упрощена до связи Na–O–H).',
    'Strong base; an ionic Na⁺/OH⁻ pair (model simplified to Na–O–H).',
    [
      ['Na', -1.05, 0],
      ['O', 0.55, 0],
      ['H', 1.5, 0.35],
    ],
    [
      [0, 1, 1],
      [1, 2, 1],
    ],
    { autoH: false, charges: { 0: 1, 1: -1 } },
  ),
  makeMolecule(
    'sodium_bicarbonate',
    'NaHCO3',
    'Пищевая сода',
    'Sodium bicarbonate',
    'ion',
    'Гидрокарбонат натрия; слабая щёлочь, выделяет CO₂ под действием кислот.',
    'Sodium hydrogen carbonate; a mild base releasing CO₂ with acids.',
    [
      ['Na', -2.0, -0.2],
      ['C', 0.45, 0.1],
      ['O', 0.1, 1.35],
      ['O', 0.2, -1.1],
      ['O', 1.75, 0.25],
      ['H', 2.15, 1.05],
    ],
    [
      [0, 3, 1],
      [1, 2, 2],
      [1, 3, 1],
      [1, 4, 1],
      [4, 5, 1],
    ],
    { autoH: false, charges: { 0: 1, 3: -1 } },
  ),
];

const organic: MoleculeEntry[] = [
  makeMolecule(
    'methanol',
    'CH4O',
    'Метанол',
    'Methanol',
    'organic',
    'Простейший спирт CH₃OH; ядовитая бесцветная жидкость.',
    'Simplest alcohol CH₃OH; a toxic colourless liquid.',
    [
      ['C', -0.55, 0, 0],
      ['O', 0.82, 0.26, 0.1],
    ],
    [[0, 1, 1]],
  ),
  makeMolecule(
    'ethanol',
    'C2H6O',
    'Этанол',
    'Ethanol',
    'organic',
    'Пищевой спирт C₂H₅OH; растворитель и топливо.',
    'Drinking alcohol C₂H₅OH; a solvent and fuel.',
    [
      ['C', -1.25, -0.3, 0],
      ['C', 0, 0.35, 0],
      ['O', 1.18, -0.35, 0.12],
    ],
    [
      [0, 1, 1],
      [1, 2, 1],
    ],
  ),
  makeMolecule(
    'formaldehyde',
    'CH2O',
    'Формальдегид',
    'Formaldehyde',
    'organic',
    'Простейший альдегид H₂C=O; водный раствор — формалин.',
    'Simplest aldehyde H₂C=O; its aqueous solution is formalin.',
    [
      ['C', -0.3, 0, 0],
      ['O', 0.9, 0, 0],
    ],
    [[0, 1, 2]],
  ),
  makeMolecule(
    'acetic_acid',
    'C2H4O2',
    'Уксусная кислота',
    'Acetic acid',
    'organic',
    'Слабая карбоновая кислота CH₃COOH; основа столового уксуса.',
    'Weak carboxylic acid CH₃COOH; the basis of table vinegar.',
    [
      ['C', -1.3, -0.25, 0],
      ['C', 0, 0.35, 0],
      ['O', 1.1, 0.75, 0],
      ['O', 0.18, -1.0, 0.05],
    ],
    [
      [0, 1, 1],
      [1, 2, 2],
      [1, 3, 1],
    ],
  ),
  makeMolecule(
    'acetone',
    'C3H6O',
    'Ацетон',
    'Acetone',
    'organic',
    'Простейший кетон (CH₃)₂C=O; полярный органический растворитель.',
    'Simplest ketone (CH₃)₂C=O; a polar organic solvent.',
    [
      ['C', -1.3, -0.25, 0],
      ['C', 0, 0.3, 0],
      ['C', 1.3, -0.25, 0],
      ['O', 0, 1.52, 0],
    ],
    [
      [0, 1, 1],
      [1, 2, 1],
      [1, 3, 2],
    ],
  ),
  makeMolecule(
    'ethylene',
    'C2H4',
    'Этилен',
    'Ethylene',
    'organic',
    'Простейший алкен H₂C=CH₂; газообразный регулятор созревания плодов.',
    'Simplest alkene H₂C=CH₂; a gaseous plant-ripening hormone.',
    [
      ['C', -0.66, 0, 0],
      ['C', 0.66, 0, 0],
    ],
    [[0, 1, 2]],
  ),
  makeMolecule(
    'acetylene',
    'C2H2',
    'Ацетилен',
    'Acetylene',
    'organic',
    'Простейший алкин HC≡CH; горит в кислороде с очень горячим пламенем.',
    'Simplest alkyne HC≡CH; burns in oxygen with a very hot flame.',
    [
      ['C', -0.6, 0, 0],
      ['C', 0.6, 0, 0],
    ],
    [[0, 1, 3]],
  ),
  makeMolecule(
    'propane',
    'C3H8',
    'Пропан',
    'Propane',
    'organic',
    'Алкан C₃H₈; сжиженный углеводородный газ для отопления и готовки.',
    'Alkane C₃H₈; a liquefied petroleum gas for heating and cooking.',
    [
      ['C', -1.25, -0.35, 0],
      ['C', 0, 0.35, 0],
      ['C', 1.25, -0.35, 0],
    ],
    [
      [0, 1, 1],
      [1, 2, 1],
    ],
  ),
  makeMolecule(
    'butane',
    'C4H10',
    'Бутан',
    'Butane',
    'organic',
    'Алкан C₄H₁₀; изомер н-бутан входит в состав сжиженного газа.',
    'Alkane C₄H₁₀; n-butane is a component of LPG.',
    [
      ['C', -1.9, -0.35, 0],
      ['C', -0.63, 0.35, 0],
      ['C', 0.63, -0.35, 0],
      ['C', 1.9, 0.35, 0],
    ],
    [
      [0, 1, 1],
      [1, 2, 1],
      [2, 3, 1],
    ],
  ),
  makeMolecule(
    'benzene',
    'C6H6',
    'Бензол',
    'Benzene',
    'organic',
    'Ароматическое кольцо C₆H₆; плоская молекула с делокализованными π-электронами.',
    'Aromatic C₆H₆ ring; a planar molecule with delocalized π electrons.',
    ring(6, 1.39, 30),
    aromaticRing(6),
  ),
  makeMolecule(
    'toluene',
    'C7H8',
    'Толуол',
    'Toluene',
    'organic',
    'Метилбензол C₆H₅CH₃; ароматический растворитель.',
    'Methylbenzene C₆H₅CH₃; an aromatic solvent.',
    [...ring(6, 1.39, 0), ['C', 2.9, 0, 0]],
    [...aromaticRing(6), [0, 6, 1]],
  ),
  makeMolecule(
    'phenol',
    'C6H6O',
    'Фенол',
    'Phenol',
    'organic',
    'Карболовая кислота C₆H₅OH; слабая кислота и антисептик.',
    'Carbolic acid C₆H₅OH; a weak acid and antiseptic.',
    [...ring(6, 1.39, 0), ['O', 2.75, 0, 0]],
    [...aromaticRing(6), [0, 6, 1]],
  ),
  makeMolecule(
    'cyclohexane',
    'C6H12',
    'Циклогексан',
    'Cyclohexane',
    'organic',
    'Насыщенный циклоалкан C₆H₁₂; конформация «кресло».',
    'Saturated cycloalkane C₆H₁₂; adopts a chair conformation.',
    ring(6, 1.45, 0),
    Array.from({ length: 6 }, (_, i) => [i, (i + 1) % 6, 1] as BondTuple),
  ),
  makeMolecule(
    'glycine',
    'C2H5NO2',
    'Глицин',
    'Glycine',
    'biomolecule',
    'Простейшая аминокислота NH₂–CH₂–COOH; строительный блок белков.',
    'Simplest amino acid NH₂–CH₂–COOH; a building block of proteins.',
    [
      ['N', -1.75, 0.2, 0],
      ['C', -0.5, 0.35, 0],
      ['C', 0.68, 0.35, 0],
      ['O', 1.48, 1.15, 0],
      ['O', 1.15, -0.72, 0.05],
    ],
    [
      [0, 1, 1],
      [1, 2, 1],
      [2, 3, 2],
      [2, 4, 1],
    ],
  ),
  makeMolecule(
    'urea',
    'CH4N2O',
    'Мочевина',
    'Urea',
    'biomolecule',
    'Карбамид CO(NH₂)₂; конечный продукт белкового обмена и азотное удобрение.',
    'Carbamide CO(NH₂)₂; an end product of protein metabolism and a fertiliser.',
    [
      ['C', 0, 0, 0],
      ['O', 0, 1.24, 0],
      ['N', -1.12, -0.68, 0],
      ['N', 1.12, -0.68, 0],
    ],
    [
      [0, 1, 2],
      [0, 2, 1],
      [0, 3, 1],
    ],
  ),
  makeMolecule(
    'glycerol',
    'C3H8O3',
    'Глицерин',
    'Glycerol',
    'biomolecule',
    'Трёхатомный спирт C₃H₅(OH)₃; входит в состав жиров и увлажняет кожи.',
    'Trihydric alcohol C₃H₅(OH)₃; a component of fats and a humectant.',
    [
      ['C', -1.35, -0.15, 0],
      ['C', 0, 0.42, 0],
      ['C', 1.35, -0.15, 0],
      ['O', -1.9, -1.25, 0.2],
      ['O', 0, 1.75, 0.15],
      ['O', 1.9, -1.25, -0.2],
    ],
    [
      [0, 1, 1],
      [1, 2, 1],
      [0, 3, 1],
      [1, 4, 1],
      [2, 5, 1],
    ],
  ),
  makeMolecule(
    'lactic_acid',
    'C3H6O3',
    'Молочная кислота',
    'Lactic acid',
    'biomolecule',
    '2-гидроксипропановая кислота; образуется при анаэробном гликолизе.',
    '2-hydroxypropanoic acid; produced by anaerobic glycolysis.',
    [
      ['C', -1.75, -0.35, 0],
      ['C', -0.5, 0.38, 0],
      ['O', -0.42, 1.8, 0],
      ['C', 0.78, -0.22, 0],
      ['O', 0.9, -1.62, 0],
      ['O', 1.92, 0.38, 0],
    ],
    [
      [0, 1, 1],
      [1, 2, 1],
      [1, 3, 1],
      [3, 4, 2],
      [3, 5, 1],
    ],
  ),
];

/** Глюкоза: шестичленное кольцо (5 C + O) с пятью OH-группами (α-D-пираноза). */
function glucoseEntry(): MoleculeEntry {
  const seeds: AtomSeed[] = [];
  const bonds: BondTuple[] = [];
  const R = 1.5;
  // 0..4 — углероды кольца, 5 — кислород кольца
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    seeds.push([i === 5 ? 'O' : 'C', round3(Math.cos(a) * R), round3(Math.sin(a) * R), 0]);
  }
  for (let i = 0; i < 6; i++) bonds.push([i, (i + 1) % 6, 1]);
  // OH при C0..C3
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 3) * i;
    seeds.push([
      'O',
      round3(Math.cos(a) * (R + 1.1)),
      round3(Math.sin(a) * (R + 1.1)),
      i % 2 ? 0.35 : -0.35,
    ]);
    bonds.push([i, seeds.length - 1, 1]);
  }
  // C4 (угол 240°) несёт группу CH2OH
  const a4 = (Math.PI / 3) * 4;
  const cx = Math.cos(a4) * (R + 1.15);
  const cy = Math.sin(a4) * (R + 1.15);
  seeds.push(['C', round3(cx), round3(cy), 0.2]);
  const c6 = seeds.length - 1;
  bonds.push([4, c6, 1]);
  seeds.push(['O', round3(cx - 0.55), round3(cy - 0.95), -0.25]);
  bonds.push([c6, seeds.length - 1, 1]);
  return makeMolecule(
    'glucose',
    'C6H12O6',
    'Глюкоза',
    'Glucose',
    'biomolecule',
    'Важнейший моносахарид C₆H₁₂O₆; основной источник энергии клеток.',
    'The key monosaccharide C₆H₁₂O₆; the main cellular energy source.',
    seeds,
    bonds,
  );
}
organic.push(glucoseEntry());

/** Кофеин: пуриновое ядро (6-членный + 5-членный цикл) с тремя метилами. */
function caffeineEntry(): MoleculeEntry {
  // 0 C5, 1 C4, 2 N3, 3 C2, 4 N1, 5 C6 — шестичленный цикл
  // 6 N7, 7 C8, 8 N9 — пятичленный цикл, сконденсированный по C4–C5
  const seeds: AtomSeed[] = [
    ['C', -0.2, 1.38, 0],
    ['C', 0.95, 0.72, 0],
    ['N', 0.95, -0.62, 0],
    ['C', -0.2, -1.28, 0],
    ['N', -1.35, -0.62, 0],
    ['C', -1.35, 0.72, 0],
    ['N', 0.95, 2.35, 0],
    ['C', 2.2, 1.9, 0.1],
    ['N', 2.05, 0.62, -0.1],
    ['O', -0.2, -2.55, 0],
    ['O', -2.1, 1.75, 0],
    ['C', -2.55, -1.2, 0.2],
    ['C', 1.95, -1.35, -0.2],
    ['C', 0.4, 3.45, 0.15],
  ];
  const bonds: BondTuple[] = [
    [0, 1, 2],
    [1, 2, 1],
    [2, 3, 1],
    [3, 4, 1],
    [4, 5, 1],
    [5, 0, 1],
    [0, 6, 1],
    [6, 7, 1],
    [7, 8, 2],
    [8, 1, 1],
    [3, 9, 2],
    [5, 10, 2],
    [4, 11, 1],
    [2, 12, 1],
    [6, 13, 1],
  ];
  return makeMolecule(
    'caffeine',
    'C8H10N4O2',
    'Кофеин',
    'Caffeine',
    'biomolecule',
    'Алкалоид пуринового ряда; стимулирует центральную нервную систему.',
    'A purine alkaloid that stimulates the central nervous system.',
    seeds,
    bonds,
  );
}
organic.push(caffeineEntry());

const crystalEntries: MoleculeEntry[] = [
  [
    'NaCl',
    'Хлорид натрия',
    'Sodium chloride',
    'Кубическая решётка каменной соли: чередующиеся ионы Na⁺ и Cl⁻.',
    'Rock-salt cubic lattice of alternating Na⁺ and Cl⁻ ions.',
  ],
  [
    'KCl',
    'Хлорид калия',
    'Potassium chloride',
    'Ионный кристалл типа NaCl; калийное удобрение и электролит.',
    'NaCl-type ionic crystal; a potassium fertiliser and electrolyte.',
  ],
  [
    'diamond',
    'Алмаз',
    'Diamond',
    'Атомная решётка углерода: каждый атом связан с четырьмя соседями по тетраэдру.',
    'Covalent carbon lattice: each atom is tetrahedrally bonded to four neighbours.',
  ],
  [
    'graphite',
    'Графит',
    'Graphite',
    'Слоистая гексагональная решётка углерода; слои связаны слабыми силами Ван-дер-Ваальса.',
    'Layered hexagonal carbon lattice held together by weak van der Waals forces.',
  ],
  [
    'quartz',
    'Кварц',
    'Quartz',
    'Каркасный силикат SiO₂ из сочленённых тетраэдров SiO₄.',
    'Framework silicate SiO₂ built from corner-sharing SiO₄ tetrahedra.',
  ],
  [
    'Cu',
    'Медь',
    'Copper',
    'Гранецентрированная кубическая металлическая решётка.',
    'Face-centred cubic metallic lattice.',
  ],
  [
    'Al',
    'Алюминий',
    'Aluminium',
    'ГЦК-металл: лёгкий, пластичный, с высокой тепло- и электропроводностью.',
    'FCC metal: light, ductile and highly conductive.',
  ],
  [
    'Au',
    'Золото',
    'Gold',
    'ГЦК-металл: благородный, ковкий, химически инертный.',
    'FCC metal: noble, malleable and chemically inert.',
  ],
  [
    'Fe',
    'Железо',
    'Iron',
    'Объёмноцентрированная кубическая решётка α-железа.',
    'Body-centred cubic lattice of alpha iron.',
  ],
].map(([kind, nameRu, nameEn, descriptionRu, descriptionEn]) => {
  const m = crystalModel(kind as string);
  if (!m) throw new Error(`crystal ${kind} missing`);
  const formula: Record<string, string> = {
    NaCl: 'NaCl',
    KCl: 'KCl',
    diamond: 'C',
    graphite: 'C',
    quartz: 'SiO2',
    Cu: 'Cu',
    Al: 'Al',
    Au: 'Au',
    Fe: 'Fe',
  };
  return {
    id:
      kind === 'diamond'
        ? 'diamond'
        : kind === 'graphite'
          ? 'graphite'
          : kind === 'quartz'
            ? 'quartz'
            : kind === 'NaCl'
              ? 'salt'
              : `metal_${kind.toLowerCase()}`,
    formula: formula[kind as string] ?? (kind as string),
    nameRu: nameRu as string,
    nameEn: nameEn as string,
    category: 'crystal' as const,
    descriptionRu: descriptionRu as string,
    descriptionEn: descriptionEn as string,
    atoms: m.atoms,
    bonds: m.bonds,
    crystal: true,
  };
});

/** Полный каталог веществ (молекулы, ионы, кристаллы). */
export const MOLECULES: MoleculeEntry[] = [...inorganic, ...organic, ...crystalEntries];

/** Только пользовательские (не скрытые) вещества для селектора. */
export const SUBSTANCES: MoleculeEntry[] = MOLECULES.filter((m) => !m.hidden);

const byId = new Map(MOLECULES.map((m) => [m.id, m]));

export function findMolecule(id: string): MoleculeEntry | undefined {
  return byId.get(id);
}

/** Поиск каталожной модели по точной формуле (C2H6O → этанол). */
export function findMoleculeByFormula(formula: string): MoleculeEntry | undefined {
  const key = formula.replace(/\s+/g, '');
  return SUBSTANCES.find((m) => m.formula === key);
}

/** Разбить формулу на удобный набор тяжёлых/лёгких атомов для generic-модели. */
const GENERIC_VALENCE: Readonly<Record<string, number>> = {
  H: 1,
  Li: 1,
  Na: 1,
  K: 1,
  Rb: 1,
  Cs: 1,
  Be: 2,
  Mg: 2,
  Ca: 2,
  Sr: 2,
  Ba: 2,
  B: 3,
  Al: 3,
  Ga: 3,
  In: 3,
  C: 4,
  Si: 4,
  Ge: 4,
  Sn: 4,
  Pb: 4,
  N: 3,
  P: 3,
  As: 3,
  O: 2,
  S: 2,
  Se: 2,
  Te: 2,
  F: 1,
  Cl: 1,
  Br: 1,
  I: 1,
  Zn: 2,
  Fe: 2,
  Cu: 2,
  Ag: 1,
};

/**
 * Автоматическая модель по разобранной формуле: детерминированная
 * цепочка/кольцо тяжёлых атомов с распределением водородов по валентностям.
 * Геометрия приблизительная — UI помечает её как «автомодель».
 */
export function buildGenericMolecule(parsed: ParsedFormula): BuiltMolecule {
  const heavy: string[] = [];
  for (const el of parsed.order) {
    if (el === 'H') continue;
    const n = parsed.atoms[el] ?? 0;
    for (let i = 0; i < n && heavy.length < 80; i++) heavy.push(el);
  }
  const hCount = parsed.atoms['H'] ?? 0;
  const atoms: MoleculeAtom[] = [];
  const bonds: MoleculeBond[] = [];
  const cap: number[] = [];

  // Одноэлементные кластеры (S8, P4, C60-фрагмент) — кольцо/сфера
  if (heavy.length > 1 && new Set(heavy).size === 1) {
    const n = heavy.length;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      const z = n > 12 ? Math.sin((2 * Math.PI * i) / Math.ceil(Math.sqrt(n))) * 0.9 : 0;
      atoms.push({
        el: heavy[0] as string,
        x: round3(Math.cos(a) * 1.35),
        y: round3(Math.sin(a) * 1.35),
        z: round3(z),
      });
      cap.push(GENERIC_VALENCE[heavy[0] as string] ?? 2);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      bonds.push({ a: i, b: j, order: 1 });
      cap[i] = (cap[i] ?? 0) - 1;
      cap[j] = (cap[j] ?? 0) - 1;
    }
  } else {
    // Зигзаг с переносом строк для длинных цепочек
    heavy.forEach((el, i) => {
      const col = i % 7;
      const row = Math.floor(i / 7);
      const x = col * 1.2 - Math.min(6, Math.max(0, heavy.length - 1)) * 0.6 + row * 0.35;
      const y = (i % 2 === 0 ? -0.42 : 0.42) + row * 1.25;
      atoms.push({ el, x: round3(x), y: round3(y), z: round3(((i % 3) - 1) * 0.22) });
      cap.push(GENERIC_VALENCE[el] ?? 2);
    });
    for (let i = 0; i + 1 < heavy.length; i++) {
      if ((cap[i] ?? 0) > 0 && (cap[i + 1] ?? 0) > 0) {
        bonds.push({ a: i, b: i + 1, order: 1 });
        cap[i] = (cap[i] ?? 0) - 1;
        cap[i + 1] = (cap[i + 1] ?? 0) - 1;
      }
    }
    // Ненасыщенность: пытаемся поднять кратность связей, пока есть запас валентности
    for (let round = 0; round < 2; round++) {
      for (let bi = 0; bi < bonds.length; bi++) {
        const b = bonds[bi] as MoleculeBond;
        if (b.order >= 3) continue;
        if ((cap[b.a] ?? 0) > 0 && (cap[b.b] ?? 0) > 0) {
          b.order = (b.order + 1) as 2 | 3;
          cap[b.a] = (cap[b.a] ?? 0) - 1;
          cap[b.b] = (cap[b.b] ?? 0) - 1;
        }
      }
    }
  }

  // Распределяем водороды по свободным валентностям
  let hLeft = hCount;
  const attachH = (host: number, atom: MoleculeAtom): void => {
    const a = (atom.x + 0.001) * 1.7 + atom.y * 0.3;
    const len = H_LENGTH[atom.el] ?? 1.0;
    const ang = Math.atan2(atoms[host]!.y - atom.y, atoms[host]!.x - atom.x) + Math.PI + a * 2.1;
    atoms.push({
      el: 'H',
      x: round3(atom.x + Math.cos(ang) * len),
      y: round3(atom.y + Math.sin(ang) * len),
      z: round3(atom.z + 0.28 * Math.sin(a * 3)),
    });
    bonds.push({ a: host, b: atoms.length - 1, order: 1 });
    cap[host] = (cap[host] ?? 0) - 1;
    hLeft--;
  };
  for (let i = 0; i < atoms.length && hLeft > 0; i++) {
    while ((cap[i] ?? 0) > 0 && hLeft > 0) attachH(i, atoms[i] as MoleculeAtom);
  }
  // Если валентностей не хватило (странная формула) — остаток H₂-фрагментами
  while (hLeft > 0) {
    const x = 2.6 + (hCount - hLeft) * 0.8;
    const i = atoms.length;
    atoms.push({ el: 'H', x: round3(x), y: 1.8 + (i % 2) * 0.1, z: 0 });
    hLeft--;
    if (hLeft > 0) {
      atoms.push({ el: 'H', x: round3(x + 0.74), y: 1.8 + (i % 2) * 0.1, z: 0 });
      bonds.push({ a: i, b: i + 1, order: 1 });
      hLeft--;
    }
  }
  return { atoms, bonds };
}

/** Готовая модель для отрисовки: каталог, точное совпадение формулы или автомодель. */
export interface ResolvedSubstance {
  entry: MoleculeEntry | null;
  formula: string;
  nameRu: string;
  nameEn: string;
  descriptionRu: string;
  descriptionEn: string;
  atoms: MoleculeAtom[];
  bonds: MoleculeBond[];
  parsed: ParsedFormula | null;
  approximate: boolean;
  error: 'empty' | 'syntax' | 'unknown-element' | null;
  errorToken?: string;
}

export function resolveSubstance(substanceId: string, customFormula = ''): ResolvedSubstance {
  if (substanceId !== 'custom') {
    const hit = findMolecule(substanceId) ?? findMolecule('water');
    const e = hit as MoleculeEntry;
    return {
      entry: e,
      formula: e.formula,
      nameRu: e.nameRu,
      nameEn: e.nameEn,
      descriptionRu: e.descriptionRu,
      descriptionEn: e.descriptionEn,
      atoms: e.atoms,
      bonds: e.bonds,
      parsed: e.parsed ?? null,
      approximate: e.approximate === true,
      error: null,
    };
  }
  const raw = customFormula.trim();
  try {
    const parsed = parseFormula(raw);
    const catalog = findMoleculeByFormula(raw);
    if (catalog) {
      return {
        entry: catalog,
        formula: catalog.formula,
        nameRu: catalog.nameRu,
        nameEn: catalog.nameEn,
        descriptionRu: catalog.descriptionRu,
        descriptionEn: catalog.descriptionEn,
        atoms: catalog.atoms,
        bonds: catalog.bonds,
        parsed,
        approximate: false,
        error: null,
      };
    }
    const m = buildGenericMolecule(parsed);
    return {
      entry: null,
      formula: raw,
      nameRu: `Формула ${raw}`,
      nameEn: `Formula ${raw}`,
      descriptionRu: `Автоматическая модель для ${raw}: ${m.atoms.length} атомов, ${m.bonds.length} связей, молярная масса ${parsed.molarMass.toFixed(3)} г/моль.`,
      descriptionEn: `Automatic model for ${raw}: ${m.atoms.length} atoms, ${m.bonds.length} bonds, molar mass ${parsed.molarMass.toFixed(3)} g/mol.`,
      atoms: m.atoms,
      bonds: m.bonds,
      parsed,
      approximate: true,
      error: null,
    };
  } catch (e) {
    const code =
      e instanceof Error && 'code' in e
        ? (e as { code: ResolvedSubstance['error'] }).code
        : 'syntax';
    const token = e instanceof Error ? e.message.split(': ')[1] : undefined;
    return {
      entry: null,
      formula: raw,
      nameRu: 'Неизвестная формула',
      nameEn: 'Unknown formula',
      descriptionRu: 'Введите формулу, например C6H12O6, Ca(OH)2 или Fe2O3.',
      descriptionEn: 'Enter a formula such as C6H12O6, Ca(OH)2 or Fe2O3.',
      atoms: [],
      bonds: [],
      parsed: null,
      approximate: false,
      error: code ?? 'syntax',
      errorToken: token,
    };
  }
}

/** Модель для произвольной формулы (реакции/3D-плитки): каталог или generic. */
export function formulaModel(formula: string): {
  atoms: MoleculeAtom[];
  bonds: MoleculeBond[];
  catalog: MoleculeEntry | null;
  parsed: ParsedFormula | null;
} | null {
  try {
    const parsed = parseFormula(formula);
    const catalog = findMoleculeByFormula(formula) ?? null;
    if (catalog) return { atoms: catalog.atoms, bonds: catalog.bonds, catalog, parsed };
    const m = buildGenericMolecule(parsed);
    return { atoms: m.atoms, bonds: m.bonds, catalog: null, parsed };
  } catch {
    return null;
  }
}

/** Габариты модели (для центрирования и масштаба). */
export function modelBounds(atoms: Pick<MoleculeAtom, 'x' | 'y' | 'z'>[]): {
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  spanX: number;
  spanY: number;
  spanZ: number;
} {
  if (!atoms.length) return { cx: 0, cy: 0, cz: 0, radius: 1, spanX: 1, spanY: 1, spanZ: 0 };
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity;
  for (const a of atoms) {
    x0 = Math.min(x0, a.x);
    x1 = Math.max(x1, a.x);
    y0 = Math.min(y0, a.y);
    y1 = Math.max(y1, a.y);
    z0 = Math.min(z0, a.z);
    z1 = Math.max(z1, a.z);
  }
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    cz = (z0 + z1) / 2;
  let radius = 0.5;
  for (const a of atoms) radius = Math.max(radius, Math.hypot(a.x - cx, a.y - cy, a.z - cz));
  return { cx, cy, cz, radius, spanX: x1 - x0, spanY: y1 - y0, spanZ: z1 - z0 };
}
