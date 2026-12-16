import type { ChildProcess } from 'node:child_process';

export const MCP_PORT: number;
export const MCP_LOG_MAX: number;

export function mcpEntry(o: {
  appPath: string;
  resourcesPath: string;
  isPackaged: boolean;
}): string;
export function mcpDbPath(o: {
  appPath: string;
  resourcesPath: string;
  isPackaged: boolean;
}): string;
export function mcpArgs(entry: string, port?: number): string[];
export function mcpEnv(
  base: Record<string, string | undefined>,
  o: { docPath: string; dbPath: string; port?: number },
): Record<string, string | undefined>;
export function portBusy(port: number, host?: string): Promise<boolean>;
export function startMcpService(o: {
  appPath: string;
  resourcesPath: string;
  isPackaged: boolean;
  userData: string;
  execPath: string;
  env?: Record<string, string | undefined>;
  port?: number;
}): Promise<{ child: ChildProcess; stop: () => void } | null>;
