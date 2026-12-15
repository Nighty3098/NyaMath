interface NativeMenuItem {
  id?: string;
  label?: string;
  type?: 'normal' | 'separator';
  enabled?: boolean;
  checked?: boolean;
  accelerator?: string;
  submenu?: NativeMenuItem[];
}

interface NativeMenu {
  label: string;
  items: NativeMenuItem[];
}

interface NativeMenuTemplate {
  editLabel: string;
  undoLabel: string;
  redoLabel: string;
  menus: NativeMenu[];
}

interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  notes: string;
  asset: { name: string; size: number | null } | null;
}

interface Window {
  nyaElectron?: {
    platform: NodeJS.Platform;
    /** URL локального MCP/live-sync сервиса, если он запущен приложением. */
    localMcpUrl?: () => Promise<string | null>;
    setNativeMenu: (template: NativeMenuTemplate) => void;
    onNativeMenuAction: (callback: (id: string) => void) => () => void;
    updater: {
      check: () => Promise<UpdateInfo | null>;
      download: () => Promise<string>;
      launch: (filePath: string) => Promise<void>;
      onDownloadProgress: (callback: (percent: number) => void) => () => void;
    };
    windowControls: {
      getMaximized: () => Promise<boolean>;
      minimize: () => void;
      toggleMaximize: () => void;
      close: () => void;
      onMaximizedChange: (callback: (maximized: boolean) => void) => () => void;
    };
  };
}
