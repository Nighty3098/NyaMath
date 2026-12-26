import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCanvasStore } from '../store/canvasStore';
import { ask, notify, openShare } from '../store/uiStore';
import { saveDocument } from '../lib/saveDocument';
import { printDocument } from '../lib/print';
import { downloadLatexReport, downloadMarkdown } from '../lib/report';
import { downloadDocx } from '../lib/docxExport';
import { downloadMcdx } from '../lib/mcdxExport';
import { downloadScopeCsv, parseTable } from '../lib/tableIO';
import { downloadScopeXlsx } from '../lib/xlsxExport';
import { formatSnapTime, readSnapshots } from '../lib/snapshots';
import { SHARE_WARN_CHARS, shareDocument } from '../lib/share';
import { THEMES } from '../theme';
import { t, themeLabel, type Lang, type StrKey } from '../i18n';
import { disconnectLive, getLiveUrl } from '../lib/liveSync';
import { listTemplates } from '../lib/db';
import LiveSyncDialog from './LiveSyncDialog';

/** Пункты подменю шаблонов ГОСТ (пусто, если БД недоступна). */
function templateEntries(): { id: string; label: string; section: string }[] {
  try {
    const lang = useCanvasStore.getState().lang;
    return listTemplates().map((tpl) => ({
      id: tpl.id,
      label: lang === 'ru' ? tpl.title.ru : tpl.title.en,
      section: tpl.section,
    }));
  } catch {
    return [];
  }
}

/** Название раздела шаблонов (фолбэк — сам id раздела). */
function templateSectionLabel(section: string): string {
  const key = `tplsec.${section}` as StrKey;
  const s = t(key);
  return s === key ? section : s;
}
import {
  IConst,
  IField,
  IFx,
  IFormula,
  IGrid,
  IOpen,
  IPlot,
  IPlot3d,
  IPrint,
  IProgram,
  IRecalc,
  IRedo,
  ISave,
  ISim,
  IUndo,
  IWarn,
  ICheck,
  IPlay,
  IMenu,
  IX,
  ITable,
  IZap,
  ISun,
  IMoon,
  ISidebar,
  ICopy,
  ISignal,
  IDemo,
  IScale,
  IChip,
  ITune,
} from './Icon';
import { useDialogFocus } from './useDialogFocus';

interface MenuBarProps {
  onOpenFile: () => void;
  onShowWelcome: () => void;
  onOpenNavigator: () => void;
  onOpenProblems: () => void;
}

type Entry =
  | { sep: true }
  | { head: string }
  | {
      id: string;
      icon?: React.ReactNode;
      label: string;
      hint?: string;
      danger?: boolean;
      checked?: boolean;
      disabled?: boolean;
      action: () => void;
    }
  | {
      id: string;
      icon?: React.ReactNode;
      label: string;
      children: Entry[];
    };

const nativeAccelerators: Record<string, string> = {
  'file/save': 'CommandOrControl+S',
  'file/print-color': 'CommandOrControl+P',
  'view/scopemon': 'CommandOrControl+J',
  'view/recalc': 'CommandOrControl+Enter',
  'view/variables': 'CommandOrControl+K',
  'view/problems': 'CommandOrControl+Shift+M',
};

function toNativeEntries(
  entries: Entry[],
  parentId: string,
  actions: Map<string, () => void>,
): NativeMenuItem[] {
  return entries.map((entry) => {
    if ('sep' in entry) return { type: 'separator' };
    if ('head' in entry) return { label: entry.head, enabled: false };

    const id = `${parentId}/${entry.id}`;
    if ('children' in entry) {
      return {
        label: entry.label,
        submenu: toNativeEntries(entry.children, id, actions),
      };
    }

    actions.set(id, entry.action);
    return {
      id,
      label: entry.label,
      enabled: !entry.disabled,
      checked: entry.checked,
      accelerator: nativeAccelerators[id],
    };
  });
}

/** Новая вставка — в точку курсора-прицела; прицел каскадом уходит вниз. */
function atCross(): { x: number; y: number } {
  const st = useCanvasStore.getState();
  const p = { x: st.cross.x, y: st.cross.y };
  st.nudgeCross(0, 140);
  return p;
}

/**
 * Минималистичный тулбар: 5 меню + сегмент быстрой вставки +
 * вынесенные undo/redo/пересчёт и тихий статус листа.
 * Клик — открыть, наведение при открытом — переключить, Esc/клик мимо — закрыть.
 */
export default function MenuBar({
  onOpenFile,
  onShowWelcome,
  onOpenNavigator,
  onOpenProblems,
}: MenuBarProps) {
  const addBlock = useCanvasStore((s) => s.addBlock);
  const addPlotBlock = useCanvasStore((s) => s.addPlotBlock);
  const addContourBlock = useCanvasStore((s) => s.addContourBlock);
  const addPlot3dBlock = useCanvasStore((s) => s.addPlot3dBlock);
  const addProgramBlock = useCanvasStore((s) => s.addProgramBlock);
  const addSimBlock = useCanvasStore((s) => s.addSimBlock);
  const addSliderBlock = useCanvasStore((s) => s.addSliderBlock);
  const loadTestScenario = useCanvasStore((s) => s.loadTestScenario);
  const loadAdvancedDemo = useCanvasStore((s) => s.loadAdvancedDemo);
  const loadQuickstart = useCanvasStore((s) => s.loadQuickstart);
  const insertTemplate = useCanvasStore((s) => s.insertTemplate);
  const clear = useCanvasStore((s) => s.clear);
  const recalc = useCanvasStore((s) => s.recalc);
  const calcMode = useCanvasStore((s) => s.calcMode);
  const setCalcMode = useCanvasStore((s) => s.setCalcMode);
  const recalcNow = useCanvasStore((s) => s.recalcNow);
  const staleIds = useCanvasStore((s) => s.staleIds);
  const calcStale = useCanvasStore((s) => s.calcStale);
  const computeActive = useCanvasStore((s) => s.computeActive);
  const showGrid = useCanvasStore((s) => s.showGrid);
  const gridSize = useCanvasStore((s) => s.gridSize);
  const pageMode = useCanvasStore((s) => s.pageMode);
  const setPageMode = useCanvasStore((s) => s.setPageMode);
  const inspectorOpen = useCanvasStore((s) => s.inspectorOpen);
  const setInspectorOpen = useCanvasStore((s) => s.setInspectorOpen);
  const origin = useCanvasStore((s) => s.origin);
  const setOrigin = useCanvasStore((s) => s.setOrigin);
  const animOpen = useCanvasStore((s) => s.animOpen);
  const setAnimOpen = useCanvasStore((s) => s.setAnimOpen);
  const projectorMode = useCanvasStore((s) => s.projectorMode);
  const setProjectorMode = useCanvasStore((s) => s.setProjectorMode);
  const showSubst = useCanvasStore((s) => s.showSubst);
  const setShowSubst = useCanvasStore((s) => s.setShowSubst);
  const toolbarHidden = useCanvasStore((s) => s.toolbarHidden);
  const toggleToolbarItem = useCanvasStore((s) => s.toggleToolbarItem);
  const setReferenceOpen = useCanvasStore((s) => s.setReferenceOpen);
  const setCodeExportOpen = useCanvasStore((s) => s.setCodeExportOpen);
  const setFormulaSolverOpen = useCanvasStore((s) => s.setFormulaSolverOpen);
  const setInputFormOpen = useCanvasStore((s) => s.setInputFormOpen);
  const setGridSize = useCanvasStore((s) => s.setGridSize);
  const setGridVisible = useCanvasStore((s) => s.setGridVisible);
  const numFmt = useCanvasStore((s) => s.numFmt);
  const setNumFmt = useCanvasStore((s) => s.setNumFmt);
  const calcPrecision = useCanvasStore((s) => s.calcPrecision);
  const setCalcPrecision = useCanvasStore((s) => s.setCalcPrecision);
  const unitSys = useCanvasStore((s) => s.unitSys);
  const setUnitSys = useCanvasStore((s) => s.setUnitSys);
  const complexFmt = useCanvasStore((s) => s.complexFmt);
  const setComplexFmt = useCanvasStore((s) => s.setComplexFmt);
  const angleMode = useCanvasStore((s) => s.angleMode);
  const setAngleMode = useCanvasStore((s) => s.setAngleMode);
  const separateRegions = useCanvasStore((s) => s.separateRegions);
  const toggleSelectedDisabled = useCanvasStore((s) => s.toggleSelectedDisabled);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const reportPreview = useCanvasStore((s) => s.reportPreview);
  const setReportPreview = useCanvasStore((s) => s.setReportPreview);
  const setSelectedVisibility = useCanvasStore((s) => s.setSelectedVisibility);
  const snapshotNow = useCanvasStore((s) => s.snapshotNow);
  const restoreSnapshot = useCanvasStore((s) => s.restoreSnapshot);
  const addTextBlock = useCanvasStore((s) => s.addTextBlock);
  const addTocBlock = useCanvasStore((s) => s.addTocBlock);
  const addGeometryBlock = useCanvasStore((s) => s.addGeometryBlock);
  const addChemBlock = useCanvasStore((s) => s.addChemBlock);
  const scopeMonOpen = useCanvasStore((s) => s.scopeMonOpen);
  const toggleScopeMon = useCanvasStore((s) => s.toggleScopeMon);
  const paletteOpen = useCanvasStore((s) => s.paletteOpen);
  const togglePalette = useCanvasStore((s) => s.togglePalette);
  const formulaPaletteOpen = useCanvasStore((s) => s.formulaPaletteOpen);
  const toggleFormulaPalette = useCanvasStore((s) => s.toggleFormulaPalette);
  const constPaletteOpen = useCanvasStore((s) => s.constPaletteOpen);
  const toggleConstPalette = useCanvasStore((s) => s.toggleConstPalette);
  const elemPaletteOpen = useCanvasStore((s) => s.elemPaletteOpen);
  const toggleElemPalette = useCanvasStore((s) => s.toggleElemPalette);
  const toggleSidebar = useCanvasStore((s) => s.toggleSidebar);
  // Сайдпанель видна, пока включён хоть один источник (как в UnifiedPalette)
  const sidebarOpen =
    paletteOpen || formulaPaletteOpen || constPaletteOpen || elemPaletteOpen || scopeMonOpen;
  const liveConnected = useCanvasStore((s) => s.liveConnected);
  const liveError = useCanvasStore((s) => s.liveError);
  const theme = useCanvasStore((s) => s.theme);
  const setTheme = useCanvasStore((s) => s.setTheme);
  const toggleTheme = useCanvasStore((s) => s.toggleTheme);
  const lang = useCanvasStore((s) => s.lang);
  const setLang = useCanvasStore((s) => s.setLang);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const canUndo = useCanvasStore((s) => s.past.length > 0);
  const canRedo = useCanvasStore((s) => s.future.length > 0);
  const windowControls = window.nyaElectron?.windowControls;
  const showWindowControls =
    window.nyaElectron?.platform === 'win32' || window.nyaElectron?.platform === 'linux';
  const [windowMaximized, setWindowMaximized] = useState(false);
  // Кружок состояния расчёта: зелёный — чисто, красный — есть ошибки.
  // Примитив в селекторе: правки блоков без ошибок не рендерят менюбар.
  const errCount = useCanvasStore((s) => {
    let n = 0;
    for (const b of Object.values(s.blocks)) if (b.error) n++;
    return n;
  });

  useEffect(() => {
    if (!showWindowControls || !windowControls) return;
    let active = true;
    let receivedWindowState = false;
    const unsubscribe = windowControls.onMaximizedChange((maximized) => {
      receivedWindowState = true;
      setWindowMaximized(maximized);
    });
    void windowControls
      .getMaximized()
      .then((maximized) => {
        if (active && !receivedWindowState) setWindowMaximized(maximized);
      })
      .catch((error: unknown) => {
        console.error('Failed to read Electron window state:', error);
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [showWindowControls, windowControls]);

  const [open, setOpen] = useState<string | null>(null);
  const [subOpen, setSubOpen] = useState<string | null>(null);
  const [subMenuPosition, setSubMenuPosition] = useState({ top: 8, left: 8 });
  // Мобильный шит: при узком экране весь их состав — сюда
  const [mOpen, setMOpen] = useState(false);
  const [liveDialogOpen, setLiveDialogOpen] = useState(false);
  const closeLiveDialog = useCallback(() => setLiveDialogOpen(false), []);
  const closeSheet = useCallback(() => {
    setMOpen(false);
    setSubOpen(null);
  }, []);
  const barRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const subMenuRef = useRef<HTMLDivElement>(null);
  const subMenuTriggerRef = useRef<HTMLElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useDialogFocus(sheetRef, closeSheet, mOpen);

  useEffect(() => {
    if (!open) return;

    const activeRoot = () =>
      subOpen
        ? subMenuRef.current
        : (barRef.current?.querySelector<HTMLElement>('.nya-menu-root[role="menu"]') ?? null);
    const menuItems = (root: HTMLElement | null) =>
      root
        ? Array.from(root.querySelectorAll<HTMLElement>('button[role^="menuitem"]:not([disabled])'))
        : [];

    // При открытии меню (и подменю) фокус сразу попадает внутрь, чтобы
    // стрелки и Enter работали без мыши.
    const frame = requestAnimationFrame(() => {
      const root = activeRoot();
      const first = menuItems(root)[0];
      if (first && !root?.contains(document.activeElement)) first.focus();
    });

    const onDown = (e: PointerEvent) => {
      if (
        !barRef.current?.contains(e.target as Node) &&
        !subMenuRef.current?.contains(e.target as Node)
      ) {
        setOpen(null);
        setSubOpen(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(null);
        setSubOpen(null);
        return;
      }
      const root = activeRoot();
      const items = menuItems(root);
      const current = document.activeElement as HTMLElement | null;
      const pos = current ? items.indexOf(current) : -1;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        if (!items.length) return;
        e.preventDefault();
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : e.key === 'ArrowDown'
                ? (pos + 1) % items.length
                : (pos - 1 + items.length) % items.length;
        items[next].focus();
        return;
      }
      if (e.key === 'ArrowRight' && current?.getAttribute('aria-haspopup') === 'menu') {
        e.preventDefault();
        current.click();
        return;
      }
      if (e.key === 'ArrowLeft' && subOpen) {
        e.preventDefault();
        setSubOpen(null);
        subMenuTriggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      if (closeTimer.current) {
        clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
    };
  }, [open, subOpen]);

  useLayoutEffect(() => {
    if (!subOpen) return;
    const updatePosition = () => {
      const trigger = subMenuTriggerRef.current;
      const menu = subMenuRef.current;
      if (!trigger || !menu) return;

      const triggerRect = trigger.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const top = Math.max(8, Math.min(triggerRect.top, window.innerHeight - menuRect.height - 8));
      const right = triggerRect.right + 6;
      const left =
        right + menuRect.width <= window.innerWidth - 8
          ? right
          : Math.max(8, triggerRect.left - menuRect.width - 6);
      setSubMenuPosition((p) => (p.top === top && p.left === left ? p : { top, left }));
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [subOpen]);

  const run = (fn: () => void) => () => {
    setOpen(null);
    setSubOpen(null);
    fn();
  };

  /** Асинхронные пункты меню (подтверждения, шеринг) тоже закрывают меню. */
  const runAsync = (fn: () => Promise<void>) => () => {
    setOpen(null);
    setSubOpen(null);
    void fn();
  };

  // Листья шита закрывают и его тоже (десктопное run про шит не знает)
  const runM = (fn: () => void) => () => {
    setMOpen(false);
    fn();
  };

  /** Live-синхронизация с MCP-сервисом: вкл — диалог с адресом, выкл — разрыв. */
  const toggleLive = () => {
    const st = useCanvasStore.getState();
    if (st.liveConnected) {
      disconnectLive();
      return;
    }
    // window.prompt() в упакованном Electron не поддерживается — только свой диалог.
    setLiveDialogOpen(true);
  };

  /** Импорт CSV/TSV из Excel: файл → матрица M новым блоком. */
  const importCsvFile = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.csv,.tsv,.txt,text/csv,text/plain';
    inp.onchange = () => {
      const f = inp.files?.[0];
      if (!f) return;
      void f.text().then((text) => {
        const rows = parseTable(text);
        const n = rows.length;
        const m = rows[0]?.length ?? 0;
        const ok = useCanvasStore.getState().importCsvMatrix(text);
        notify(ok ? t('csv.imported', { n, m }) : t('csv.failed'), ok ? 'ok' : 'error');
      });
    };
    inp.click();
  };

  /** Снапшоты для подменю (новые сверху). */
  const snapChildren = (): Entry[] => {
    const out: Entry[] = [
      { id: 'snap-now', label: t('menu.snapNow'), action: run(() => snapshotNow(true)) },
      { sep: true },
    ];
    const snaps = readSnapshots().slice(-10).reverse();
    if (!snaps.length) out.push({ head: t('menu.snapsEmpty') });
    for (const s of snaps) {
      const label = `${formatSnapTime(s.at, lang)} · ${s.count} · ${s.manual ? '✋' : '⏱'}`;
      out.push({
        id: `snap-${s.at}`,
        label,
        action: run(() => {
          const ok = restoreSnapshot(s.at);
          if (ok) {
            const n = Object.keys(useCanvasStore.getState().blocks).length;
            notify(t('snap.restored', { n }), 'ok');
          } else notify(t('snap.failed'), 'error');
        }),
      });
    }
    return out;
  };
  /** Поделиться: JSON → slim → фразы → deflate → base64url → ссылка в буфере (+язык). */
  const shareCurrentSheet = async () => {
    const state = useCanvasStore.getState();
    const cur = state.blocks;
    if (!Object.keys(cur).length) {
      notify(t('share.empty'), 'warn');
      return;
    }
    try {
      const r = await shareDocument(cur, state.lang, state.calcPrecision);
      const warn =
        r.urlLength > SHARE_WARN_CHARS ? t('share.longWarn', { chars: r.urlLength }) : '';
      if (r.copied) notify(t('share.copied', { n: r.count, chars: r.urlLength }) + warn, 'ok');
      else
        openShare(t('share.copyManual', { n: r.count, chars: r.urlLength, url: '' }) + warn, r.url);
    } catch {
      notify(t('share.failed'), 'error');
    }
  };

  const langEntry = (id: string, l: Lang, label: string): Entry => ({
    id,
    label,
    checked: lang === l,
    action: run(() => setLang(l)),
  });

  const insertAt = (fn: (x: number, y: number) => void) => () => {
    const p = atCross();
    fn(p.x, p.y);
  };

  /** Шаблоны, сгруппированные разделами с заголовками (порядок — по ord из БД). */
  const templateChildren = (): Entry[] => {
    const out: Entry[] = [];
    let lastSec = '';
    for (const e of templateEntries()) {
      if (e.section !== lastSec) {
        lastSec = e.section;
        out.push({ head: templateSectionLabel(e.section) });
      }
      out.push({ id: `tpl-${e.id}`, label: e.label, action: run(() => insertTemplate(e.id)) });
    }
    return out;
  };

  const menus: { id: string; label: string; alignRight?: boolean; items: Entry[] }[] = [
    {
      id: 'file',
      label: t('menu.file'),
      items: [
        {
          id: 'save',
          icon: <ISave />,
          label: t('menu.save'),
          hint: 'Ctrl+S',
          action: run(() => void saveDocument(useCanvasStore.getState().blocks, calcPrecision)),
        },
        { id: 'open', icon: <IOpen />, label: t('menu.open'), action: run(onOpenFile) },
        {
          id: 'share',
          icon: <ICopy />,
          label: t('menu.share'),
          action: run(() => void shareCurrentSheet()),
        },
        { sep: true },
        {
          id: 'print-color',
          icon: <IPrint />,
          label: t('menu.printColor'),
          hint: 'Ctrl+P',
          action: run(() => printDocument('color')),
        },
        {
          id: 'print-bw',
          icon: <IPrint />,
          label: t('menu.printBw'),
          action: run(() => printDocument('bw')),
        },
        {
          id: 'export-md',
          icon: <ICopy />,
          label: t('menu.exportMd'),
          action: run(() => downloadMarkdown(useCanvasStore.getState().blocks)),
        },
        {
          id: 'export-tex',
          icon: <ICopy />,
          label: t('menu.exportTex'),
          action: run(() => downloadLatexReport(useCanvasStore.getState().blocks)),
        },
        {
          id: 'export-doc',
          icon: <ICopy />,
          label: t('menu.exportDoc'),
          action: run(() => downloadDocx(useCanvasStore.getState().blocks, lang)),
        },
        {
          id: 'export-mcdx',
          icon: <ICopy />,
          label: t('menu.exportMcdx'),
          action: run(() => downloadMcdx(useCanvasStore.getState().blocks)),
        },
        {
          id: 'export-code',
          icon: <IProgram />,
          label: t('menu.exportCode'),
          action: run(() => setCodeExportOpen(true)),
        },
        { sep: true },
        {
          id: 'import-csv',
          icon: <ITable />,
          label: t('menu.importCsv'),
          action: run(importCsvFile),
        },
        {
          id: 'export-scope-csv',
          icon: <ICopy />,
          label: t('menu.exportScopeCsv'),
          action: run(() => downloadScopeCsv(useCanvasStore.getState().blocks)),
        },
        {
          id: 'export-scope-xls',
          icon: <ICopy />,
          label: t('menu.exportScopeXls'),
          action: run(() => downloadScopeXlsx(useCanvasStore.getState().blocks, lang)),
        },
        {
          id: 'snaps-sub',
          icon: <IPlay />,
          label: t('menu.snaps'),
          children: snapChildren(),
        },
        { sep: true },
        {
          id: 'clear',
          icon: <IX />,
          label: t('menu.clear'),
          danger: true,
          action: runAsync(async () => {
            if (await ask(t('confirm.clear'))) clear();
          }),
        },
      ],
    },
    {
      id: 'insert',
      label: t('menu.insert'),
      items: [
        {
          id: 'ins-math',
          icon: <IFormula />,
          label: t('menu.insMath'),
          action: run(insertAt((x, y) => addBlock(x, y))),
        },
        {
          id: 'ins-text',
          icon: <IFormula />,
          label: t('menu.insText'),
          action: run(insertAt((x, y) => addTextBlock(x, y))),
        },
        {
          id: 'ins-toc',
          icon: <IChip />,
          label: t('menu.insToc'),
          action: run(insertAt((x, y) => addTocBlock(x, y))),
        },
        {
          id: 'ins-solver',
          icon: <IFx />,
          label: t('menu.formulaSolver'),
          action: run(() => setFormulaSolverOpen(true)),
        },
        {
          id: 'ins-input-form',
          icon: <ITable />,
          label: t('menu.inputForm'),
          action: run(() => setInputFormOpen(true)),
        },
        {
          id: 'ins-geometry',
          icon: <IGrid />,
          label: t('menu.insGeometry'),
          action: run(insertAt((x, y) => addGeometryBlock(x, y))),
        },
        {
          id: 'ins-chem',
          icon: <IField />,
          label: t('menu.insChem'),
          action: run(insertAt((x, y) => addChemBlock(x, y))),
        },
        {
          id: 'ins-plot',
          icon: <IPlot />,
          label: t('menu.insPlot'),
          action: run(insertAt((x, y) => addPlotBlock(x, y))),
        },
        {
          id: 'ins-contour',
          icon: <IPlot />,
          label: t('menu.insContour'),
          action: run(insertAt((x, y) => addContourBlock(x, y))),
        },
        {
          id: 'ins-3d',
          icon: <IPlot3d />,
          label: t('menu.ins3d'),
          action: run(insertAt((x, y) => addPlot3dBlock(x, y))),
        },
        {
          id: 'ins-prog',
          icon: <IProgram />,
          label: t('menu.insProg'),
          action: run(insertAt((x, y) => addProgramBlock(x, y))),
        },
        {
          id: 'ins-slider',
          icon: <ISignal />,
          label: t('menu.insSlider'),
          action: run(insertAt((x, y) => addSliderBlock(x, y))),
        },
        {
          id: 'ins-sim',
          icon: <ISim />,
          label: t('menu.insSim'),
          action: run(insertAt((x, y) => addSimBlock(x, y))),
        },
      ],
    },
    {
      id: 'view',
      label: t('menu.view'),
      items: [
        {
          id: 'grid-sub',
          icon: <IGrid />,
          label: t('menu.grid'),
          children: [
            {
              id: 'grid-std',
              icon: <IGrid />,
              label: t('menu.gridStandard'),
              checked: showGrid && gridSize === 'standard',
              action: run(() => setGridSize('standard')),
            },
            {
              id: 'grid-fine',
              icon: <IGrid />,
              label: t('menu.gridFine'),
              checked: showGrid && gridSize === 'fine',
              action: run(() => setGridSize('fine')),
            },
            {
              id: 'grid-off',
              icon: <IGrid />,
              label: t('menu.gridOff'),
              checked: !showGrid,
              action: run(() => setGridVisible(false)),
            },
            { sep: true },
            {
              id: 'separate',
              icon: <IGrid />,
              label: t('menu.separate'),
              action: run(separateRegions),
            },
          ],
        },
        {
          id: 'pages',
          icon: <IGrid />,
          label: t('menu.pages'),
          checked: pageMode,
          action: run(() => setPageMode(!pageMode)),
        },
        {
          id: 'inspector',
          icon: <ITune />,
          label: t('menu.inspector'),
          checked: inspectorOpen,
          action: run(() => setInspectorOpen(!inspectorOpen)),
        },
        {
          id: 'origin-sub',
          icon: <IFx />,
          label: t('menu.origin'),
          children: [
            {
              id: 'origin-0',
              label: t('menu.origin0'),
              checked: origin === 0,
              action: run(() => setOrigin(0)),
            },
            {
              id: 'origin-1',
              label: t('menu.origin1'),
              checked: origin === 1,
              action: run(() => setOrigin(1)),
            },
          ],
        },
        {
          id: 'animation',
          icon: <IPlay />,
          label: t('menu.animation'),
          checked: animOpen,
          action: run(() => setAnimOpen(!animOpen)),
        },
        {
          id: 'projector',
          icon: <ISun />,
          label: t('menu.projector'),
          checked: projectorMode,
          action: run(() => setProjectorMode(!projectorMode)),
        },
        {
          id: 'subst',
          icon: <IFx />,
          label: t('menu.subst'),
          checked: showSubst,
          action: run(() => setShowSubst(!showSubst)),
        },
        {
          id: 'toolbar-sub',
          icon: <IMenu />,
          label: t('menu.toolbar'),
          children: (
            [
              ['undo', 'menu.undo'],
              ['redo', 'menu.redo'],
              ['recalc', 'menu.recalc'],
              ['calcMode', 'menu.calcMode'],
              ['calcNow', 'menu.calcNow'],
              ['sidebar', 'menu.sidebar'],
              ['live', 'menu.liveSync'],
              ['theme', 'menu.theme'],
            ] as Array<[string, StrKey]>
          ).map(([id, label]) => ({
            id: `tb-${id}`,
            label: t(label),
            checked: !toolbarHidden.includes(id),
            action: run(() => toggleToolbarItem(id)),
          })),
        },
        {
          id: 'fmt-sub',
          icon: <IFx />,
          label: t('menu.numFmt'),
          children: [
            {
              id: 'fmt-auto',
              label: t('menu.numAuto'),
              checked: numFmt.mode === 'auto',
              action: run(() => setNumFmt({ mode: 'auto', digits: numFmt.digits })),
            },
            {
              id: 'fmt-sig',
              label: t('menu.numSig'),
              checked: numFmt.mode === 'sig',
              action: run(() => setNumFmt({ mode: 'sig', digits: numFmt.digits })),
            },
            {
              id: 'fmt-fixed',
              label: t('menu.numFixed'),
              checked: numFmt.mode === 'fixed',
              action: run(() => setNumFmt({ mode: 'fixed', digits: numFmt.digits })),
            },
            { sep: true },
            ...[3, 4, 5, 6, 8, 10, 15, 34, 50, 100, 200, 500, 1000].map((d): Entry => ({
              id: `fmt-d${d}`,
              label: t('menu.numDigits', { n: d }),
              checked: numFmt.digits === d,
              action: run(() => setNumFmt({ mode: numFmt.mode, digits: d })),
            })),
          ],
        },
        {
          id: 'precision-sub',
          icon: <IFx />,
          label: t('menu.calcPrecision'),
          children: [
            {
              id: 'precision-standard',
              label: t('menu.precisionStandard'),
              checked: calcPrecision.mode === 'standard',
              action: run(() => setCalcPrecision({ ...calcPrecision, mode: 'standard' })),
            },
            { sep: true },
            ...[34, 50, 100, 200, 500, 1000, 1100].map((digits): Entry => ({
              id: `precision-${digits}`,
              label: t('menu.precisionDigits', { n: digits }),
              checked: calcPrecision.mode === 'arbitrary' && calcPrecision.digits === digits,
              action: run(() => setCalcPrecision({ mode: 'arbitrary', digits })),
            })),
            { sep: true },
            {
              id: 'precision-note',
              label: t('menu.precisionLimit'),
              disabled: true,
              action: () => undefined,
            },
          ],
        },
        {
          id: 'units-sub',
          icon: <IScale />,
          label: t('menu.unitSys'),
          children: [
            {
              id: 'units-none',
              label: t('menu.unitNone'),
              checked: unitSys === 'none',
              action: run(() => setUnitSys('none')),
            },
            {
              id: 'units-si',
              label: t('menu.unitSI'),
              checked: unitSys === 'SI',
              action: run(() => setUnitSys('SI')),
            },
            {
              id: 'units-us',
              label: t('menu.unitUS'),
              checked: unitSys === 'US',
              action: run(() => setUnitSys('US')),
            },
            {
              id: 'units-cgs',
              label: t('menu.unitCGS'),
              checked: unitSys === 'CGS',
              action: run(() => setUnitSys('CGS')),
            },
          ],
        },
        {
          id: 'cx-sub',
          icon: <ISignal />,
          label: t('menu.complexFmt'),
          children: [
            {
              id: 'cx-rect',
              label: t('menu.cxRect'),
              checked: complexFmt === 'rect',
              action: run(() => setComplexFmt('rect')),
            },
            {
              id: 'cx-polar',
              label: t('menu.cxPolar'),
              checked: complexFmt === 'polar',
              action: run(() => setComplexFmt('polar')),
            },
            {
              id: 'cx-both',
              label: t('menu.cxBoth'),
              checked: complexFmt === 'both',
              action: run(() => setComplexFmt('both')),
            },
          ],
        },
        {
          id: 'ang-sub',
          icon: <ISignal />,
          label: t('menu.angle'),
          children: [
            {
              id: 'ang-rad',
              label: t('menu.angRad'),
              checked: angleMode === 'rad',
              action: run(() => setAngleMode('rad')),
            },
            {
              id: 'ang-deg',
              label: t('menu.angDeg'),
              checked: angleMode === 'deg',
              action: run(() => setAngleMode('deg')),
            },
          ],
        },
        {
          id: 'scopemon',
          icon: <ISignal />,
          label: t('menu.scopeMon'),
          hint: 'Ctrl+J',
          checked: scopeMonOpen,
          action: run(toggleScopeMon),
        },
        {
          id: 'dis-sel',
          icon: <IZap />,
          label: t('menu.toggleDisabled'),
          disabled: selectedIds.length === 0,
          action: run(toggleSelectedDisabled),
        },
        {
          id: 'report-sub',
          icon: <IPrint />,
          label: t('menu.report'),
          children: [
            {
              id: 'report-preview',
              label: t('menu.reportPreview'),
              checked: reportPreview,
              action: run(() => setReportPreview(!reportPreview)),
            },
            { sep: true },
            {
              id: 'vis-show',
              label: t('menu.visShow'),
              disabled: selectedIds.length === 0,
              action: run(() => setSelectedVisibility('show')),
            },
            {
              id: 'vis-hide',
              label: t('menu.visHide'),
              disabled: selectedIds.length === 0,
              action: run(() => setSelectedVisibility('hide')),
            },
            {
              id: 'vis-input',
              label: t('menu.visInput'),
              disabled: selectedIds.length === 0,
              action: run(() => setSelectedVisibility('input')),
            },
            {
              id: 'vis-result',
              label: t('menu.visResult'),
              disabled: selectedIds.length === 0,
              action: run(() => setSelectedVisibility('result')),
            },
          ],
        },
        {
          id: 'palette',
          icon: <IFx />,
          label: t('menu.palette'),
          checked: paletteOpen,
          action: run(togglePalette),
        },
        {
          id: 'fpalette',
          icon: <IFormula />,
          label: t('menu.formulaPalette'),
          checked: formulaPaletteOpen,
          action: run(toggleFormulaPalette),
        },
        {
          id: 'cpalette',
          icon: <IConst />,
          label: t('menu.constPalette'),
          checked: constPaletteOpen,
          action: run(toggleConstPalette),
        },
        {
          id: 'epalette',
          icon: <IField />,
          label: t('menu.elemPalette'),
          checked: elemPaletteOpen,
          action: run(toggleElemPalette),
        },
        {
          id: 'live',
          icon: <ISignal />,
          label: t('menu.liveSync'),
          checked: liveConnected,
          action: run(toggleLive),
        },
        {
          id: 'recalc',
          icon: <IRecalc />,
          label: t('menu.recalc'),
          hint: 'Ctrl+↵',
          action: run(recalc),
        },
        {
          id: 'variables',
          icon: <IFx />,
          label: t('menu.variables'),
          hint: 'Ctrl+K',
          action: run(onOpenNavigator),
        },
        {
          id: 'problems',
          icon: <IWarn />,
          label: t('menu.problems'),
          hint: 'Ctrl+Shift+M',
          action: run(onOpenProblems),
        },
        { sep: true },
        {
          id: 'theme-sub',
          icon: (THEMES.find((x) => x.id === theme)?.kind === 'light' ? (
            <ISun />
          ) : (
            <IMoon />
          )) as React.ReactNode,
          label: t('menu.theme'),
          children: THEMES.map((th) => ({
            id: `theme-${th.id}`,
            icon: (th.kind === 'light' ? <ISun /> : <IMoon />) as React.ReactNode,
            label: themeLabel(th.id),
            checked: theme === th.id,
            action: run(() => setTheme(th.id)),
          })),
        },
        { sep: true },
        langEntry('lang-ru', 'ru', 'Русский'),
        langEntry('lang-en', 'en', 'English'),
      ],
    },
    {
      id: 'examples',
      label: t('menu.examples'),
      items: [
        {
          id: 'tpl-sub',
          icon: <IFormula />,
          label: t('menu.templates'),
          children: templateChildren(),
        },
        { id: 'exquick', icon: <ISignal />, label: t('menu.exQuick'), action: run(loadQuickstart) },
        { id: 'ex20', icon: <IZap />, label: t('menu.ex20'), action: run(loadTestScenario) },
        { id: 'exdemo', icon: <IDemo />, label: t('menu.exdemo'), action: run(loadAdvancedDemo) },
      ],
    },
    {
      id: 'help',
      label: t('menu.help'),
      alignRight: true,
      items: [
        { id: 'welcome', label: t('menu.welcome'), action: run(onShowWelcome) },
        {
          id: 'reference',
          icon: <IFormula />,
          label: t('menu.reference'),
          action: run(() => setReferenceOpen(true)),
        },
      ],
    },
  ];

  const nativeActions = useRef(new Map<string, () => void>());
  const lastNativeMenu = useRef('');

  useEffect(() => {
    const electron = window.nyaElectron;
    if (electron?.platform !== 'darwin') return;
    return electron.onNativeMenuAction((id) => nativeActions.current.get(id)?.());
  }, []);

  useEffect(() => {
    const electron = window.nyaElectron;
    if (electron?.platform !== 'darwin') return;

    const actions = new Map<string, () => void>();
    actions.set('edit/undo', () => useCanvasStore.getState().undo());
    actions.set('edit/redo', () => useCanvasStore.getState().redo());
    const nativeMenus = menus.map((menu) => ({
      label: menu.label,
      items: toNativeEntries(
        menu.id === 'view'
          ? [
              ...menu.items,
              { sep: true },
              {
                id: 'toolbar-calc-mode',
                label: calcMode === 'manual' ? t('menu.calcManual') : t('menu.calcAuto'),
                checked: calcMode === 'manual',
                action: run(() => setCalcMode(calcMode === 'manual' ? 'auto' : 'manual')),
              },
              ...(calcMode === 'manual'
                ? [
                    {
                      id: 'toolbar-calc-now',
                      label: t('menu.calcNow'),
                      disabled: computeActive,
                      action: run(recalcNow),
                    } satisfies Entry,
                  ]
                : []),
              {
                id: 'toolbar-sidebar',
                label: t('menu.sidebar'),
                checked: sidebarOpen,
                action: run(toggleSidebar),
              },
            ]
          : menu.items,
        menu.id,
        actions,
      ),
    }));
    nativeActions.current = actions;

    const nativeTemplate: NativeMenuTemplate = {
      editLabel: t('menu.edit'),
      undoLabel: t('menu.undo'),
      redoLabel: t('menu.redo'),
      menus: nativeMenus,
    };
    const serialized = JSON.stringify(nativeTemplate);
    if (serialized !== lastNativeMenu.current) {
      lastNativeMenu.current = serialized;
      electron.setNativeMenu(nativeTemplate);
    }
  });

  const renderLeaf = (
    it: Extract<Entry, { action: unknown }>,
    _i: number | string,
    onPick: () => void,
    tall = false,
  ) => (
    <button
      key={it.id}
      type="button"
      role={it.checked != null ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={it.checked ?? undefined}
      aria-keyshortcuts={it.hint ?? undefined}
      disabled={it.disabled}
      onClick={onPick}
      className={`menu-item ${tall ? 'min-h-[44px]' : ''}`}
    >
      <span className="w-4 shrink-0 inline-flex justify-center" aria-hidden="true">
        {it.checked ? (
          <span className="text-[var(--accent)]">
            <ICheck />
          </span>
        ) : (
          it.icon
        )}
      </span>
      <span className={`flex-1 ${it.danger ? 'text-[var(--danger)]' : ''}`}>{it.label}</span>
      {it.hint && <kbd>{it.hint}</kbd>}
    </button>
  );

  const cancelSubmenuClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const enterSubmenu = (id: string, trigger: HTMLElement) => {
    cancelSubmenuClose();
    subMenuTriggerRef.current = trigger;
    setSubOpen(id);
  };

  const leaveSubmenu = (id: string) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setSubOpen((value) => (value === id ? null : value));
    }, 180);
  };

  const renderItem = (it: Entry, i: number | string, onPick: () => void, tall = false) => {
    if ('sep' in it) return <div key={`sep${i}`} className="menu-sep" role="separator" />;
    if ('head' in it)
      return (
        <div key={`h${i}`} className="menu-head">
          {it.head}
        </div>
      );
    if ('children' in it) {
      const expanded = subOpen === it.id;
      return (
        <div
          key={it.id}
          className="relative"
          onMouseEnter={(e) => enterSubmenu(it.id, e.currentTarget)}
          onMouseLeave={() => leaveSubmenu(it.id)}
        >
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={expanded}
            onClick={(e) => {
              const next = subOpen === it.id ? null : it.id;
              subMenuTriggerRef.current = e.currentTarget;
              setSubOpen(next);
            }}
            className="menu-item w-full"
          >
            <span className="w-4 shrink-0 inline-flex justify-center" aria-hidden="true">
              {it.icon}
            </span>
            <span className="flex-1">{it.label}</span>
            <span aria-hidden="true" className="text-[var(--faint)]">
              ▸
            </span>
          </button>
          {expanded &&
            createPortal(
              <div
                ref={subMenuRef}
                role="menu"
                aria-label={it.label}
                className="menu-drop fixed z-[80] min-w-60 border border-[var(--chrome-line)] bg-[var(--chrome)]"
                style={{ top: subMenuPosition.top, left: subMenuPosition.left }}
                onMouseEnter={(e) => {
                  e.stopPropagation();
                  cancelSubmenuClose();
                }}
                onMouseLeave={(e) => {
                  e.stopPropagation();
                  leaveSubmenu(it.id);
                }}
              >
                {it.children.map((c, j) => {
                  if ('sep' in c || 'head' in c || 'children' in c)
                    return renderItem(c, `${i}-${j}`, () => {});
                  return renderLeaf(c, `${i}-${j}`, c.action);
                })}
              </div>,
              document.body,
            )}
        </div>
      );
    }
    return renderLeaf(it, i, onPick, tall);
  };

  const drop = (m: (typeof menus)[number]) => (
    <div
      role="menu"
      aria-label={m.label}
      className={`menu-drop nya-menu-root absolute top-full mt-1.5 min-w-60 border border-[var(--chrome-line)] bg-[var(--chrome)] z-30 ${
        m.alignRight ? 'right-0' : 'left-0'
      }`}
    >
      {m.items.map((it, i) => {
        if ('sep' in it || 'head' in it || 'children' in it) return renderItem(it, i, () => {});
        return renderLeaf(it, i, it.action);
      })}
    </div>
  );

  // Мобильный шит: разделы меню друг под другом, вложенные — аккордеоном
  const renderSheetItems = (items: Entry[], depth: number): React.ReactNode => (
    <div className={depth > 0 ? 'ml-3 border-l border-[var(--chrome-line)] pl-1' : ''}>
      {items.map((it, i) => {
        const key = `${depth}-${typeof it === 'object' && 'id' in it ? it.id : i}`;
        if ('sep' in it) return <div key={key} className="menu-sep" role="separator" />;
        if ('head' in it)
          return (
            <div key={key} className="menu-head">
              {it.head}
            </div>
          );
        if ('children' in it) {
          const expanded = subOpen === it.id;
          return (
            <div key={key}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setSubOpen(expanded ? null : it.id)}
                className="menu-item w-full min-h-[44px]"
              >
                <span className="w-4 shrink-0 inline-flex justify-center" aria-hidden="true">
                  {it.icon}
                </span>
                <span className="flex-1">{it.label}</span>
                <span aria-hidden="true" className="text-[var(--faint)]">
                  {expanded ? '▾' : '▸'}
                </span>
              </button>
              {expanded && renderSheetItems(it.children, depth + 1)}
            </div>
          );
        }
        return renderLeaf(it, key, runM(it.action), true);
      })}
    </div>
  );

  const mobileSheet = mOpen && (
    <div
      ref={sheetRef}
      className="fixed inset-0 z-[70] lg:hidden outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={t('menu.main')}
      tabIndex={-1}
    >
      <div className="absolute inset-0 bg-black/40" aria-hidden="true" onClick={closeSheet} />
      <div
        className="absolute left-2 right-2 rounded-2xl border border-[var(--chrome-line)] bg-[var(--chrome)] text-[var(--chrome-ink)] shadow-2xl flex flex-col"
        style={{ bottom: 'calc(8px + env(safe-area-inset-bottom))', maxHeight: '75dvh' }}
      >
        <div className="flex items-center gap-2 px-4 pt-3 pb-1 shrink-0">
          <span className="flex-1 text-[15px] font-semibold">{t('menu.main')}</span>
          <button
            type="button"
            className="nya-tbtn w-10 h-10"
            onClick={closeSheet}
            aria-label={t('ui.close')}
          >
            <IX />
          </button>
        </div>
        <div className="overflow-y-auto px-2 pb-3">
          {menus.map((m) => (
            <div key={m.id}>
              <div className="menu-head">{m.label}</div>
              {renderSheetItems(m.items, 0)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div
      ref={barRef}
      className={`nya-menubar h-11 shrink-0 flex items-center gap-1 px-3 border-b border-[var(--chrome-line)] bg-[var(--chrome)] text-[var(--chrome-ink)] z-20 select-none${showWindowControls ? ' electron-titlebar' : ''}`}
      role="menubar"
      aria-label={t('menu.main')}
    >
      {/* меню слева, частые действия — справа */}
      <div className="flex items-center min-w-0 shrink-0">
        {/* гамбургер: на телефоне текстовые меню скрыты — всё дублируется в шит */}
        <button
          type="button"
          className="nya-tbtn nya-tbtn-big nya-tbtn-burger"
          onClick={() => setMOpen(true)}
          aria-label={t('menu.main')}
          aria-expanded={mOpen}
          aria-haspopup="dialog"
        >
          <IMenu />
        </button>
        {menus.map((m) => (
          <div key={m.id} className="relative">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={open === m.id}
              className={`nya-mbtn ${open === m.id ? 'is-open' : ''}`}
              onClick={() => setOpen((v) => (v === m.id ? null : m.id))}
              onMouseEnter={() => {
                if (open !== null && open !== m.id) setOpen(m.id);
                setSubOpen(null);
              }}
            >
              {m.label}
            </button>
            {open === m.id && drop(m)}
          </div>
        ))}
      </div>
      <div
        className={`flex-1${showWindowControls ? ' electron-titlebar-drag' : ''}`}
        aria-hidden="true"
      />

      {/* частые действия — всегда под рукой */}
      <div
        className="flex items-center gap-0.5 shrink-0"
        data-electron-window-toolbar={showWindowControls || undefined}
        role="toolbar"
        aria-label={t('menu.edit')}
      >
        {!toolbarHidden.includes('undo') && (
          <button
            type="button"
            className="nya-tbtn nya-tbtn-big"
            onClick={undo}
            disabled={!canUndo}
            title={`${t('menu.undo')} · Ctrl+Z`}
            aria-label={t('menu.undo')}
          >
            <IUndo />
          </button>
        )}
        {!toolbarHidden.includes('redo') && (
          <button
            type="button"
            className="nya-tbtn nya-tbtn-big"
            onClick={redo}
            disabled={!canRedo}
            title={`${t('menu.redo')} · Ctrl+Shift+Z`}
            aria-label={t('menu.redo')}
          >
            <IRedo />
          </button>
        )}
        {!toolbarHidden.includes('recalc') && (
          <button
            type="button"
            className="nya-tbtn relative"
            onClick={recalc}
            title={`${t('menu.recalc')} · Ctrl+↵${errCount ? ` · ${t('calc.errors', { n: errCount })}` : ` · ${t('calc.ok')}`}`}
            aria-label={t('menu.recalc')}
          >
            <IRecalc />
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 inline-block w-1.5 h-1.5 rounded-full"
              style={{ background: errCount ? 'var(--danger)' : 'var(--ok)' }}
            />
          </button>
        )}
        {!toolbarHidden.includes('calcMode') && (
          <button
            type="button"
            className={`nya-tbtn relative${calcMode === 'manual' ? ' is-on' : ''}`}
            onClick={() => setCalcMode(calcMode === 'manual' ? 'auto' : 'manual')}
            title={calcMode === 'manual' ? t('menu.calcManual') : t('menu.calcAuto')}
            aria-label={calcMode === 'manual' ? t('menu.calcManual') : t('menu.calcAuto')}
            aria-pressed={calcMode === 'manual'}
          >
            {calcMode === 'manual' ? 'M' : 'A'}
            {(staleIds.length > 0 || calcStale) && (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 inline-block w-1.5 h-1.5 rounded-full"
                style={{ background: 'var(--warn)' }}
              />
            )}
          </button>
        )}
        {calcMode === 'manual' && !toolbarHidden.includes('calcNow') && (
          <button
            type="button"
            className="nya-tbtn relative"
            onClick={recalcNow}
            disabled={computeActive}
            title={`${t('menu.calcNowTitle')}${staleIds.length ? ` · ${t('menu.calcStale', { n: staleIds.length })}` : ''}`}
            aria-label={t('menu.calcNow')}
          >
            <IPlay />
            {staleIds.length > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 inline-block min-w-4 rounded-full px-1 text-center text-[10px] leading-4"
                style={{ background: 'var(--warn)', color: 'var(--chrome)' }}
              >
                {staleIds.length > 99 ? '99+' : staleIds.length}
              </span>
            )}
          </button>
        )}
        {!toolbarHidden.includes('sidebar') && (
          <button
            type="button"
            className={`nya-tbtn nya-tbtn-big ${sidebarOpen ? 'is-on' : ''}`}
            onClick={toggleSidebar}
            title={t('menu.sidebar')}
            aria-label={t('menu.sidebar')}
            aria-pressed={sidebarOpen}
          >
            <ISidebar />
          </button>
        )}
        {!toolbarHidden.includes('live') && (
          <button
            type="button"
            className={`nya-tbtn nya-tbtn-big ${liveConnected ? 'is-on' : ''}`}
            onClick={toggleLive}
            title={liveConnected ? t('live.on') : (liveError ?? t('live.off'))}
            aria-label={t('menu.liveSync')}
            aria-pressed={liveConnected}
          >
            <span
              aria-hidden="true"
              className="inline-block w-2 h-2 rounded-full"
              style={{ background: liveConnected ? 'var(--ok)' : 'var(--faint)' }}
            />
          </button>
        )}
        {!toolbarHidden.includes('theme') && (
          <button
            type="button"
            className="nya-tbtn nya-tbtn-big"
            onClick={toggleTheme}
            title={theme}
            aria-label={theme}
          >
            {THEMES.find((x) => x.id === theme)?.kind === 'light' ? <IMoon /> : <ISun />}
          </button>
        )}
        {showWindowControls && windowControls && (
          <>
            <div className="electron-titlebar-controls flex items-center -mr-3">
              <button
                type="button"
                className="electron-window-control"
                onClick={windowControls.minimize}
                title={t('window.minimize')}
                aria-label={t('window.minimize')}
              >
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M2 6h8" />
                </svg>
              </button>
              <button
                type="button"
                className="electron-window-control"
                onClick={windowControls.toggleMaximize}
                title={windowMaximized ? t('window.restore') : t('window.maximize')}
                aria-label={windowMaximized ? t('window.restore') : t('window.maximize')}
              >
                {windowMaximized ? (
                  <svg viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M4 2h6v6M8 4H2v6h6z" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 12 12" aria-hidden="true">
                    <rect x="2.5" y="2.5" width="7" height="7" />
                  </svg>
                )}
              </button>
              <button
                type="button"
                className="electron-window-control electron-window-control-close"
                onClick={windowControls.close}
                title={t('window.close')}
                aria-label={t('window.close')}
              >
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  <path d="m3 3 6 6m0-6L3 9" />
                </svg>
              </button>
            </div>
          </>
        )}
      </div>
      {mobileSheet}
      {liveDialogOpen && <LiveSyncDialog currentUrl={getLiveUrl()} onClose={closeLiveDialog} />}
    </div>
  );
}
