import { BrowserWindow, app, net, shell } from 'electron';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const REPO = 'Nighty3098/NyaMath';
const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const CHECK_TIMEOUT_MS = 10_000;

let selectedAsset = null;
let latestReleaseUrl = RELEASES_URL;
let lastDownloadedPath = null;
let downloadInFlight = null;

const userAgent = () => `NyaMath/${app.getVersion()}`;

/** Версия из package.json приложения (в packaged-режиме package.json внутри asar). */
export async function readAppVersion() {
  try {
    const pkg = JSON.parse(await readFile(resolve(app.getAppPath(), 'package.json'), 'utf8'));
    if (typeof pkg.version === 'string' && pkg.version) return pkg.version;
  } catch {
    /* fallback на версию, которую сообщает Electron */
  }
  return app.getVersion();
}

function parseVersion(value) {
  const clean = String(value ?? '')
    .trim()
    .replace(/^v/i, '');
  const [core, pre = ''] = clean.split(/[+-]/);
  const parts = String(core)
    .split('.')
    .slice(0, 3)
    .map((part) => Number.parseInt(part, 10) || 0);
  return { parts, pre };
}

/** -1 / 0 / 1: правая версия старше, равна, младше. */
export function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (let i = 0; i < 3; i++) {
    const diff = (a.parts[i] ?? 0) - (b.parts[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  if (a.pre === b.pre) return 0;
  if (!a.pre) return 1; // стабильная версия старше пререлиза
  if (!b.pre) return -1;
  return a.pre < b.pre ? -1 : 1;
}

const ARCH_ALIASES = {
  x64: ['x64', 'amd64', 'x86_64'],
  arm64: ['arm64', 'aarch64'],
  ia32: ['ia32', 'i386', 'x86'],
};

/**
 * Выбираем installer под текущую ОС/архитектуру. blockmap и yml-файлы
 * игнорируются: это служебные файлы обновления, а не установщики.
 */
export function pickAsset(assets, platform = process.platform, arch = process.arch) {
  const list = Array.isArray(assets) ? assets : [];
  const aliases = ARCH_ALIASES[arch] ?? [];

  const score = (asset) => {
    const name = String(asset?.name ?? '');
    const lower = name.toLowerCase();
    const ext = extname(lower);
    if (!asset?.browser_download_url || lower.endsWith('.blockmap')) return -1;

    let base;
    if (platform === 'win32') {
      if (ext !== '.exe') return -1;
      base = 4;
    } else if (platform === 'darwin') {
      if (ext === '.dmg') base = 4;
      else if (ext === '.zip') base = 1;
      else return -1;
    } else if (platform === 'linux') {
      if (ext === '.appimage') base = 4;
      else if (ext === '.deb') base = 2;
      else return -1;
    } else {
      return -1;
    }

    const archMatch = aliases.some((alias) => lower.includes(alias));
    return base + (archMatch ? 2 : 0);
  };

  let best = null;
  let bestScore = 0;
  for (const asset of list) {
    const value = score(asset);
    if (value > bestScore) {
      best = asset;
      bestScore = value;
    }
  }
  return best;
}

function isReleaseDownloadUrl(value) {
  try {
    const url = new URL(String(value));
    return (
      url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      url.pathname.startsWith(`/${REPO}/releases/download/`)
    );
  } catch {
    return false;
  }
}

function cleanNotes(body) {
  return String(body ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/[#*>`_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

function sendProgress(percent) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send('updater:download-progress', percent);
  }
}

/** Проверка GitHub Releases/latest. Ошибки сети/API молча игнорируются. */
export async function checkForUpdate() {
  selectedAsset = null;
  lastDownloadedPath = null;
  latestReleaseUrl = RELEASES_URL;

  const currentVersion = await readAppVersion();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  let release;
  try {
    const response = await net.fetch(API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': userAgent(),
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    release = await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }

  const latestVersion = String(release?.tag_name ?? release?.name ?? '');
  if (!latestVersion || compareVersions(latestVersion, currentVersion) <= 0) return null;

  const asset = pickAsset(release?.assets);
  if (asset && isReleaseDownloadUrl(asset.browser_download_url)) selectedAsset = asset;
  if (release?.html_url && String(release.html_url).startsWith(`https://github.com/${REPO}/`)) {
    latestReleaseUrl = String(release.html_url);
  }

  return {
    currentVersion,
    latestVersion: latestVersion.replace(/^v/i, ''),
    releaseUrl: latestReleaseUrl,
    notes: cleanNotes(release?.body),
    asset: selectedAsset
      ? { name: selectedAsset.name, size: Number(selectedAsset.size) || null }
      : null,
  };
}

/** Скачивание установщика в папку Downloads с прогрессом и проверкой SHA-256 из релиза. */
export function downloadUpdate() {
  if (!selectedAsset || !isReleaseDownloadUrl(selectedAsset.browser_download_url)) {
    return Promise.reject(new Error('No suitable release asset for this platform'));
  }
  if (downloadInFlight) return downloadInFlight;
  downloadInFlight = doDownload().finally(() => {
    downloadInFlight = null;
  });
  return downloadInFlight;
}

async function doDownload() {
  const fileName = basename(String(selectedAsset.name));
  const downloadsDir = resolve(app.getPath('downloads'));
  await mkdir(downloadsDir, { recursive: true });
  const target = join(downloadsDir, fileName);
  const temp = `${target}.part`;
  await rm(temp, { force: true });

  const response = await net.fetch(selectedAsset.browser_download_url, {
    headers: { 'User-Agent': userAgent() },
    redirect: 'follow',
  });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (HTTP ${response.status})`);
  }

  const total = Number(response.headers.get('content-length')) || Number(selectedAsset.size) || 0;
  const hash = createHash('sha256');
  let received = 0;
  let lastPercent = -1;
  const counted = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      hash.update(chunk);
      const percent = total > 0 ? Math.min(100, Math.floor((received * 100) / total)) : 0;
      if (percent !== lastPercent) {
        lastPercent = percent;
        sendProgress(percent);
      }
      callback(null, chunk);
    },
  });

  try {
    await pipeline(Readable.fromWeb(response.body), counted, createWriteStream(temp));
    const actual = hash.digest('hex');
    const expected = String(selectedAsset.digest ?? '')
      .replace(/^sha256:/i, '')
      .toLowerCase();
    if (expected && actual !== expected) {
      throw new Error('SHA-256 checksum mismatch');
    }
    await rm(target, { force: true });
    await rename(temp, target);
    if (process.platform === 'linux' && fileName.toLowerCase().endsWith('.appimage')) {
      await chmod(target, 0o755);
    }
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }

  sendProgress(100);
  lastDownloadedPath = target;
  return target;
}

/** Запуск скачанного установщика (только из папки загрузок и только после check/download). */
export async function launchUpdate(filePath = lastDownloadedPath) {
  const downloadsDir = resolve(app.getPath('downloads'));
  const path = resolve(String(filePath ?? ''));
  const insideDownloads = relative(downloadsDir, path);
  if (
    !lastDownloadedPath ||
    path !== resolve(lastDownloadedPath) ||
    !insideDownloads ||
    insideDownloads.startsWith('..') ||
    isAbsolute(insideDownloads)
  ) {
    throw new Error('Invalid update file path');
  }
  const error = await shell.openPath(path);
  if (error) throw new Error(error);
}
