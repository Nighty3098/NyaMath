/**
 * lib/chem/types — сериализуемая конфигурация химического блока.
 *
 * Блок не участвует в расчётах и не пишет в scope: это визуальный регион
 * (2D SVG / 3D Three.js) для веществ, реакций и элементарных частиц.
 * Все поля конфигурации — простые JSON-значения, чтобы переживать
 * persist/localStorage, воркер пересчёта, live-sync и undo/redo.
 */

export const CHEM_SCENES = ['substance', 'reaction', 'particles'] as const;
export type ChemScene = (typeof CHEM_SCENES)[number];

export const CHEM_MODES = ['2d', '3d'] as const;
export type ChemMode = (typeof CHEM_MODES)[number];

export const PARTICLE_GROUPS = ['all', 'quark', 'lepton', 'boson', 'composite'] as const;
export type ParticleGroupFilter = (typeof PARTICLE_GROUPS)[number];

export const CHEM_FORCES = ['strong', 'electromagnetic', 'weak', 'higgs'] as const;
export type ChemForce = (typeof CHEM_FORCES)[number];

export const CHEM_COLOR_SCHEMES = ['cpk', 'pastel', 'mono'] as const;
export type ChemColorScheme = (typeof CHEM_COLOR_SCHEMES)[number];

export interface ChemConfig {
  /** Проекция визуализации. */
  mode: ChemMode;
  /** Что показываем: вещество, реакцию или мир частиц. */
  scene: ChemScene;
  /** id вещества из каталога (или 'custom' для формулы ниже). */
  substanceId: string;
  /** Пользовательская формула, например C6H12O6 или Ca(OH)2. */
  customFormula: string;
  /** id реакции из каталога. */
  reactionId: string;
  /** Пользовательское уравнение реакции, автоматически сбалансированное движком. */
  customReaction: string;
  /** Фильтр семейства частиц. */
  particleGroup: ParticleGroupFilter;
  /** Показывать античастицы в сцене частиц. */
  showAntiparticles: boolean;
  /** Какие взаимодействия рисовать рёбрами (сильное, ЭМ, слабое, Хиггс). */
  activeForces: ChemForce[];
  showLabels: boolean;
  showBonds: boolean;
  showCharges: boolean;
  showLegend: boolean;
  colorScheme: ChemColorScheme;
  /** Масштаб шаров атомов/частиц (0.5..2). */
  atomScale: number;
  /** Автовращение 3D-сцены (OrbitControls.autoRotate). */
  autoRotate: boolean;
  /** Выбранный атом/частица (подсветка и карточка свойств). */
  selectedId: string;
}

export const DEFAULT_CHEM_CONFIG: ChemConfig = {
  mode: '2d',
  scene: 'substance',
  substanceId: 'water',
  customFormula: '',
  reactionId: 'methane_combustion',
  customReaction: '',
  particleGroup: 'all',
  showAntiparticles: true,
  activeForces: ['strong', 'electromagnetic', 'weak', 'higgs'],
  showLabels: true,
  showBonds: true,
  showCharges: true,
  showLegend: true,
  colorScheme: 'cpk',
  atomScale: 1,
  autoRotate: false,
  selectedId: '',
};

function oneOf<T extends string>(v: unknown, list: readonly T[], fallback: T): T {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fallback;
}

function cleanId(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() && v.length <= 80 ? v.trim() : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** Привести сырой объект (из файла/локального хранилища/воркера) к ChemConfig. */
export function normalizeChemConfig(raw: unknown): ChemConfig {
  const r = raw && typeof raw === 'object' ? (raw as Partial<ChemConfig>) : {};
  const rawForces = Array.isArray(r.activeForces)
    ? r.activeForces
    : DEFAULT_CHEM_CONFIG.activeForces;
  const forces = CHEM_FORCES.filter((f) => rawForces.includes(f));
  const scaleRaw =
    typeof r.atomScale === 'number' && Number.isFinite(r.atomScale) ? r.atomScale : 1;
  return {
    mode: oneOf(r.mode, CHEM_MODES, DEFAULT_CHEM_CONFIG.mode),
    scene: oneOf(r.scene, CHEM_SCENES, DEFAULT_CHEM_CONFIG.scene),
    substanceId: cleanId(r.substanceId, DEFAULT_CHEM_CONFIG.substanceId),
    customFormula: typeof r.customFormula === 'string' ? r.customFormula.trim().slice(0, 64) : '',
    reactionId: cleanId(r.reactionId, DEFAULT_CHEM_CONFIG.reactionId),
    customReaction:
      typeof r.customReaction === 'string' ? r.customReaction.trim().slice(0, 512) : '',
    particleGroup: oneOf(r.particleGroup, PARTICLE_GROUPS, DEFAULT_CHEM_CONFIG.particleGroup),
    showAntiparticles: bool(r.showAntiparticles, DEFAULT_CHEM_CONFIG.showAntiparticles),
    activeForces: forces,
    showLabels: bool(r.showLabels, DEFAULT_CHEM_CONFIG.showLabels),
    showBonds: bool(r.showBonds, DEFAULT_CHEM_CONFIG.showBonds),
    showCharges: bool(r.showCharges, DEFAULT_CHEM_CONFIG.showCharges),
    showLegend: bool(r.showLegend, DEFAULT_CHEM_CONFIG.showLegend),
    colorScheme: oneOf(r.colorScheme, CHEM_COLOR_SCHEMES, DEFAULT_CHEM_CONFIG.colorScheme),
    atomScale: Math.min(2, Math.max(0.5, Math.round(scaleRaw * 20) / 20)),
    autoRotate: bool(r.autoRotate, DEFAULT_CHEM_CONFIG.autoRotate),
    selectedId: typeof r.selectedId === 'string' ? r.selectedId.slice(0, 120) : '',
  };
}

/** Короткое описание конфигурации для отчёта/диффа/подсказок. */
export function chemSummary(c: ChemConfig): string {
  if (c.scene === 'particles') {
    return `particles/${c.particleGroup}${c.showAntiparticles ? '/anti' : ''}/${c.activeForces.join(',') || 'none'}`;
  }
  if (c.scene === 'reaction')
    return `reaction/${c.reactionId}${c.reactionId === 'custom' ? `/${c.customReaction}` : ''}`;
  const sub = c.substanceId === 'custom' ? c.customFormula || '?' : c.substanceId;
  return `substance/${sub}`;
}
