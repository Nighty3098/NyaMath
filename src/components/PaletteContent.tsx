import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Snippet } from '../engine/packs';
import {
  listConstEntries,
  listConstSections,
  listFormulaSections,
  listFormulas,
  listSnippets,
} from '../lib/db';
import { useCanvasStore } from '../store/canvasStore';
import { firstRowBelow, paletteWindow } from '../lib/paletteWindow';
import { lx, packName, t, type Lang, type PackId } from '../i18n';
import {
  IChart,
  IContour,
  IFormula,
  IConst,
  IFx,
  IGrid,
  IPlot,
  IProgram,
  IScale,
  ISignal,
  ISim,
  IUnits,
  ICalc,
  IChip,
  IField,
  IZap,
  IPlay,
  IVector,
} from './Icon';

export type PaletteVariant = 'functions' | 'formulas' | 'constants' | 'combined';

const PACKS: PackId[] = [
  'matrices',
  'vectors',
  'stats',
  'uncertainty',
  'physics',
  'em',
  'control',
  'materials',
  'units',
  'calc',
  'computing',
  'telecom',
  'programs',
  'plots',
  'sim',
  'electrodynamics',
];

const PACK_ICONS: Record<PackId, () => React.JSX.Element> = {
  matrices: IGrid,
  vectors: IVector,
  stats: IChart,
  uncertainty: IScale,
  physics: IZap,
  em: IField,
  control: ISignal,
  materials: IFx,
  units: IUnits,
  calc: ICalc,
  computing: IChip,
  telecom: ISignal,
  programs: IProgram,
  plots: IPlot,
  sim: ISim,
  electrodynamics: IField,
};

const KIND_ICONS: Record<Snippet['kind'], () => React.JSX.Element> = {
  math: IFormula,
  plot: IPlot,
  contour: IContour,
  program: IProgram,
  sim: ISim,
};

interface PalItem {
  key: string;
  section: string;
  label: string;
  hint: string;
  code: string;
  doc?: string;
  sources?: { title: string; url: string }[];
  vars?: { name: string; label: { ru: string; en: string } }[];
  plot2d?: string;
  plot3d?: string;
  sim?: string;
  kind: Snippet['kind'];
  snippet?: Snippet;
}

/**
 * Содержимое вкладки палитры: строка поиска + сгруппированный список.
 * Без оконного хрома (перетаскивание/вкладки/закрытие — снаружи),
 * поэтому переиспользуется и в старом FunctionPalette, и в едином окне.
 *
 * Каталог ~1600 строк; рендерим только окно видимых строк с измерением
 * реальной высоты (строки разной высоты из-за формул/переменных/источников):
 * иначе открытие палитры создавало ~24k DOM-узлов и вешало UI-поток.
 */
interface PalSection {
  id: string;
  label: string;
  icon: () => React.JSX.Element;
}

interface HeaderRow {
  kind: 'header';
  key: string;
  sectionId: string;
  label: string;
  icon: () => React.JSX.Element;
  count: number;
}

interface ItemRow {
  kind: 'item';
  key: string;
  item: PalItem;
  sectionId: string;
}

type PalRow = HeaderRow | ItemRow;

/** Отступ над заголовком раздела (pt-1.5) внутри прокручиваемого списка. */
const HEADER_TOP_PAD = 6;
/** Запас строк сверху/снизу окна рендера, px. */
const OVERSCAN = 600;
const ESTIMATE_HEADER = 34;
const ESTIMATE_ITEM_BASE = 50;

function estimateRowHeight(row: PalRow, formulas: boolean, consts: boolean): number {
  if (row.kind === 'header') return ESTIMATE_HEADER;
  const s = row.item;
  let h = ESTIMATE_ITEM_BASE;
  if (s.doc ?? s.hint) h += 18;
  if (formulas && s.vars && s.vars.length) h += 20 + s.vars.length * 16;
  if (s.plot2d || s.plot3d || s.sim) h += 34;
  if ((formulas || consts) && s.sources && s.sources.length) h += 18;
  return h;
}

function SectionHeader({ row }: { row: HeaderRow }) {
  const SecIcon = row.icon;
  return (
    <div className="pal-pack flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--faint)] px-2 py-1.5 rounded-lg">
      <span aria-hidden="true">
        <SecIcon />
      </span>
      {row.label}
      <span className="math-input normal-case font-normal tracking-normal opacity-70">
        {row.count}
      </span>
    </div>
  );
}

const PaletteItemRow = memo(function PaletteItemRow({
  s,
  formulas,
  consts,
  lang,
  onPick,
  onPlot2d,
  onPlot3d,
  onSim,
}: {
  s: PalItem;
  formulas: boolean;
  consts: boolean;
  lang: Lang;
  onPick: (s: PalItem) => void;
  onPlot2d: (fn: string) => void;
  onPlot3d: (fn: string) => void;
  onSim: (modelId: string) => void;
}) {
  const KindIcon = KIND_ICONS[s.kind];
  const pick = () => onPick(s);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={pick}
      onKeyDown={(e) => {
        // вложенные кнопки/ссылки обрабатывают клавиши сами
        if ((e.target as HTMLElement).closest('button,a')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pick();
        }
      }}
      title={s.hint}
      aria-label={s.label}
      className="w-full text-left px-2 py-1.5 rounded-lg border border-transparent hover:border-[var(--chrome-line)] hover:bg-[var(--accent-soft)]/50 group transition-colors duration-120 ease-out cursor-pointer"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-[var(--accent)] shrink-0" aria-hidden="true">
          <KindIcon />
        </span>
        <span className="min-w-0 text-[13px] leading-4 break-words">{s.label}</span>
        <span
          className="ml-auto text-[var(--faint)] group-hover:text-[var(--accent)] group-hover:opacity-100 opacity-0 text-[15px] leading-4 shrink-0 transition-opacity"
          aria-hidden="true"
        >
          +
        </span>
      </div>
      <div className="math-input text-[11.5px] leading-4 text-[var(--chrome-soft)] break-words pl-6 mt-0.5">
        {s.code.split('\n')[0]}
        {s.code.includes('\n') ? ' …' : ''}
      </div>
      {(s.doc ?? s.hint) && (
        <div className="math-input text-[10.5px] leading-4 text-[var(--faint)] break-words pl-6 mt-0.5">
          {s.doc ?? s.hint}
        </div>
      )}
      {formulas && s.vars && s.vars.length > 0 && (
        <div className="pl-6 mt-1">
          <div className="text-[10px] uppercase tracking-[0.08em] text-[var(--faint)]">
            {t('formulaPal.vars')}
          </div>
          {s.vars.map((v) => (
            <div
              key={v.name}
              className="math-input text-[11px] leading-4 text-[var(--chrome-soft)] break-words"
            >
              <span className="text-[var(--accent)]">{v.name}</span>
              {' — '}
              {v.label[lang]}
            </div>
          ))}
        </div>
      )}
      {(s.plot2d || s.plot3d || s.sim) && (
        <div className="flex flex-wrap gap-1.5 pl-6 mt-1.5" onClick={(e) => e.stopPropagation()}>
          {s.plot2d && (
            <button
              type="button"
              className="text-[11px] px-2 min-h-[28px] rounded-lg border border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--accent-line)] hover:text-[var(--ink)] cursor-pointer"
              title={t('formulaPal.plot2d')}
              onClick={() => onPlot2d(s.plot2d!)}
            >
              2D
            </button>
          )}
          {s.plot3d && (
            <button
              type="button"
              className="text-[11px] px-2 min-h-[28px] rounded-lg border border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--accent-line)] hover:text-[var(--ink)] cursor-pointer"
              title={t('formulaPal.plot3d')}
              onClick={() => onPlot3d(s.plot3d!)}
            >
              3D
            </button>
          )}
          {s.sim && (
            <button
              type="button"
              className="text-[11px] px-2 min-h-[28px] rounded-lg border border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--accent-line)] hover:text-[var(--ink)] cursor-pointer"
              title={t('formulaPal.sim')}
              onClick={() => onSim(s.sim!)}
            >
              <IPlay />
            </button>
          )}
        </div>
      )}
      {(formulas || consts) && s.sources && s.sources.length > 0 && (
        <div className="flex flex-wrap gap-x-2 gap-y-0.5 pl-6 mt-1">
          {s.sources.map((src) => (
            <a
              key={src.url}
              href={src.url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-[10.5px] leading-4 text-[var(--accent)] underline break-words max-w-full"
            >
              {src.title}
            </a>
          ))}
        </div>
      )}
    </div>
  );
});

function PaletteContent({
  variant,
  autoFocus = false,
  includeFunctions = true,
  includeFormulas = true,
}: {
  variant: PaletteVariant;
  autoFocus?: boolean;
  /** combined: показывает только невынесенные источники */
  includeFunctions?: boolean;
  includeFormulas?: boolean;
}) {
  const combined = variant === 'combined';
  const formulas = variant === 'formulas' || combined;
  const consts = variant === 'constants';
  const searchId = combined
    ? 'fx-formula-search'
    : formulas
      ? 'formula-search'
      : consts
        ? 'const-search'
        : 'fx-search';
  const lang = useCanvasStore((s) => s.lang);
  const [q, setQ] = useState('');

  const sections = useMemo<PalSection[]>(() => {
    const fnSections: PalSection[] = PACKS.map((pack) => ({
      id: `fn:${pack}`,
      label: packName(pack),
      icon: PACK_ICONS[pack],
    }));
    const fmSections: PalSection[] = listFormulaSections().map((sec) => ({
      id: `fm:${sec.id}`,
      label: lx(sec.label),
      icon: IFormula,
    }));
    if (combined) {
      return [...(includeFunctions ? fnSections : []), ...(includeFormulas ? fmSections : [])];
    }
    if (formulas) return fmSections;
    if (consts) {
      return listConstSections().map((sec) => ({
        id: `const:${sec.id}`,
        label: lx(sec.label),
        icon: IConst,
      }));
    }
    return fnSections;
  }, [combined, formulas, consts, includeFunctions, includeFormulas, lang]);

  const sectionLabelById = useMemo(
    () => new Map(sections.map((sec) => [sec.id, sec.label])),
    [sections],
  );

  const items = useMemo<PalItem[]>(() => {
    const fnItems = (): PalItem[] =>
      listSnippets().map((s, i) => ({
        key: `fn:${s.pack}-${i}`,
        section: `fn:${s.pack}`,
        label: s.label[lang],
        hint: s.hint[lang],
        code: s.code,
        doc: s.doc,
        kind: s.kind,
        snippet: s,
        plot2d: s.plot2d,
      }));
    const fmItems = (): PalItem[] =>
      listFormulas().map((f) => ({
        key: `fm:${f.id}`,
        section: `fm:${f.section}`,
        label: f.label[lang],
        hint: f.hint[lang],
        code: f.code,
        sources: f.sources,
        vars: f.vars,
        plot2d: f.plot2d,
        plot3d: f.plot3d,
        sim: f.sim,
        kind: 'math' as const,
      }));
    const all: PalItem[] = combined
      ? [...(includeFunctions ? fnItems() : []), ...(includeFormulas ? fmItems() : [])]
      : formulas
        ? fmItems()
        : consts
          ? listConstEntries().map((k) => ({
              key: `const:${k.id}`,
              section: `const:${k.section}`,
              label: k.label[lang],
              hint: k.hint[lang],
              code: k.code,
              sources: k.sources,
              kind: 'math' as const,
            }))
          : fnItems();
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    const sectionLabel = (id: string): string => sectionLabelById.get(id) ?? id;
    return all.filter(
      (it) =>
        it.label.toLowerCase().includes(needle) ||
        it.code.toLowerCase().includes(needle) ||
        it.hint.toLowerCase().includes(needle) ||
        (it.doc ?? '').toLowerCase().includes(needle) ||
        sectionLabel(it.section).toLowerCase().includes(needle) ||
        it.sources?.some((src) => src.title.toLowerCase().includes(needle)) ||
        it.vars?.some(
          (v) =>
            v.name.toLowerCase().includes(needle) || v.label[lang].toLowerCase().includes(needle),
        ),
    );
  }, [q, lang, formulas, consts, combined, includeFunctions, includeFormulas, sectionLabelById]);

  const rows = useMemo<PalRow[]>(() => {
    const grouped = new Map<string, PalItem[]>();
    for (const it of items) {
      const list = grouped.get(it.section);
      if (list) list.push(it);
      else grouped.set(it.section, [it]);
    }
    const out: PalRow[] = [];
    for (const sec of sections) {
      const list = grouped.get(sec.id);
      if (!list || !list.length) continue;
      out.push({
        kind: 'header',
        key: `h:${sec.id}`,
        sectionId: sec.id,
        label: sec.label,
        icon: sec.icon,
        count: list.length,
      });
      for (const item of list) {
        out.push({ kind: 'item', key: `i:${item.key}`, item, sectionId: sec.id });
      }
    }
    return out;
  }, [items, sections]);

  const rowMeta = useMemo(() => {
    const indexByKey = new Map<string, number>();
    const headerBySection = new Map<string, number>();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      indexByKey.set(row.key, i);
      if (row.kind === 'header') headerBySection.set(row.sectionId, i);
    }
    return { indexByKey, headerBySection };
  }, [rows]);

  const place = useCallback(() => {
    // вставка — в точку прицела, прицел каскадом уходит вниз
    const st = useCanvasStore.getState();
    const p = { x: st.cross.x, y: st.cross.y };
    st.nudgeCross(0, 140);
    return p;
  }, []);

  const insert = useCallback(
    (s: Snippet) => {
      const st = useCanvasStore.getState();
      const p = place();
      // plot со своими переменными: сначала блоки переменных выше,
      // затем график ниже — он видит их значения и пересчитывается от них
      const varLines = (s.vars ?? '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
      if ((s.kind === 'plot' || s.kind === 'contour') && varLines.length > 0) {
        st.addBlocks(varLines, p.x, p.y);
        const gy = p.y + 64 * varLines.length;
        if (s.kind === 'plot') st.addPlotBlock(p.x, gy, s.code, s.plot);
        else st.addContourBlock(p.x, gy, s.code);
        useCanvasStore.getState().nudgeCross(0, 64 * varLines.length);
        return;
      }
      if (s.kind === 'plot') st.addPlotBlock(p.x, p.y, s.code, s.plot);
      else if (s.kind === 'contour') st.addContourBlock(p.x, p.y, s.code);
      else if (s.kind === 'program') st.addProgramBlock(p.x, p.y, s.code, s.exportName ?? '');
      else if (s.kind === 'sim') st.addSimBlock(p.x, p.y, s.code);
      else st.addBlock(p.x, p.y, s.code);
    },
    [place],
  );

  const insertFormula = useCallback(
    (code: string) => {
      // каждую строку — отдельным блоком: так любую строку можно править точечно,
      // а порядок сверху-вниз сохраняет зависимости между строками
      const lines = code
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
      const st = useCanvasStore.getState();
      if (lines.length <= 1) {
        const p = place();
        st.addBlock(p.x, p.y, code);
        return;
      }
      const p = place();
      st.addBlocks(lines, p.x, p.y);
      // place() уже увёл прицел на один шаг — дошагнуть под всю лесенку
      useCanvasStore.getState().nudgeCross(0, 140 * (lines.length - 1));
    },
    [place],
  );

  const insertPlot2d = useCallback(
    (fn: string) => {
      const st = useCanvasStore.getState();
      const p = place();
      st.addPlotBlock(p.x, p.y, fn);
    },
    [place],
  );
  const insertPlot3d = useCallback(
    (fn: string) => {
      const st = useCanvasStore.getState();
      const p = place();
      st.addPlot3dBlock(p.x, p.y, fn);
    },
    [place],
  );
  const insertSim = useCallback(
    (modelId: string) => {
      const st = useCanvasStore.getState();
      const p = place();
      st.addSimBlock(p.x, p.y, modelId);
    },
    [place],
  );
  const pickItem = useCallback(
    (s: PalItem) => {
      if (s.snippet) insert(s.snippet);
      else insertFormula(s.code);
    },
    [insert, insertFormula],
  );

  // --- виртуализация списка: измеряем реальные высоты смонтированных строк ---
  const scrollRef = useRef<HTMLDivElement>(null);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const rowElsRef = useRef<Map<string, HTMLElement>>(new Map());
  const rowRefCallbacksRef = useRef<Map<string, (el: HTMLDivElement | null) => void>>(new Map());
  const roRef = useRef<ResizeObserver | null>(null);
  const [measureRev, setMeasureRev] = useState(0);
  const [viewport, setViewport] = useState({ w: 400, h: 600 });
  const [scrollTop, setScrollTop] = useState(0);

  const layout = useMemo(() => {
    const offsets = new Array<number>(rows.length + 1);
    const heights = new Array<number>(rows.length);
    let y = 0;
    for (let i = 0; i < rows.length; i++) {
      offsets[i] = y;
      const row = rows[i];
      const h = heightsRef.current.get(row.key) ?? estimateRowHeight(row, formulas, consts);
      heights[i] = h;
      y += h;
    }
    offsets[rows.length] = y;
    return { offsets, heights, total: y };
  }, [rows, measureRev, formulas, consts, lang]);

  const win = paletteWindow(layout.offsets, scrollTop, viewport.h, OVERSCAN);
  const st = win.scrollTop;
  const start = win.start;
  const end = win.end;
  const topSpacer = win.topSpacer;
  const bottomSpacer = win.bottomSpacer;

  let stickyHeader: HeaderRow | null = null;
  if (rows.length > 0 && st > 0) {
    const topIndex = Math.min(rows.length - 1, firstRowBelow(layout.offsets, st));
    const row = rows[topIndex];
    const headerIdx = row.kind === 'header' ? topIndex : rowMeta.headerBySection.get(row.sectionId);
    if (headerIdx !== undefined) {
      const header = rows[headerIdx];
      if (
        header &&
        header.kind === 'header' &&
        layout.offsets[headerIdx] + HEADER_TOP_PAD < st - 0.5
      ) {
        stickyHeader = header;
      }
    }
  }

  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const rowMetaRef = useRef(rowMeta);
  rowMetaRef.current = rowMeta;
  const scrollTopRef = useRef(scrollTop);
  scrollTopRef.current = scrollTop;

  const applyMeasuredRef = useRef<(updates: Map<string, number>) => void>(() => {});
  applyMeasuredRef.current = (updates) => {
    if (!updates.size) return;
    const { offsets } = layoutRef.current;
    const rowCount = rows.length;
    if (!rowCount) return;
    const el = scrollRef.current;
    const currentScroll = el ? el.scrollTop : scrollTopRef.current;
    // строки, полностью ушедшие вверх: их коррекция высоты не должна дёргать видимое
    let lo = 0;
    let hi = rowCount;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid + 1] <= currentScroll) lo = mid + 1;
      else hi = mid;
    }
    const visibleStart = lo;
    let changed = false;
    let deltaAbove = 0;
    for (const [key, h] of updates) {
      if (!(h > 0.01)) continue;
      const idx = rowMetaRef.current.indexByKey.get(key);
      if (idx === undefined || idx >= rowCount) continue;
      const layoutH = offsets[idx + 1] - offsets[idx];
      const cached = heightsRef.current.get(key);
      const base = cached ?? layoutH;
      if (Math.abs(h - base) < 0.05) continue;
      heightsRef.current.set(key, h);
      changed = true;
      if (idx < visibleStart) deltaAbove += h - base;
    }
    if (!changed) return;
    if (Math.abs(deltaAbove) >= 0.05 && el) {
      const next = Math.max(0, el.scrollTop + deltaAbove);
      el.scrollTop = next;
      scrollTopRef.current = next;
      setScrollTop(next);
    }
    setMeasureRev((v) => v + 1);
  };

  const measureNow = useCallback(() => {
    const updates = new Map<string, number>();
    for (const [key, el] of rowElsRef.current) {
      const h = el.getBoundingClientRect().height;
      if (h > 0) updates.set(key, h);
    }
    applyMeasuredRef.current(updates);
  }, []);

  // размеры скролл-контейнера; при смене ширины перенос строк другой — кэш высот сбрасываем
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let lastW = -1;
    const apply = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (lastW === -1) lastW = w;
      else if (w !== lastW) {
        lastW = w;
        if (heightsRef.current.size) {
          heightsRef.current.clear();
          setMeasureRev((v) => v + 1);
        }
      }
      setViewport((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    apply();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', apply);
      return () => window.removeEventListener('resize', apply);
    }
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // наблюдаем за высотами смонтированных строк (шрифты/перенос/контент)
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const updates = new Map<string, number>();
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const key = el.dataset.palRowKey;
        if (!key) continue;
        const h = el.getBoundingClientRect().height;
        if (h > 0) updates.set(key, h);
      }
      applyMeasuredRef.current(updates);
    });
    roRef.current = ro;
    for (const el of rowElsRef.current.values()) ro.observe(el);
    return () => {
      ro.disconnect();
      if (roRef.current === ro) roRef.current = null;
    };
  }, []);

  // синхронный замер после коммита нового окна строк — без мигания оценок
  useLayoutEffect(() => {
    measureNow();
  }, [rows, start, end, viewport.w, lang, measureNow]);

  const getRowRef = useCallback((key: string) => {
    let cb = rowRefCallbacksRef.current.get(key);
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        const prev = rowElsRef.current.get(key);
        if (prev && prev !== el) {
          roRef.current?.unobserve(prev);
          rowElsRef.current.delete(key);
        }
        if (el) {
          rowElsRef.current.set(key, el);
          roRef.current?.observe(el);
        }
      };
      rowRefCallbacksRef.current.set(key, cb);
    }
    return cb;
  }, []);

  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const next = e.currentTarget.scrollTop;
    scrollTopRef.current = next;
    setScrollTop((prev) => (prev === next ? prev : next));
  };

  const onSearchChange = (next: string) => {
    setQ(next);
    const el = scrollRef.current;
    if (el && el.scrollTop !== 0) el.scrollTop = 0;
    scrollTopRef.current = 0;
    setScrollTop(0);
  };

  const visibleRows: React.ReactNode[] = [];
  for (let i = start; i < end; i++) {
    const row = rows[i];
    if (!row) continue;
    if (row.kind === 'header') {
      visibleRows.push(
        <div key={row.key} ref={getRowRef(row.key)} data-pal-row-key={row.key} className="pt-1.5">
          <SectionHeader row={row} />
        </div>,
      );
    } else {
      visibleRows.push(
        <div key={row.key} ref={getRowRef(row.key)} data-pal-row-key={row.key}>
          <PaletteItemRow
            s={row.item}
            formulas={formulas}
            consts={consts}
            lang={lang}
            onPick={pickItem}
            onPlot2d={insertPlot2d}
            onPlot3d={insertPlot3d}
            onSim={insertSim}
          />
        </div>,
      );
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-2 px-3 py-2">
        <label htmlFor={searchId} className="sr-only">
          {t(
            combined
              ? 'pal.searchLabelCombined'
              : formulas
                ? 'formulaPal.searchLabel'
                : consts
                  ? 'constPal.searchLabel'
                  : 'pal.searchLabel',
          )}
        </label>
        <input
          id={searchId}
          className="nya-input flex-1 min-w-0 min-h-[34px] px-2.5 py-1 text-[13px]"
          placeholder={t(
            combined
              ? 'pal.searchPhCombined'
              : formulas
                ? 'formulaPal.searchPh'
                : consts
                  ? 'constPal.searchPh'
                  : 'pal.searchPh',
          )}
          value={q}
          onChange={(e) => onSearchChange(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          autoFocus={autoFocus}
        />
        <span className="math-input tabular-nums text-[11px] text-[var(--chrome-soft)] shrink-0">
          {items.length}
        </span>
      </div>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        style={{ overflowAnchor: 'none' }}
        className="flex-1 min-h-0 overflow-y-auto px-2 pb-2"
      >
        {stickyHeader && (
          <div className="sticky top-0 z-10 h-0" aria-hidden="true">
            <SectionHeader row={stickyHeader} />
          </div>
        )}
        {rows.length > 0 && (
          <>
            {topSpacer > 0 && <div aria-hidden="true" style={{ height: topSpacer }} />}
            {visibleRows}
            {bottomSpacer > 0 && <div aria-hidden="true" style={{ height: bottomSpacer }} />}
          </>
        )}
        {items.length === 0 && (
          <div className="text-[13px] text-[var(--chrome-soft)] p-3">
            {t(
              combined
                ? 'pal.emptyCombined'
                : formulas
                  ? 'formulaPal.empty'
                  : consts
                    ? 'constPal.empty'
                    : 'pal.empty',
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(PaletteContent);
