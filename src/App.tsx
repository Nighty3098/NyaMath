import { useCallback, useEffect, useRef, useState } from 'react';
import MenuBar from './components/MenuBar';
import Canvas from './components/Canvas';
import ProblemsPanel from './components/ProblemsPanel';
import StatusBar from './components/StatusBar';
import WelcomeModal from './components/WelcomeModal';
import UpdateModal from './components/UpdateModal';
import DocxImportDialog from './components/DocxImportDialog';
import UiOverlays from './components/UiOverlays';
import UnifiedPalette from './components/UnifiedPalette';
import DetachedTabWindow from './components/DetachedTabWindow';
import VariableNavigator from './components/VariableNavigator';
import InspectorPanel from './components/InspectorPanel';
import ReferenceBook from './components/ReferenceBook';
import AnimationPanel from './components/AnimationPanel';
import CodeExportDialog from './components/CodeExportDialog';
import FormulaSolverDialog from './components/FormulaSolverDialog';
import InputFormDialog from './components/InputFormDialog';
import { useCanvasStore, type PaletteTab } from './store/canvasStore';
import { ask, notify } from './store/uiStore';
import { saveDocument } from './lib/saveDocument';
import { installPrintCleanup } from './lib/print';
import { parseCpd, parseSmXml, type ImportResult } from './lib/importDoc';
import { parseDocxFile, type DocxParseResult } from './lib/docxImport';
import { parseMathcadFile } from './lib/mathcadFile';
import { parseTable } from './lib/tableIO';
import { classifyPaste } from './lib/smartPaste';
import { connectLive, isLocalLiveUrl, setLiveUrl } from './lib/liveSync';
import {
  clearShareParamFromUrl,
  decodeShareParam,
  readLangFromUrl,
  readCalcPrecisionFromUrl,
  readShareParamFromUrl,
  readTemplateFromUrl,
} from './lib/share';
import { t } from './i18n';

const DROP_EXTS = new Set([
  '.json',
  '.sm',
  '.cpd',
  '.csv',
  '.tsv',
  '.txt',
  '.xmcd',
  '.xmcdz',
  '.mcdx',
  '.docx',
]);
const MAX_IMPORT_BYTES = 16 * 1024 * 1024;

function notesText(notes: string[]): string {
  if (!notes.length) return '';
  const head = notes.slice(0, 12).join('\n');
  const tail = notes.length > 12 ? `\n… (+${notes.length - 12})` : '';
  return t('import.notes', { notes: head + tail });
}

export default function App() {
  const theme = useCanvasStore((s) => s.theme);
  const lang = useCanvasStore((s) => s.lang);
  const hasBlocks = useCanvasStore((s) => Object.keys(s.blocks).length > 0);
  const inspectorOpen = useCanvasStore((s) => s.inspectorOpen);
  const projectorMode = useCanvasStore((s) => s.projectorMode);
  const referenceOpen = useCanvasStore((s) => s.referenceOpen);
  const animOpen = useCanvasStore((s) => s.animOpen);
  const codeExportOpen = useCanvasStore((s) => s.codeExportOpen);
  const formulaSolverOpen = useCanvasStore((s) => s.formulaSolverOpen);
  const inputFormOpen = useCanvasStore((s) => s.inputFormOpen);
  const nativeMacMenu = window.nyaElectron?.platform === 'darwin';
  const loadDocument = useCanvasStore((s) => s.loadDocument);
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  const [welcomeForced, setWelcomeForced] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [docxPending, setDocxPending] = useState<{ name: string; parsed: DocxParseResult } | null>(
    null,
  );
  const fileRef = useRef<HTMLInputElement>(null);
  // вкладки, вытянутые в отдельные окна (показываем только включённые источники)
  const detachedTabs = useCanvasStore((s) => s.detachedTabs);
  const paletteOpen = useCanvasStore((s) => s.paletteOpen);
  const formulaPaletteOpen = useCanvasStore((s) => s.formulaPaletteOpen);
  const constPaletteOpen = useCanvasStore((s) => s.constPaletteOpen);
  const elemPaletteOpen = useCanvasStore((s) => s.elemPaletteOpen);
  const scopeMonOpen = useCanvasStore((s) => s.scopeMonOpen);
  const detachedVisible = detachedTabs.filter((id: PaletteTab) =>
    id === 'functions'
      ? paletteOpen
      : id === 'formulas'
        ? formulaPaletteOpen
        : id === 'constants'
          ? constPaletteOpen
          : id === 'elements'
            ? elemPaletteOpen
            : scopeMonOpen,
  );
  // пристыкованные вынесенные вкладки живут во flex-ряду (слева/справа от холста),
  // плавающие — окнами поверх всего
  const detachedSide = useCanvasStore((s) => s.detachedSide);
  const sideOf = (id: PaletteTab): 'left' | 'right' | 'float' => detachedSide[id] ?? 'float';
  const leftDetached = detachedVisible.filter((id) => sideOf(id) === 'left');
  const rightDetached = detachedVisible.filter((id) => sideOf(id) === 'right');
  const floatDetached = detachedVisible.filter((id) => sideOf(id) === 'float');

  // Проверка обновления при запуске desktop-приложения (только в Electron).
  useEffect(() => {
    const updater = window.nyaElectron?.updater;
    if (!updater) return;
    let cancelled = false;
    void updater
      .check()
      .then((info) => {
        if (!cancelled && info) setUpdateInfo(info);
      })
      .catch(() => {
        // сеть недоступна — работаем без уведомления
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Смена темы без «смазывания»: глушим транзишены на один кадр
  useEffect(() => {
    const style = document.createElement('style');
    style.append(document.createTextNode('*,*::before,*::after{transition:none !important}'));
    document.head.append(style);
    document.documentElement.dataset.theme = theme;
    const _flush = document.body.offsetHeight;
    void _flush;
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => style.remove()));
    return () => {
      cancelAnimationFrame(raf);
      style.remove();
    };
  }, [theme]);

  // Язык интерфейса: <html lang> для скринридеров/поиска
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Глобальные шорткаты: Ctrl+S — сохранить, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y — undo/redo.
  // Слушатель в capture-фазе на window: срабатывает раньше редакторов блоков.
  // e.code вместо e.key — работает в любой раскладке (KeyS = Ctrl+С в русской).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      // Ctrl+Alt+клавиша — ввод спецсимволов в некоторых раскладках, не перехватываем
      if (e.altKey) return;
      const inField =
        e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (e.code === 'KeyS') {
        e.preventDefault();
        // зажатый Ctrl+S не должен спамить диалогами сохранения
        if (e.repeat) return;
        const state = useCanvasStore.getState();
        void saveDocument(state.blocks, state.calcPrecision);
      } else if (e.code === 'KeyZ' && !e.shiftKey) {
        // в поле ввода — нативный undo текста
        if (inField) return;
        e.preventDefault();
        useCanvasStore.getState().undo();
      } else if ((e.code === 'KeyZ' && e.shiftKey) || e.code === 'KeyY') {
        if (inField) return;
        e.preventDefault();
        useCanvasStore.getState().redo();
      } else if (e.code === 'KeyK') {
        // Ctrl+K — навигатор переменных листа (в полях тоже работает)
        e.preventDefault();
        if (e.repeat) return;
        setNavigatorOpen((v) => !v);
      } else if (e.code === 'KeyJ') {
        // Ctrl+J — телеметрия переменных (пульт)
        e.preventDefault();
        if (e.repeat) return;
        useCanvasStore.getState().toggleScopeMon();
      } else if (e.code === 'KeyM' && e.shiftKey) {
        // Ctrl+Shift+M — панель проблем (работает и в полях)
        e.preventDefault();
        if (e.repeat) return;
        setProblemsOpen((v) => !v);
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        // Ctrl+Enter — пересчитать (Thistle-паттерн ⌘⏎); в полях — нативный Enter редактора
        if (inField) return;
        e.preventDefault();
        if (e.repeat) return;
        const st = useCanvasStore.getState();
        if (st.calcMode === 'manual') st.recalcNow();
        else st.recalc();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Перед печатью коммитим открытый редактор (blur → finishEdit),
  // иначе печатается пустой textarea вместо формулы.
  // Ctrl+P / системная печать в обход меню — по умолчанию цвет темы;
  // afterprint сбрасывает data-print, чтобы ч/б не прилипал к экрану.
  useEffect(() => installPrintCleanup(), []);

  // TimeTravel: тихий автоснапшот раз в минуту (кольцо 20 в localStorage).
  useEffect(() => {
    const id = setInterval(() => {
      try {
        useCanvasStore.getState().snapshotNow(false);
      } catch {
        /* ignore */
      }
    }, 60000);
    return () => clearInterval(id);
  }, []);

  // Входящая share-ссылка: `&lang=` применяем сразу (и в localStorage),
  // `#t=…` (пример) или `#d=…` (данные) — грузим лист, справку не показываем.
  const [shareIncoming, setShareIncoming] = useState(
    () => readTemplateFromUrl() !== null || readShareParamFromUrl() !== null,
  );
  useEffect(() => {
    const incomingLang = readLangFromUrl();
    if (incomingLang) useCanvasStore.getState().setLang(incomingLang);
    const incomingPrecision = readCalcPrecisionFromUrl();
    let cancelled = false;
    void (async () => {
      const tpl = readTemplateFromUrl();
      if (tpl) {
        const st = useCanvasStore.getState();
        if (Object.keys(st.blocks).length > 0 && !(await ask(t('share.overwrite')))) {
          if (!cancelled) {
            clearShareParamFromUrl();
            setShareIncoming(false);
          }
          return;
        }
        if (cancelled) return;
        if (tpl === 'ex20') st.loadTestScenario();
        else st.loadAdvancedDemo();
        if (incomingPrecision) st.setCalcPrecision(incomingPrecision);
        clearShareParamFromUrl();
        setShareIncoming(false);
        notify(t('share.loaded', { n: Object.keys(useCanvasStore.getState().blocks).length }));
        return;
      }
      const param = readShareParamFromUrl();
      if (!param) {
        if (!cancelled) setShareIncoming(false);
        return;
      }
      try {
        const data = await decodeShareParam(param);
        if (cancelled) return;
        const cur = useCanvasStore.getState().blocks;
        if (Object.keys(cur).length > 0 && !(await ask(t('share.loaded', { n: data.length })))) {
          if (!cancelled) {
            clearShareParamFromUrl();
            setShareIncoming(false);
          }
          return;
        }
        if (cancelled) return;
        const doc = incomingPrecision ? { blocks: data, calcPrecision: incomingPrecision } : data;
        const r = useCanvasStore.getState().loadDocument(doc);
        clearShareParamFromUrl();
        setShareIncoming(false);
        notify(r.ok ? t('share.loaded', { n: data.length }) : r.message);
      } catch {
        if (!cancelled) {
          clearShareParamFromUrl();
          setShareIncoming(false);
          notify(t('share.badLink'));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openFile = useCallback(
    (f: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result));
          const r = loadDocument(data);
          notify(r.message);
        } catch {
          notify(t('app.badJson'));
        }
      };
      reader.readAsText(f);
    },
    [loadDocument],
  );

  /** Единая точка входа для файла — из пикера и из drag&drop. */
  const importFile = useCallback(
    async (f: File) => {
      const lc = f.name.toLowerCase();
      const ext = lc.includes('.') ? lc.slice(lc.lastIndexOf('.')) : '';
      if (ext === '.json') {
        openFile(f);
        return;
      }
      if (!DROP_EXTS.has(ext)) {
        notify(t('import.unsupported', { ext: ext || '—' }));
        return;
      }
      if (f.size > MAX_IMPORT_BYTES) {
        notify(t('import.failed', { name: f.name, error: 'file too large (>16 MB)' }));
        return;
      }
      try {
        if (ext === '.docx') {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const parsed = await parseDocxFile(bytes);
          if (!parsed.items.length) {
            notify(t('import.empty', { notes: notesText(parsed.notes) }));
            return;
          }
          setDocxPending({ name: f.name, parsed });
          return;
        }
        if (ext === '.csv' || ext === '.tsv' || ext === '.txt') {
          const text = await f.text();
          const rows = parseTable(text);
          const ok = useCanvasStore.getState().importCsvMatrix(text);
          notify(
            ok ? t('csv.imported', { n: rows.length, m: rows[0]?.length ?? 0 }) : t('csv.failed'),
          );
          return;
        }
        const bytes = new Uint8Array(await f.arrayBuffer());
        let parsed: ImportResult;
        if (ext === '.xmcd' || ext === '.xmcdz' || ext === '.mcdx') {
          parsed = await parseMathcadFile(bytes, f.name);
        } else {
          const text = new TextDecoder('utf-8').decode(bytes);
          parsed = ext === '.sm' ? parseSmXml(text) : parseCpd(text);
        }
        if (!parsed.blocks.length) {
          notify(t('import.empty', { notes: notesText(parsed.notes) }));
          return;
        }
        if (parsed.blocks.length > 500) {
          notify(t('import.tooMany', { n: parsed.blocks.length }));
          return;
        }
        const n = useCanvasStore.getState().appendImportedBlocks(parsed.blocks);
        notify(t('import.ok', { n, notes: notesText(parsed.notes) }));
      } catch (e) {
        notify(
          t('import.failed', { name: f.name, error: e instanceof Error ? e.message : String(e) }),
        );
      }
    },
    [openFile],
  );

  // Внешний drag&drop файлов — слушаем на window, чтобы работало поверх холста,
  // панелей и любых модальных окон. Счётчик depth гасит мерцание при переходе
  // между вложенными элементами.
  const [dragActive, setDragActive] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent): boolean =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragActive(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragActive(false);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragActive(false);
      const f = e.dataTransfer?.files?.[0];
      if (f) void importFile(f);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [importFile]);

  // Умная вставка из буфера: LaTeX/OMML/таблица → блок в точке прицела.
  // В полях ввода не вмешиваемся — там своя обработка (MathBlockView).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const data = e.clipboardData;
      if (!data) return;
      const text = data.getData('text/plain');
      const html = data.getData('text/html');
      if (!text.trim() && !html.trim()) return;
      const sp = classifyPaste(text, html);
      const st = useCanvasStore.getState();
      const { x, y } = st.cross;
      if (!sp) {
        if (!text.trim()) return;
        e.preventDefault();
        st.addTextBlock(x, y, text, false);
        st.nudgeCross(0, 160);
        return;
      }
      e.preventDefault();
      const allNumeric =
        sp.rows?.every((r) => r.every((c) => c === null || typeof c === 'number')) ?? false;
      if (sp.source === 'latex' || sp.source === 'omml') {
        if (sp.math) st.addBlock(x, y, sp.math, false);
      } else if (sp.source === 'markdown-table') {
        if (sp.math && allNumeric) st.addBlock(x, y, `M := ${sp.math}`, false);
        else st.addTextBlock(x, y, sp.markdown ?? text, false);
      } else if (sp.math) {
        st.addBlock(x, y, `M := ${sp.math}`, false);
      } else {
        st.addTextBlock(x, y, text, false);
      }
      st.nudgeCross(0, 160);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Electron поднимает локальную MCP/live-sync шину: подключаемся к ней сразу,
  // если пользователь не выбрал удалённый сервер.
  useEffect(() => {
    const api = window.nyaElectron;
    if (!api?.localMcpUrl) return;
    let cancelled = false;
    void api.localMcpUrl().then((url) => {
      if (!url || cancelled) return;
      const st = useCanvasStore.getState();
      if (st.liveConnected || !isLocalLiveUrl(st.liveUrl)) return;
      setLiveUrl(url);
      connectLive();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const closeWelcome = () => {
    setWelcomeForced(false);
    setWelcomeDismissed(true);
  };
  const closeUpdate = useCallback(() => setUpdateInfo(null), []);
  const showWelcome =
    !updateInfo && (welcomeForced || (!welcomeDismissed && !shareIncoming && !hasBlocks));

  return (
    <div
      className="nya-app h-screen w-screen flex flex-col overflow-hidden"
      data-projector={projectorMode ? 'on' : undefined}
    >
      {/* шапка печатного отчёта: на экране скрыта, заполняется в beforeprint */}
      <div id="nya-print-head" className="nya-print-head" aria-hidden="true">
        <div data-ph="title" className="nya-print-title" />
        <div data-ph="sub" className="nya-print-sub" />
      </div>
      <div className={nativeMacMenu ? 'hidden' : undefined}>
        <MenuBar
          onOpenFile={() => fileRef.current?.click()}
          onShowWelcome={() => setWelcomeForced(true)}
          onOpenNavigator={() => setNavigatorOpen(true)}
          onOpenProblems={() => setProblemsOpen((v) => !v)}
        />
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".json,.sm,.cpd,.csv,.tsv,.txt,.xmcd,.xmcdz,.mcdx,.docx,application/json,text/plain,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importFile(f);
          e.target.value = '';
        }}
      />
      {/* рабочая зона: док-панели слева + единое окно + холст + док-панели справа */}
      <div className="nya-workspace flex-1 flex flex-row min-h-0 min-w-0">
        {!projectorMode &&
          leftDetached.map((tab) => (
            <DetachedTabWindow key={tab} tab={tab} onOpenNavigator={() => setNavigatorOpen(true)} />
          ))}
        {!projectorMode && <UnifiedPalette onOpenNavigator={() => setNavigatorOpen(true)} />}
        <div className="flex-1 relative flex flex-col min-h-0 min-w-0" style={{ order: 2 }}>
          <Canvas />
        </div>
        {!projectorMode &&
          rightDetached.map((tab) => (
            <DetachedTabWindow key={tab} tab={tab} onOpenNavigator={() => setNavigatorOpen(true)} />
          ))}
        {inspectorOpen && !projectorMode && <InspectorPanel />}
      </div>
      {animOpen && <AnimationPanel />}
      {problemsOpen && !projectorMode && <ProblemsPanel onClose={() => setProblemsOpen(false)} />}
      <StatusBar onOpenNavigator={() => setNavigatorOpen(true)} />
      {/* вынесенные вкладки — отдельные окна поверх всего */}
      {!projectorMode &&
        floatDetached.map((tab) => (
          <DetachedTabWindow key={tab} tab={tab} onOpenNavigator={() => setNavigatorOpen(true)} />
        ))}
      {/* Ctrl+K: навигатор переменных листа */}
      {navigatorOpen && <VariableNavigator onClose={() => setNavigatorOpen(false)} />}
      {referenceOpen && <ReferenceBook />}
      {codeExportOpen && <CodeExportDialog />}
      {formulaSolverOpen && <FormulaSolverDialog />}
      {inputFormOpen && <InputFormDialog />}
      {dragActive && (
        <div className="nya-drop-overlay" aria-live="polite">
          <div className="nya-drop-card">
            <div className="nya-drop-title">{t('drop.active')}</div>
            <div className="nya-drop-sub">{t('drop.hint')}</div>
          </div>
        </div>
      )}
      {showWelcome && (
        <WelcomeModal onClose={closeWelcome} onOpenFile={() => fileRef.current?.click()} />
      )}
      {updateInfo && <UpdateModal info={updateInfo} onClose={closeUpdate} />}
      {docxPending && (
        <DocxImportDialog
          fileName={docxPending.name}
          parsed={docxPending.parsed}
          onClose={() => setDocxPending(null)}
        />
      )}
      <UiOverlays />
    </div>
  );
}
