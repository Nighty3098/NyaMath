/**
 * store/persist — localStorage-персист настроек листа.
 *
 * Раньше эти load/save жили прямо в canvasStore.ts (god-store, ~150 строк),
 * вперемешку с экшенами документа. Здесь — только чтение/запись ключей
 * + синхронизация модульного состояния движка при загрузке
 * (main-thread фолбэк без воркера читает его же).
 * Зависит от движка и темы, НЕ от стора (без циклов).
 */
import {
  setNumFmt as setEngineNumFmt,
  setUnitSys as setEngineUnitSys,
  setComplexFmt as setEngineComplexFmt,
  setAngleMode as setEngineAngleMode,
  setCalcPrecision as setEngineCalcPrecision,
  setOrigin as setEngineOrigin,
  type Origin,
  type AngleMode,
  type CalculationPrecision,
  type ComplexFmt,
  type NumFmt,
  type UnitSys,
} from '../engine/mathEngine';
import { normalizeNumFmt } from '../engine/format';
import { DEFAULT_CALC_PRECISION, normalizeCalcPrecision } from '../engine/precision';

export const STORAGE_KEY = 'nyamath-doc-v1';
export const STORAGE_KEY_LEGACY = 'wengineering-doc-v1';

const GRID_KEY = 'nyamath-show-grid';
const GRID_KEY_LEGACY = 'wengineering-show-grid';
const GRID_SIZE_KEY = 'nyamath-grid-size';
const PAGE_MODE_KEY = 'nyamath-page-mode';
const INSPECTOR_KEY = 'nyamath-inspector';
const ORIGIN_KEY = 'nyamath-origin';
const PROJECTOR_KEY = 'nyamath-projector';
const SHOW_SUBST_KEY = 'nyamath-show-subst';
const TOOLBAR_KEY = 'nyamath-toolbar-hidden';

/** Кнопки тулбара, которые можно скрыть (id стабильны между версиями). */
export const TOOLBAR_IDS = [
  'undo',
  'redo',
  'recalc',
  'calcMode',
  'calcNow',
  'sidebar',
  'live',
  'theme',
] as const;
export type ToolbarId = (typeof TOOLBAR_IDS)[number];
const ELEM_OPEN_KEY = 'nyamath-elem-open';
const NUMFMT_KEY = 'nyamath-num-fmt';
const UNITSYS_KEY = 'nyamath-unit-sys';
const COMPLEXFMT_KEY = 'nyamath-complex-fmt';
const ANGLEMODE_KEY = 'nyamath-angle-mode';
const CALC_PRECISION_KEY = 'nyamath-calc-precision';

export function loadGrid(): boolean {
  try {
    return (localStorage.getItem(GRID_KEY) ?? localStorage.getItem(GRID_KEY_LEGACY)) === '1';
  } catch {
    return false;
  }
}

export function saveGrid(v: boolean): void {
  try {
    localStorage.setItem(GRID_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function loadElemOpen(): boolean {
  try {
    return localStorage.getItem(ELEM_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveElemOpen(open: boolean): void {
  try {
    localStorage.setItem(ELEM_OPEN_KEY, open ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function loadGridSize(): 'standard' | 'fine' {
  try {
    return localStorage.getItem(GRID_SIZE_KEY) === 'fine' ? 'fine' : 'standard';
  } catch {
    return 'standard';
  }
}

export function saveGridSize(v: 'standard' | 'fine'): void {
  try {
    localStorage.setItem(GRID_SIZE_KEY, v);
  } catch {
    /* ignore */
  }
}

export function loadPageMode(): boolean {
  try {
    return localStorage.getItem(PAGE_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePageMode(v: boolean): void {
  try {
    localStorage.setItem(PAGE_MODE_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function loadInspector(): boolean {
  try {
    return localStorage.getItem(INSPECTOR_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveInspector(v: boolean): void {
  try {
    localStorage.setItem(INSPECTOR_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

/** ORIGIN индексации (0/1). При загрузке сразу применяется к движку. */
export function loadOrigin(): Origin {
  try {
    const raw = localStorage.getItem(ORIGIN_KEY);
    const o: Origin = raw === '0' ? 0 : 1;
    setEngineOrigin(o);
    return o;
  } catch {
    return 1;
  }
}

export function saveOrigin(v: Origin): void {
  try {
    localStorage.setItem(ORIGIN_KEY, String(v));
  } catch {
    /* ignore */
  }
}

export function loadProjector(): boolean {
  try {
    return localStorage.getItem(PROJECTOR_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveProjector(v: boolean): void {
  try {
    localStorage.setItem(PROJECTOR_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

/** Показ подстановки значений: по умолчанию включён (историческое поведение). */
export function loadShowSubst(): boolean {
  try {
    return localStorage.getItem(SHOW_SUBST_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveShowSubst(v: boolean): void {
  try {
    localStorage.setItem(SHOW_SUBST_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function loadToolbarHidden(): string[] {
  try {
    const raw = localStorage.getItem(TOOLBAR_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr)
      ? arr.filter(
          (x): x is string =>
            typeof x === 'string' && (TOOLBAR_IDS as readonly string[]).includes(x),
        )
      : [];
  } catch {
    return [];
  }
}

export function saveToolbarHidden(ids: string[]): void {
  try {
    localStorage.setItem(TOOLBAR_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

export function loadNumFmt(): NumFmt {
  let out: NumFmt = { mode: 'auto', digits: 6 };
  try {
    const raw = localStorage.getItem(NUMFMT_KEY);
    if (raw) out = normalizeNumFmt(JSON.parse(raw) as Partial<NumFmt>);
  } catch {
    out = { mode: 'auto', digits: 6 };
  }
  // main-thread движок (фолбэк без воркера) читает модульное состояние
  setEngineNumFmt(out);
  return out;
}

export function saveNumFmt(f: NumFmt): void {
  try {
    localStorage.setItem(NUMFMT_KEY, JSON.stringify(f));
  } catch {
    /* ignore */
  }
}

export function loadUnitSys(): UnitSys {
  try {
    const raw = localStorage.getItem(UNITSYS_KEY);
    if (raw === 'SI' || raw === 'US' || raw === 'CGS') {
      setEngineUnitSys(raw);
      return raw;
    }
  } catch {
    /* ignore */
  }
  return 'none';
}

export function saveUnitSys(s: UnitSys): void {
  try {
    localStorage.setItem(UNITSYS_KEY, s);
  } catch {
    /* ignore */
  }
}

export function loadComplexFmt(): ComplexFmt {
  try {
    const raw = localStorage.getItem(COMPLEXFMT_KEY);
    if (raw === 'polar' || raw === 'both') {
      setEngineComplexFmt(raw);
      return raw;
    }
  } catch {
    /* ignore */
  }
  return 'rect';
}

export function saveComplexFmt(f: ComplexFmt): void {
  try {
    localStorage.setItem(COMPLEXFMT_KEY, f);
  } catch {
    /* ignore */
  }
}

export function loadAngleMode(): AngleMode {
  try {
    const raw = localStorage.getItem(ANGLEMODE_KEY);
    if (raw === 'deg') {
      setEngineAngleMode('deg');
      return 'deg';
    }
  } catch {
    /* ignore */
  }
  return 'rad';
}

export function saveAngleMode(m: AngleMode): void {
  try {
    localStorage.setItem(ANGLEMODE_KEY, m);
  } catch {
    /* ignore */
  }
}

export function loadCalcPrecision(): CalculationPrecision {
  let precision = { ...DEFAULT_CALC_PRECISION };
  try {
    const raw = localStorage.getItem(CALC_PRECISION_KEY);
    if (raw) precision = normalizeCalcPrecision(JSON.parse(raw) as Partial<CalculationPrecision>);
  } catch {
    precision = { ...DEFAULT_CALC_PRECISION };
  }
  setEngineCalcPrecision(precision);
  return precision;
}

export function saveCalcPrecision(value: CalculationPrecision): void {
  try {
    localStorage.setItem(CALC_PRECISION_KEY, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}
