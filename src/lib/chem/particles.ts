/**
 * lib/chem/particles — Стандартная модель, составные адроны и граф взаимодействий.
 *
 * Каталог содержит все 17 фундаментальных частиц Стандартной модели
 * (6 кварков, 6 лептонов, 4 калибровочных бозона с учётом W⁺/W⁻, бозон Хиггса)
 * вместе с античастицами, а также ключевые составные адроны (барионы и мезоны).
 * Связи строятся детерминированно: взаимодействия (сильное, ЭМ, слабое, Хиггс),
 * состав (кварковый состав адронов) и каналы распада.
 */

export type ParticleGroup = 'quark' | 'lepton' | 'boson' | 'composite';
export type ParticleKind = 'fermion' | 'boson' | 'meson' | 'baryon';
export type ForceKind = 'strong' | 'electromagnetic' | 'weak' | 'higgs';
export type RelationKind = 'interaction' | 'composition' | 'decay';

export interface ParticleEntry {
  id: string;
  symbol: string;
  nameRu: string;
  nameEn: string;
  group: ParticleGroup;
  kind: ParticleKind;
  /** Поколение фермионов (1..3); у бозонов/адронов нет. */
  generation?: 1 | 2 | 3;
  /** Электрический заряд в единицах элементарного заряда e. */
  charge: number;
  /** Спин (в единицах ħ). */
  spin: number;
  /** Масса в МэВ/c² (для нейтрино — приближённая оценка сверху). */
  massMeV: number;
  /** Текстовая пометка массы (например, для нейтрино). */
  massNoteRu?: string;
  massNoteEn?: string;
  /** Барионное число (1/3 у кварков, 1 у барионов). */
  baryon: number;
  /** Лептонное число (1 у лептонов). */
  lepton: number;
  /** Есть ли цветовой заряд (кварки/глюон). */
  color: boolean;
  /** true для античастиц (скрываются переключателем «античастицы»). */
  antiparticle: boolean;
  /** Самоантичастица (фотон, глюон, Z, хиггс, π⁰). */
  selfConjugate?: boolean;
  /** id частицы, античастицей которой является данный узел. */
  antiparticleOf?: string;
  /** Кварковый состав адрона. */
  composition?: { id: string; count: number }[];
  descriptionRu: string;
  descriptionEn: string;
}

export interface ParticleDecay {
  from: string;
  to: string[];
  force: ForceKind;
  noteRu: string;
  noteEn: string;
}

export interface ParticleLink {
  /** Индекс ребра (для React key и подсветки). */
  id: string;
  from: string;
  to: string;
  relation: RelationKind;
  force?: ForceKind;
  /** Краткая подпись (например, «состав», «распад»). */
  noteRu?: string;
  noteEn?: string;
}

const ANTI = '\u0304'; // комбинируемая черта сверху
const antiSym = (s: string): string => `${s}${ANTI}`;

const quarkPairs: Array<{
  id: string;
  sym: string;
  ru: string;
  en: string;
  gen: 1 | 2 | 3;
  q: number;
  mass: number;
  descRu: string;
  descEn: string;
}> = [
  {
    id: 'u',
    sym: 'u',
    ru: 'верхний кварк',
    en: 'up quark',
    gen: 1,
    q: 2 / 3,
    mass: 2.16,
    descRu: 'Самый лёгкий кварк; входит в протон и нейтрон (uud и udd).',
    descEn: 'Lightest quark; a constituent of protons and neutrons (uud and udd).',
  },
  {
    id: 'd',
    sym: 'd',
    ru: 'нижний кварк',
    en: 'down quark',
    gen: 1,
    q: -1 / 3,
    mass: 4.67,
    descRu: 'Лёгкий кварк с зарядом −1/3 e; вместе с u образует нуклоны и пионы.',
    descEn: 'Light quark with charge −1/3 e; with u it forms nucleons and pions.',
  },
  {
    id: 'c',
    sym: 'c',
    ru: 'очарованный кварк',
    en: 'charm quark',
    gen: 2,
    q: 2 / 3,
    mass: 1270,
    descRu: 'Тяжёлый кварк второго поколения; входит в J/ψ и D-мезоны.',
    descEn: 'Second-generation heavy quark; constituent of J/ψ and D mesons.',
  },
  {
    id: 's',
    sym: 's',
    ru: 'странный кварк',
    en: 'strange quark',
    gen: 2,
    q: -1 / 3,
    mass: 93.4,
    descRu: 'Кварк второго поколения; носитель странности, входит в каоны и гипероны.',
    descEn: 'Second-generation quark carrying strangeness; found in kaons and hyperons.',
  },
  {
    id: 't',
    sym: 't',
    ru: 'истинный (top) кварк',
    en: 'top quark',
    gen: 3,
    q: 2 / 3,
    mass: 172760,
    descRu: 'Самый тяжёлый известный кварк; распадается почти сразу на W⁺ и b.',
    descEn: 'Heaviest known quark; decays almost immediately into W⁺ and b.',
  },
  {
    id: 'b',
    sym: 'b',
    ru: 'прелестный (bottom) кварк',
    en: 'bottom quark',
    gen: 3,
    q: -1 / 3,
    mass: 4180,
    descRu: 'Кварк третьего поколения; входит в Υ-мезоны и B-мезоны.',
    descEn: 'Third-generation quark; constituent of Υ and B mesons.',
  },
];

const quarkEntries: ParticleEntry[] = [];
for (const q of quarkPairs) {
  quarkEntries.push({
    id: q.id,
    symbol: q.sym,
    nameRu: q.ru,
    nameEn: q.en,
    group: 'quark',
    kind: 'fermion',
    generation: q.gen,
    charge: q.q,
    spin: 0.5,
    massMeV: q.mass,
    baryon: 1 / 3,
    lepton: 0,
    color: true,
    antiparticle: false,
    antiparticleOf: `${q.id}bar`,
    descriptionRu: q.descRu,
    descriptionEn: q.descEn,
  });
  quarkEntries.push({
    id: `${q.id}bar`,
    symbol: antiSym(q.sym),
    nameRu: `анти${q.ru}`,
    nameEn: `anti-${q.en}`,
    group: 'quark',
    kind: 'fermion',
    generation: q.gen,
    charge: -q.q,
    spin: 0.5,
    massMeV: q.mass,
    baryon: -1 / 3,
    lepton: 0,
    color: true,
    antiparticle: true,
    antiparticleOf: q.id,
    descriptionRu: `Античастица: заряд ${(-q.q).toPrecision(2)} e, барионное число −1/3.`,
    descriptionEn: `Antiparticle: charge ${(-q.q).toPrecision(2)} e, baryon number −1/3.`,
  });
}

const leptonEntries: ParticleEntry[] = [
  {
    id: 'e_minus',
    symbol: 'e⁻',
    nameRu: 'электрон',
    nameEn: 'electron',
    group: 'lepton',
    kind: 'fermion',
    generation: 1,
    charge: -1,
    spin: 0.5,
    massMeV: 0.51099895,
    baryon: 0,
    lepton: 1,
    color: false,
    antiparticle: false,
    antiparticleOf: 'e_plus',
    descriptionRu: 'Стабильная заряженная частица атомной оболочки; лёгкий лептон 1-го поколения.',
    descriptionEn:
      'Stable charged particle of the atomic shell; light lepton of the first generation.',
  },
  {
    id: 'e_plus',
    symbol: 'e⁺',
    nameRu: 'позитрон',
    nameEn: 'positron',
    group: 'lepton',
    kind: 'fermion',
    generation: 1,
    charge: 1,
    spin: 0.5,
    massMeV: 0.51099895,
    baryon: 0,
    lepton: -1,
    color: false,
    antiparticle: true,
    antiparticleOf: 'e_minus',
    descriptionRu: 'Античастица электрона; при аннигиляции с e⁻ рождает фотоны.',
    descriptionEn: 'Antiparticle of the electron; annihilates with e⁻ into photons.',
  },
  {
    id: 'mu_minus',
    symbol: 'μ⁻',
    nameRu: 'мюон',
    nameEn: 'muon',
    group: 'lepton',
    kind: 'fermion',
    generation: 2,
    charge: -1,
    spin: 0.5,
    massMeV: 105.6583755,
    baryon: 0,
    lepton: 1,
    color: false,
    antiparticle: false,
    antiparticleOf: 'mu_plus',
    descriptionRu: 'Заряженный лептон 2-го поколения, в ~207 раз тяжелее электрона.',
    descriptionEn: 'Charged second-generation lepton, about 207 times heavier than the electron.',
  },
  {
    id: 'mu_plus',
    symbol: 'μ⁺',
    nameRu: 'антимюон',
    nameEn: 'antimuon',
    group: 'lepton',
    kind: 'fermion',
    generation: 2,
    charge: 1,
    spin: 0.5,
    massMeV: 105.6583755,
    baryon: 0,
    lepton: -1,
    color: false,
    antiparticle: true,
    antiparticleOf: 'mu_minus',
    descriptionRu: 'Античастица мюона; положительно заряженный лептон 2-го поколения.',
    descriptionEn: 'Antiparticle of the muon; positively charged second-generation lepton.',
  },
  {
    id: 'tau_minus',
    symbol: 'τ⁻',
    nameRu: 'тау-лептон',
    nameEn: 'tau lepton',
    group: 'lepton',
    kind: 'fermion',
    generation: 3,
    charge: -1,
    spin: 0.5,
    massMeV: 1776.86,
    baryon: 0,
    lepton: 1,
    color: false,
    antiparticle: false,
    antiparticleOf: 'tau_plus',
    descriptionRu: 'Самый тяжёлый заряженный лептон (3-е поколение), живёт ~2,9·10⁻¹³ с.',
    descriptionEn: 'Heaviest charged lepton (third generation), lifetime about 2.9×10⁻¹³ s.',
  },
  {
    id: 'tau_plus',
    symbol: 'τ⁺',
    nameRu: 'антитау-лептон',
    nameEn: 'antitau',
    group: 'lepton',
    kind: 'fermion',
    generation: 3,
    charge: 1,
    spin: 0.5,
    massMeV: 1776.86,
    baryon: 0,
    lepton: -1,
    color: false,
    antiparticle: true,
    antiparticleOf: 'tau_minus',
    descriptionRu: 'Античастица тау-лептона; распадается на лептоны и адроны.',
    descriptionEn: 'Antiparticle of the tau lepton; decays into leptons and hadrons.',
  },
  {
    id: 'nu_e',
    symbol: 'νₑ',
    nameRu: 'электронное нейтрино',
    nameEn: 'electron neutrino',
    group: 'lepton',
    kind: 'fermion',
    generation: 1,
    charge: 0,
    spin: 0.5,
    massMeV: 0.0000022,
    massNoteRu: '< 0,8 эВ',
    massNoteEn: '< 0.8 eV',
    baryon: 0,
    lepton: 1,
    color: false,
    antiparticle: false,
    antiparticleOf: 'anti_nu_e',
    descriptionRu: 'Нейтральный лептон 1-го поколения; рождается в бета-распаде и pp-цикле Солнца.',
    descriptionEn: 'Neutral first-generation lepton; produced in beta decay and solar fusion.',
  },
  {
    id: 'anti_nu_e',
    symbol: 'ν̄ₑ',
    nameRu: 'электронное антинейтрино',
    nameEn: 'electron antineutrino',
    group: 'lepton',
    kind: 'fermion',
    generation: 1,
    charge: 0,
    spin: 0.5,
    massMeV: 0.0000022,
    massNoteRu: '< 0,8 эВ',
    massNoteEn: '< 0.8 eV',
    baryon: 0,
    lepton: -1,
    color: false,
    antiparticle: true,
    antiparticleOf: 'nu_e',
    descriptionRu: 'Античастица электронного нейтрино; вылетает при β⁻-распаде нейтрона.',
    descriptionEn: 'Antiparticle of the electron neutrino; emitted in neutron β⁻ decay.',
  },
  {
    id: 'nu_mu',
    symbol: 'ν_μ',
    nameRu: 'мюонное нейтрино',
    nameEn: 'muon neutrino',
    group: 'lepton',
    kind: 'fermion',
    generation: 2,
    charge: 0,
    spin: 0.5,
    massMeV: 0.00017,
    massNoteRu: '< 0,17 МэВ',
    massNoteEn: '< 0.17 MeV',
    baryon: 0,
    lepton: 1,
    color: false,
    antiparticle: false,
    antiparticleOf: 'anti_nu_mu',
    descriptionRu: 'Нейтральный лептон 2-го поколения; сопровождает мюон в слабых распадах.',
    descriptionEn: 'Neutral second-generation lepton; accompanies the muon in weak decays.',
  },
  {
    id: 'anti_nu_mu',
    symbol: 'ν̄_μ',
    nameRu: 'мюонное антинейтрино',
    nameEn: 'muon antineutrino',
    group: 'lepton',
    kind: 'fermion',
    generation: 2,
    charge: 0,
    spin: 0.5,
    massMeV: 0.00017,
    massNoteRu: '< 0,17 МэВ',
    massNoteEn: '< 0.17 MeV',
    baryon: 0,
    lepton: -1,
    color: false,
    antiparticle: true,
    antiparticleOf: 'nu_mu',
    descriptionRu: 'Античастица мюонного нейтрино; участвует в обратном бета-распаде.',
    descriptionEn: 'Antiparticle of the muon neutrino; involved in inverse beta decay.',
  },
  {
    id: 'nu_tau',
    symbol: 'ν_τ',
    nameRu: 'тау-нейтрино',
    nameEn: 'tau neutrino',
    group: 'lepton',
    kind: 'fermion',
    generation: 3,
    charge: 0,
    spin: 0.5,
    massMeV: 0.0182,
    massNoteRu: '< 18,2 МэВ',
    massNoteEn: '< 18.2 MeV',
    baryon: 0,
    lepton: 1,
    color: false,
    antiparticle: false,
    antiparticleOf: 'anti_nu_tau',
    descriptionRu: 'Нейтральный лептон 3-го поколения; сопровождает τ-лептон.',
    descriptionEn: 'Neutral third-generation lepton; accompanies the tau lepton.',
  },
  {
    id: 'anti_nu_tau',
    symbol: 'ν̄_τ',
    nameRu: 'тау-антинейтрино',
    nameEn: 'tau antineutrino',
    group: 'lepton',
    kind: 'fermion',
    generation: 3,
    charge: 0,
    spin: 0.5,
    massMeV: 0.0182,
    massNoteRu: '< 18,2 МэВ',
    massNoteEn: '< 18.2 MeV',
    baryon: 0,
    lepton: -1,
    color: false,
    antiparticle: true,
    antiparticleOf: 'nu_tau',
    descriptionRu: 'Античастица тау-нейтрино; рождается в распадах τ⁺ и тяжёлых мезонов.',
    descriptionEn: 'Antiparticle of the tau neutrino; produced in τ⁺ and heavy-meson decays.',
  },
];

const bosonEntries: ParticleEntry[] = [
  {
    id: 'gamma',
    symbol: 'γ',
    nameRu: 'фотон',
    nameEn: 'photon',
    group: 'boson',
    kind: 'boson',
    charge: 0,
    spin: 1,
    massMeV: 0,
    baryon: 0,
    lepton: 0,
    color: false,
    antiparticle: false,
    selfConjugate: true,
    descriptionRu:
      'Квант электромагнитного поля; переносчик электромагнитного взаимодействия. Безмассовый.',
    descriptionEn: 'Quantum of the electromagnetic field; massless carrier of electromagnetism.',
  },
  {
    id: 'gluon',
    symbol: 'g',
    nameRu: 'глюон',
    nameEn: 'gluon',
    group: 'boson',
    kind: 'boson',
    charge: 0,
    spin: 1,
    massMeV: 0,
    baryon: 0,
    lepton: 0,
    color: true,
    antiparticle: false,
    selfConjugate: true,
    descriptionRu:
      'Переносчик сильного взаимодействия; несёт цветовой заряд и взаимодействует сам с собой.',
    descriptionEn: 'Carrier of the strong force; carries colour charge and self-interacts.',
  },
  {
    id: 'Z',
    symbol: 'Z⁰',
    nameRu: 'Z-бозон',
    nameEn: 'Z boson',
    group: 'boson',
    kind: 'boson',
    charge: 0,
    spin: 1,
    massMeV: 91187.6,
    baryon: 0,
    lepton: 0,
    color: false,
    antiparticle: false,
    selfConjugate: true,
    descriptionRu: 'Нейтральный переносчик слабого взаимодействия (нейтральные токи).',
    descriptionEn: 'Neutral carrier of the weak interaction (neutral currents).',
  },
  {
    id: 'W_plus',
    symbol: 'W⁺',
    nameRu: 'W⁺-бозон',
    nameEn: 'W⁺ boson',
    group: 'boson',
    kind: 'boson',
    charge: 1,
    spin: 1,
    massMeV: 80369.2,
    baryon: 0,
    lepton: 0,
    color: false,
    antiparticle: false,
    antiparticleOf: 'W_minus',
    descriptionRu:
      'Заряженный переносчик слабого взаимодействия; меняет аромат кварков и лептонов.',
    descriptionEn: 'Charged weak-force carrier; changes quark and lepton flavour.',
  },
  {
    id: 'W_minus',
    symbol: 'W⁻',
    nameRu: 'W⁻-бозон',
    nameEn: 'W⁻ boson',
    group: 'boson',
    kind: 'boson',
    charge: -1,
    spin: 1,
    massMeV: 80369.2,
    baryon: 0,
    lepton: 0,
    color: false,
    antiparticle: true,
    antiparticleOf: 'W_plus',
    descriptionRu: 'Античастица W⁺; участвует в β⁻-распаде и слабых распадах адронов.',
    descriptionEn: 'Antiparticle of W⁺; involved in β⁻ decay and weak hadron decays.',
  },
  {
    id: 'higgs',
    symbol: 'H',
    nameRu: 'бозон Хиггса',
    nameEn: 'Higgs boson',
    group: 'boson',
    kind: 'boson',
    charge: 0,
    spin: 0,
    massMeV: 125250,
    baryon: 0,
    lepton: 0,
    color: false,
    antiparticle: false,
    selfConjugate: true,
    descriptionRu:
      'Квант поля Хиггса; механизм спонтанного нарушения симметрии даёт массу частицам.',
    descriptionEn:
      'Quantum of the Higgs field; its spontaneous symmetry breaking gives particles mass.',
  },
];

export const FUNDAMENTAL_PARTICLES: ParticleEntry[] = [
  ...quarkEntries,
  ...leptonEntries,
  ...bosonEntries,
];

type CompSeed = [
  id: string,
  symbol: string,
  ru: string,
  en: string,
  kind: 'meson' | 'baryon',
  charge: number,
  spin: number,
  mass: number,
  comp: Array<[string, number]>,
  descRu: string,
  descEn: string,
  opts?: { anti?: boolean; antiOf?: string; self?: boolean },
];

const compSeeds: CompSeed[] = [
  [
    'p',
    'p',
    'протон',
    'proton',
    'baryon',
    1,
    0.5,
    938.272088,
    [
      ['u', 2],
      ['d', 1],
    ],
    'Стабильный барион uud; ядро атома водорода. Масса 938,272 МэВ.',
    'Stable uud baryon; the hydrogen nucleus, mass 938.272 MeV.',
  ],
  [
    'pbar',
    'p̄',
    'антипротон',
    'antiproton',
    'baryon',
    -1,
    0.5,
    938.272088,
    [
      ['ubar', 2],
      ['dbar', 1],
    ],
    'Античастица протона (ūūd̄); при аннигиляции с протоном рождает пионы.',
    'Antiproton (ūūd̄); annihilates with a proton into pions.',
    { anti: true, antiOf: 'p' },
  ],
  [
    'n',
    'n',
    'нейтрон',
    'neutron',
    'baryon',
    0,
    0.5,
    939.56542,
    [
      ['u', 1],
      ['d', 2],
    ],
    'Нейтральный барион udd; в свободном состоянии распадается за ~880 с.',
    'Neutral udd baryon; free neutrons decay in about 880 s.',
  ],
  [
    'nbar',
    'n̄',
    'антинейтрон',
    'antineutron',
    'baryon',
    0,
    0.5,
    939.56542,
    [
      ['ubar', 1],
      ['dbar', 2],
    ],
    'Античастица нейтрона (ūd̄d̄).',
    'Antiparticle of the neutron (ūd̄d̄).',
    { anti: true, antiOf: 'n' },
  ],
  [
    'pi_plus',
    'π⁺',
    'π⁺-мезон',
    'π⁺ pion',
    'meson',
    1,
    0,
    139.57039,
    [
      ['u', 1],
      ['dbar', 1],
    ],
    'Заряженный пион (u d̄) — самый лёгкий адрон; переносчик остаточного сильного взаимодействия.',
    'Charged pion (u d̄), the lightest hadron; carrier of residual strong force.',
  ],
  [
    'pi_minus',
    'π⁻',
    'π⁻-мезон',
    'π⁻ pion',
    'meson',
    -1,
    0,
    139.57039,
    [
      ['ubar', 1],
      ['d', 1],
    ],
    'Античастица π⁺ (ū d); распадается на μ⁻ и антинейтрино.',
    'Antiparticle of π⁺ (ū d); decays into μ⁻ and an antineutrino.',
    { anti: true, antiOf: 'pi_plus' },
  ],
  [
    'pi_0',
    'π⁰',
    'π⁰-мезон',
    'π⁰ pion',
    'meson',
    0,
    0,
    134.9768,
    [
      ['u', 1],
      ['ubar', 1],
    ],
    'Нейтральный пион — квантовая суперпозиция (uū − dd̄)/√2; быстро распадается на два фотона.',
    'Neutral pion, a (uū − dd̄)/√2 superposition; decays quickly into two photons.',
    { self: true },
  ],
  [
    'K_plus',
    'K⁺',
    'K⁺-каон',
    'K⁺ kaon',
    'meson',
    1,
    0,
    493.677,
    [
      ['u', 1],
      ['sbar', 1],
    ],
    'Заряженный каон (u s̄) со странностью +1; живёт ~1,24·10⁻⁸ с.',
    'Charged kaon (u s̄) with strangeness +1; lifetime about 1.24×10⁻⁸ s.',
  ],
  [
    'K_minus',
    'K⁻',
    'K⁻-каон',
    'K⁻ kaon',
    'meson',
    -1,
    0,
    493.677,
    [
      ['ubar', 1],
      ['s', 1],
    ],
    'Античастица K⁺ (ū s) со странностью −1.',
    'Antiparticle of K⁺ (ū s) with strangeness −1.',
    { anti: true, antiOf: 'K_plus' },
  ],
  [
    'K_0',
    'K⁰',
    'K⁰-мезон',
    'K⁰ kaon',
    'meson',
    0,
    0,
    497.611,
    [
      ['d', 1],
      ['sbar', 1],
    ],
    'Нейтральный каон (d s̄); осциллирует с анти-K⁰ и нарушает CP-симметрию.',
    'Neutral kaon (d s̄); oscillates with anti-K⁰ and exhibits CP violation.',
  ],
  [
    'lambda',
    'Λ',
    'Λ-гиперон',
    'Λ baryon',
    'baryon',
    0,
    0.5,
    1115.683,
    [
      ['u', 1],
      ['d', 1],
      ['s', 1],
    ],
    'Нейтральный гиперон uds со странностью −1; распадается на p + π⁻ или n + π⁰.',
    'Neutral uds hyperon with strangeness −1; decays into p + π⁻ or n + π⁰.',
  ],
  [
    'sigma_plus',
    'Σ⁺',
    'Σ⁺-гиперон',
    'Σ⁺ baryon',
    'baryon',
    1,
    0.5,
    1189.37,
    [
      ['u', 2],
      ['s', 1],
    ],
    'Заряженный гиперон uus; распадается на протон и нейтральный пион.',
    'Charged uus hyperon; decays into a proton and a neutral pion.',
  ],
  [
    'sigma_minus',
    'Σ⁻',
    'Σ⁻-гиперон',
    'Σ⁻ baryon',
    'baryon',
    -1,
    0.5,
    1197.449,
    [
      ['d', 2],
      ['s', 1],
    ],
    'Заряженный гиперон dds; распадается на нейтрон и π⁻.',
    'Charged dds hyperon; decays into a neutron and π⁻.',
  ],
  [
    'xi_minus',
    'Ξ⁻',
    'Ξ⁻-гиперон',
    'Ξ⁻ baryon',
    'baryon',
    -1,
    0.5,
    1321.71,
    [
      ['d', 1],
      ['s', 2],
    ],
    'Каскадный гиперон dss; распадается на Λ и π⁻.',
    'Cascade dss hyperon; decays into Λ and π⁻.',
  ],
  [
    'omega_minus',
    'Ω⁻',
    'Ω⁻-гиперон',
    'Ω⁻ baryon',
    'baryon',
    -1,
    0.5,
    1672.45,
    [['s', 3]],
    'Трижды странный барион sss; открыт по предсказанию кварковой модели.',
    'Triply strange sss baryon; predicted by the quark model before discovery.',
  ],
  [
    'jpsi',
    'J/ψ',
    'J/ψ-мезон',
    'J/ψ meson',
    'meson',
    0,
    1,
    3096.9,
    [
      ['c', 1],
      ['cbar', 1],
    ],
    'Очаровоний (c c̄), связанное состояние чармония; распадается на лептонные пары и адроны.',
    'Charmonium (c c̄), a bound cc̄ state; decays into lepton pairs and hadrons.',
  ],
  [
    'upsilon',
    'Υ',
    'Υ-мезон',
    'Υ meson',
    'meson',
    0,
    1,
    9460.4,
    [
      ['b', 1],
      ['bbar', 1],
    ],
    'Боттомоний (b b̄); тяжёлое связанное состояние, открыто в 1977 году.',
    'Bottomonium (b b̄); a heavy bound state discovered in 1977.',
  ],
];

const compositeEntries: ParticleEntry[] = compSeeds.map(
  ([id, symbol, nameRu, nameEn, kind, charge, spin, massMeV, comp, descRu, descEn, opts]) => ({
    id,
    symbol,
    nameRu,
    nameEn,
    group: 'composite' as const,
    kind,
    charge,
    spin,
    massMeV,
    baryon: kind === 'baryon' ? (opts?.anti ? -1 : 1) : 0,
    lepton: 0,
    color: false,
    antiparticle: opts?.anti === true,
    ...(opts?.self ? { selfConjugate: true } : {}),
    ...(opts?.antiOf ? { antiparticleOf: opts.antiOf } : {}),
    composition: comp.map(([cid, count]) => ({ id: cid, count })),
    descriptionRu: descRu,
    descriptionEn: descEn,
  }),
);

/** Все частицы каталога: 30 фундаментальных (с античастицами) + 17 адронов. */
export const PARTICLES: ParticleEntry[] = [...FUNDAMENTAL_PARTICLES, ...compositeEntries];
const particleById = new Map(PARTICLES.map((p) => [p.id, p]));

export function findParticle(id: string): ParticleEntry | undefined {
  return particleById.get(id);
}

/** Каналы распада (для карточки частицы и пунктирных связей в графе). */
export const PARTICLE_DECAYS: ParticleDecay[] = [
  {
    from: 'n',
    to: ['p', 'e_minus', 'anti_nu_e'],
    force: 'weak',
    noteRu: 'β⁻-распад',
    noteEn: 'β⁻ decay',
  },
  {
    from: 'mu_minus',
    to: ['e_minus', 'anti_nu_e', 'nu_mu'],
    force: 'weak',
    noteRu: 'мюонный распад',
    noteEn: 'muon decay',
  },
  {
    from: 'tau_minus',
    to: ['e_minus', 'anti_nu_e', 'nu_tau'],
    force: 'weak',
    noteRu: 'τ⁻ → e⁻ ν̄ₑ ν_τ',
    noteEn: 'τ⁻ → e⁻ ν̄ₑ ν_τ',
  },
  {
    from: 'pi_plus',
    to: ['mu_plus', 'nu_mu'],
    force: 'weak',
    noteRu: 'π⁺ → μ⁺ ν_μ',
    noteEn: 'π⁺ → μ⁺ ν_μ',
  },
  {
    from: 'pi_minus',
    to: ['mu_minus', 'anti_nu_mu'],
    force: 'weak',
    noteRu: 'π⁻ → μ⁻ ν̄_μ',
    noteEn: 'π⁻ → μ⁻ ν̄_μ',
  },
  {
    from: 'K_plus',
    to: ['mu_plus', 'nu_mu'],
    force: 'weak',
    noteRu: 'K⁺ → μ⁺ ν_μ',
    noteEn: 'K⁺ → μ⁺ ν_μ',
  },
  { from: 'lambda', to: ['p', 'pi_minus'], force: 'weak', noteRu: 'Λ → p π⁻', noteEn: 'Λ → p π⁻' },
  {
    from: 'sigma_plus',
    to: ['p', 'pi_0'],
    force: 'strong',
    noteRu: 'Σ⁺ → p π⁰ (сильное)',
    noteEn: 'Σ⁺ → p π⁰ (strong)',
  },
  {
    from: 'xi_minus',
    to: ['lambda', 'pi_minus'],
    force: 'weak',
    noteRu: 'Ξ⁻ → Λ π⁻',
    noteEn: 'Ξ⁻ → Λ π⁻',
  },
  {
    from: 'omega_minus',
    to: ['lambda', 'K_minus'],
    force: 'weak',
    noteRu: 'Ω⁻ → Λ K⁻',
    noteEn: 'Ω⁻ → Λ K⁻',
  },
  {
    from: 'jpsi',
    to: ['mu_plus', 'mu_minus'],
    force: 'electromagnetic',
    noteRu: 'J/ψ → μ⁺ μ⁻',
    noteEn: 'J/ψ → μ⁺ μ⁻',
  },
  {
    from: 'upsilon',
    to: ['tau_plus', 'tau_minus'],
    force: 'strong',
    noteRu: 'Υ → τ⁺ τ⁻',
    noteEn: 'Υ → τ⁺ τ⁻',
  },
  {
    from: 'W_plus',
    to: ['e_plus', 'nu_e'],
    force: 'weak',
    noteRu: 'W⁺ → e⁺ νₑ',
    noteEn: 'W⁺ → e⁺ νₑ',
  },
  {
    from: 'W_minus',
    to: ['e_minus', 'anti_nu_e'],
    force: 'weak',
    noteRu: 'W⁻ → e⁻ ν̄ₑ',
    noteEn: 'W⁻ → e⁻ ν̄ₑ',
  },
  {
    from: 'Z',
    to: ['e_plus', 'e_minus', 'nu_e', 'anti_nu_e'],
    force: 'weak',
    noteRu: 'Z → e⁺ e⁻ / ν ν̄',
    noteEn: 'Z → e⁺ e⁻ / ν ν̄',
  },
  {
    from: 'higgs',
    to: ['W_plus', 'W_minus', 'b', 'bbar', 'tau_plus', 'tau_minus'],
    force: 'higgs',
    noteRu: 'H → W⁺W⁻, bb̄, τ⁺τ⁻',
    noteEn: 'H → W⁺W⁻, bb̄, τ⁺τ⁻',
  },
  { from: 't', to: ['W_plus', 'b'], force: 'weak', noteRu: 't → W⁺ b', noteEn: 't → W⁺ b' },
];

function buildParticleLinks(): ParticleLink[] {
  const links: ParticleLink[] = [];
  const seen = new Set<string>();
  const add = (
    from: string,
    to: string,
    relation: RelationKind,
    force: ForceKind,
    noteRu?: string,
    noteEn?: string,
  ): void => {
    if (from === to || !particleById.has(from) || !particleById.has(to)) return;
    const key = `${relation}|${force}|${from}|${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({
      id: `${relation}:${force}:${from}>${to}`,
      from,
      to,
      relation,
      force,
      ...(noteRu ? { noteRu } : {}),
      ...(noteEn ? { noteEn } : {}),
    });
  };

  // Электромагнитное: фотон ↔ все электрически заряженные частицы (включая адроны)
  for (const p of PARTICLES) {
    if (p.charge !== 0)
      add('gamma', p.id, 'interaction', 'electromagnetic', 'электромагнитное', 'electromagnetic');
  }
  // Сильное: глюон ↔ кварки и антикварки (цветовой заряд)
  for (const p of PARTICLES) {
    if (p.group === 'quark' && p.color)
      add('gluon', p.id, 'interaction', 'strong', 'сильное (цвет)', 'strong (colour)');
  }
  // Слабое: W⁺, W⁻, Z ↔ все фундаментальные фермионы
  for (const boson of ['W_plus', 'W_minus', 'Z']) {
    for (const p of PARTICLES) {
      if (p.kind === 'fermion') add(boson, p.id, 'interaction', 'weak', 'слабое', 'weak');
    }
  }
  // Хиггс ↔ массивные фундаментальные фермионы и тяжёлые бозоны W/Z
  for (const p of PARTICLES) {
    if (p.group === 'quark' || p.group === 'lepton')
      add('higgs', p.id, 'interaction', 'higgs', 'связь Хиггса', 'Higgs coupling');
    if (p.id === 'W_plus' || p.id === 'W_minus' || p.id === 'Z')
      add('higgs', p.id, 'interaction', 'higgs', 'связь Хиггса', 'Higgs coupling');
  }
  // Состав адронов: сильное связывание кварков
  for (const p of PARTICLES) {
    if (!p.composition) continue;
    for (const c of p.composition) {
      add(p.id, c.id, 'composition', 'strong', `состав ×${c.count}`, `composition ×${c.count}`);
    }
  }
  // Остаточное сильное между нуклонами
  add('p', 'n', 'interaction', 'strong', 'остаточное сильное', 'residual strong');
  add('pbar', 'nbar', 'interaction', 'strong', 'остаточное сильное', 'residual strong');
  // Распады
  for (const d of PARTICLE_DECAYS) {
    for (const to of d.to) add(d.from, to, 'decay', d.force, d.noteRu, d.noteEn);
  }
  return links;
}

export const PARTICLE_LINKS: ParticleLink[] = buildParticleLinks();

/** Отфильтровать частицы по группе и переключателю античастиц. */
export function filterParticles(
  group: 'all' | ParticleGroup,
  showAntiparticles: boolean,
): ParticleEntry[] {
  return PARTICLES.filter((p) => {
    if (group !== 'all' && p.group !== group) return false;
    if (!showAntiparticles && p.antiparticle) return false;
    return true;
  });
}

/** Связи между видимыми узлами с учётом активных взаимодействий. */
export function visibleParticleLinks(
  visible: Set<string>,
  activeForces: readonly ForceKind[],
): ParticleLink[] {
  const forces = new Set(activeForces);
  return PARTICLE_LINKS.filter(
    (l) => visible.has(l.from) && visible.has(l.to) && !!l.force && forces.has(l.force),
  );
}

/** Связи, инцидентные частице (для карточки подробностей). */
export function particleConnections(id: string): {
  interactions: { other: string; force: ForceKind }[];
  constituents: { id: string; count: number }[];
  decays: ParticleDecay[];
  incomingDecays: ParticleDecay[];
} {
  const interactions: { other: string; force: ForceKind }[] = [];
  for (const l of PARTICLE_LINKS) {
    if (l.relation !== 'interaction' || !l.force) continue;
    if (l.from === id) interactions.push({ other: l.to, force: l.force });
    else if (l.to === id) interactions.push({ other: l.from, force: l.force });
  }
  return {
    interactions,
    constituents: particleById.get(id)?.composition ?? [],
    decays: PARTICLE_DECAYS.filter((d) => d.from === id),
    incomingDecays: PARTICLE_DECAYS.filter((d) => d.to.includes(id)),
  };
}

const CHARGE_FRAC: ReadonlyArray<[number, string]> = [
  [2 / 3, '+2/3'],
  [-2 / 3, '−2/3'],
  [1 / 3, '+1/3'],
  [-1 / 3, '−1/3'],
];

export function formatCharge(q: number): string {
  if (Math.abs(q) < 1e-9) return '0';
  for (const [v, s] of CHARGE_FRAC) if (Math.abs(q - v) < 1e-9) return s;
  return q > 0 ? `+${q}` : `${q}`.replace('-', '−');
}

export function formatParticleMass(
  p: Pick<ParticleEntry, 'massMeV' | 'massNoteRu' | 'massNoteEn'>,
  lang: 'ru' | 'en',
): string {
  const note = lang === 'ru' ? p.massNoteRu : p.massNoteEn;
  const mev = lang === 'ru' ? 'МэВ/c²' : 'MeV/c²';
  const gev = lang === 'ru' ? 'ГэВ/c²' : 'GeV/c²';
  if (p.massMeV === 0) return `0 ${mev}`;
  if (note && p.massMeV < 1) return note;
  const num = (v: number) =>
    v.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 4 });
  if (p.massMeV >= 1000) return `${num(Math.round(p.massMeV / 10) / 100)} ${gev}`;
  return `${num(p.massMeV)} ${mev}`;
}

export function formatSpin(spin: number): string {
  return spin === 0.5 ? '1/2' : String(spin);
}

/* ------------------------- раскладки для сцен ------------------------- */

export const PARTICLE_VIEWBOX = { w: 1000, h: 640 } as const;

/**
 * Детерминированная 2D-раскладка видимых частиц.
 * Одна группа — центрированная сетка; несколько — секторы (кварки слева,
 * лептоны справа, бозоны в центре, адроны внизу).
 */
export function layoutParticles2d(list: ParticleEntry[]): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  const groups = new Set(list.map((p) => p.group));
  if (groups.size <= 1) {
    const only = list[0]?.group ?? 'quark';
    const cols = only === 'composite' ? 6 : only === 'boson' ? 3 : 4;
    const rows = Math.max(1, Math.ceil(list.length / cols));
    const gapX = only === 'composite' ? 150 : 180;
    const gapY = only === 'composite' ? 160 : 125;
    const x0 = (PARTICLE_VIEWBOX.w - (cols - 1) * gapX) / 2;
    const y0 = (PARTICLE_VIEWBOX.h - (rows - 1) * gapY) / 2 + 6;
    list.forEach((p, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      out.set(p.id, { x: x0 + c * gapX, y: y0 + r * gapY });
    });
    return out;
  }
  const sectors: Record<
    ParticleGroup,
    {
      cols: number;
      gapX: number;
      gapY: number;
      x0: number;
      y0: number;
      maxCols?: number;
      xSpan?: number;
    }
  > = {
    quark: { cols: 2, gapX: 140, gapY: 50, x0: 95, y0: 66 },
    lepton: { cols: 2, gapX: 140, gapY: 50, x0: 765, y0: 66 },
    boson: { cols: 2, gapX: 112, gapY: 72, x0: 444, y0: 124 },
    composite: { cols: 9, gapX: 104, gapY: 94, x0: 84, y0: 478, xSpan: 832 },
  };
  for (const g of ['quark', 'lepton', 'boson', 'composite'] as ParticleGroup[]) {
    const items = list.filter((p) => p.group === g);
    if (!items.length) continue;
    const s = sectors[g];
    const cols = Math.min(s.cols, items.length);
    const rows = Math.ceil(items.length / cols);
    items.forEach((p, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const gapX =
        g === 'composite' && cols < s.cols
          ? Math.min(s.gapX, (s.xSpan ?? 832) / Math.max(1, cols - 1))
          : s.gapX;
      const gapY = g === 'composite' && rows > 2 ? 56 : s.gapY;
      const x0 =
        g === 'composite' && cols < s.cols ? (PARTICLE_VIEWBOX.w - (cols - 1) * gapX) / 2 : s.x0;
      out.set(p.id, { x: x0 + c * gapX, y: s.y0 + r * gapY });
    });
  }
  return out;
}

/**
 * 3D-раскладка видимых частиц (x влево/вправо, y вверх, z на зрителя).
 * Одна группа — объёмная сетка; несколько — те же секторы, что и в 2D.
 */
export function layoutParticles3d(list: ParticleEntry[]): Map<string, [number, number, number]> {
  const out = new Map<string, [number, number, number]>();
  const groups = new Set(list.map((p) => p.group));
  if (groups.size <= 1) {
    const only = list[0]?.group ?? 'quark';
    const cols = only === 'composite' ? 6 : only === 'boson' ? 3 : 4;
    const rows = Math.max(1, Math.ceil(list.length / cols));
    const gapX = only === 'composite' ? 2.05 : 1.7;
    const gapY = only === 'composite' ? 1.65 : 1.5;
    const x0 = (-(cols - 1) * gapX) / 2;
    const y0 = ((rows - 1) * gapY) / 2;
    list.forEach((p, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      out.set(p.id, [x0 + c * gapX, y0 - r * gapY, ((c % 2) - 0.5) * 0.55 + ((r % 2) - 0.5) * 0.3]);
    });
    return out;
  }
  for (const g of ['quark', 'lepton', 'boson', 'composite'] as ParticleGroup[]) {
    const items = list.filter((p) => p.group === g);
    if (!items.length) continue;
    const maxCols = g === 'composite' ? 9 : g === 'boson' ? 2 : 2;
    const cols = Math.min(maxCols, items.length);
    items.forEach((p, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      if (g === 'quark')
        out.set(p.id, [
          -5.15 + c * 1.5,
          2.75 - r * 1.08,
          (c ? 0.55 : -0.55) + (r % 2 ? 0.25 : -0.25),
        ]);
      else if (g === 'lepton')
        out.set(p.id, [
          3.65 + c * 1.5,
          2.75 - r * 1.08,
          (c ? 0.55 : -0.55) + (r % 2 ? 0.25 : -0.25),
        ]);
      else if (g === 'boson') out.set(p.id, [-0.78 + c * 1.56, 2.1 - r * 1.35, c ? 0.45 : -0.45]);
      else {
        const gapX = cols > 1 ? Math.min(1.55, 12.2 / (cols - 1)) : 0;
        const x0 = (-(cols - 1) * gapX) / 2;
        out.set(p.id, [x0 + c * gapX, -3.65 - r * 1.3, -1.35 + (c % 3) * 0.7 + r * 0.5]);
      }
    });
  }
  return out;
}
