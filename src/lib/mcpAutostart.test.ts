import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { MCP_PORT, mcpArgs, mcpDbPath, mcpEntry, mcpEnv } from '../../electron/mcpService.mjs';

describe('MCP autostart helpers', () => {
  it('путь к серверу: разработка и упакованное приложение', () => {
    expect(mcpEntry({ appPath: 'C:/app', resourcesPath: 'C:/res', isPackaged: false })).toBe(
      resolve('C:/app', 'mcp', 'dist', 'index.js'),
    );
    expect(mcpEntry({ appPath: 'C:/app', resourcesPath: 'C:/res', isPackaged: true })).toBe(
      resolve('C:/res', 'mcp', 'index.js'),
    );
  });

  it('путь к БД: public в разработке, resources в упакованном', () => {
    expect(mcpDbPath({ appPath: 'C:/app', resourcesPath: 'C:/res', isPackaged: false })).toBe(
      resolve('C:/app', 'public', 'NyaMath.db'),
    );
    expect(mcpDbPath({ appPath: 'C:/app', resourcesPath: 'C:/res', isPackaged: true })).toBe(
      resolve('C:/res', 'NyaMath.db'),
    );
  });

  it('аргументы: http-only и порт', () => {
    expect(mcpArgs('srv.js')).toEqual(['srv.js', '--http-only', `--port=${MCP_PORT}`]);
    expect(mcpArgs('srv.js', 4000)).toEqual(['srv.js', '--http-only', '--port=4000']);
  });

  it('окружение: loopback, документ, БД, Electron как Node', () => {
    expect(
      mcpEnv({ KEEP: '1' }, { docPath: 'd.json', dbPath: 'db.sqlite', port: 4000 }),
    ).toMatchObject({
      KEEP: '1',
      ELECTRON_RUN_AS_NODE: '1',
      NYAMATH_DOC: 'd.json',
      NYAMATH_DB: 'db.sqlite',
      NYAMATH_PORT: '4000',
      NYAMATH_HOST: '127.0.0.1',
      NYAMATH_HTTP_ONLY: '1',
    });
  });
});
