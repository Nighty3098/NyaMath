/**
 * mcpService — фоновый MCP/live-sync сервис для Electron-приложения.
 *
 * Запускается при старте окна (только десктоп, не сайт), слушает loopback
 * 127.0.0.1:3777 и даёт агенту и приложению общий документ по SSE.
 * В упакованной сборке сервер лежит в resources/mcp (extraResources),
 * в разработке — в mcp/dist. Уже занятый порт (например, `npm run dev`)
 * не трогаем: второй экземпляр не нужен.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, statSync, truncateSync } from 'node:fs';
import { connect } from 'node:net';
import { resolve } from 'node:path';

export const MCP_PORT = 3777;
/** Больше мегабайта лог не держим. */
export const MCP_LOG_MAX = 1024 * 1024;

/** Путь к собранному серверу: resources/mcp (packaged) или mcp/dist (dev). */
export function mcpEntry({ appPath, resourcesPath, isPackaged }) {
  return isPackaged
    ? resolve(resourcesPath, 'mcp', 'index.js')
    : resolve(appPath, 'mcp', 'dist', 'index.js');
}

/** NyaMath.db для MCP: extraResources в упакованном, public/ в разработке. */
export function mcpDbPath({ appPath, resourcesPath, isPackaged }) {
  return isPackaged
    ? resolve(resourcesPath, 'NyaMath.db')
    : resolve(appPath, 'public', 'NyaMath.db');
}

/** Аргументы: только HTTP-шина, stdio-клиента у фонового процесса нет. */
export function mcpArgs(entry, port = MCP_PORT) {
  return [entry, '--http-only', `--port=${port}`];
}

/** Окружение: Electron как Node, loopback, документ и БД в userData/ресурсах. */
export function mcpEnv(base, { docPath, dbPath, port = MCP_PORT }) {
  return {
    ...base,
    ELECTRON_RUN_AS_NODE: '1',
    NYAMATH_DOC: docPath,
    NYAMATH_DB: dbPath,
    NYAMATH_PORT: String(port),
    NYAMATH_HOST: '127.0.0.1',
    NYAMATH_HTTP_ONLY: '1',
  };
}

/** true — порт уже слушает кто-то другой (второй сервер не поднимаем). */
export function portBusy(port, host = '127.0.0.1') {
  return new Promise((done) => {
    const socket = connect({ port, host });
    let settled = false;
    const finish = (busy) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      done(busy);
    };
    socket.setTimeout(400);
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('timeout', () => finish(false));
  });
}

/**
 * Запустить сервис в фоне. null — нечего запускать (нет сборки) или порт занят.
 * @returns {Promise<{ child: import('node:child_process').ChildProcess, stop: () => void } | null>}
 */
export async function startMcpService({
  appPath,
  resourcesPath,
  isPackaged,
  userData,
  execPath,
  env = process.env,
  port = MCP_PORT,
}) {
  const entry = mcpEntry({ appPath, resourcesPath, isPackaged });
  if (!existsSync(entry)) return null;
  if (await portBusy(port)) return null;
  const dbPath = mcpDbPath({ appPath, resourcesPath, isPackaged });

  const logFile = resolve(userData, 'mcp.log');
  try {
    if (existsSync(logFile) && statSync(logFile).size > MCP_LOG_MAX) truncateSync(logFile, 0);
  } catch {
    /* лог не критичен */
  }
  const log = createWriteStream(logFile, { flags: 'a' });
  const child = spawn(execPath, mcpArgs(entry, port), {
    env: mcpEnv(env, {
      docPath: resolve(userData, 'nyamath-doc.json'),
      dbPath,
      port,
    }),
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  child.stderr?.pipe(log);
  child.on('error', (e) => log.write(`[mcp] spawn error: ${e.message}\n`));
  child.on('exit', (code) => {
    log.write(`[mcp] exit ${code}\n`);
    log.end();
  });
  return {
    child,
    stop() {
      try {
        child.kill();
      } catch {
        /* уже завершён */
      }
    },
  };
}
