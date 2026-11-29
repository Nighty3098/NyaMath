import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildVisitPayload, trackVisit } from './analytics';

const base = {
  sessionId: 'sid-1',
  returning: false,
  tsClient: '2026-09-24T10:00:00.000Z',
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('buildVisitPayload', () => {
  it('отрезает #d= с содержимым листа из share-ссылки', () => {
    const p = buildVisitPayload({
      ...base,
      href: 'https://nyamath.vercel.app/?utm_source=tg#d=HUGEDOCDATA'.replace(
        'HUGEDOCDATA',
        'x'.repeat(5000),
      ),
      tz: 'Europe/Moscow',
      tzOffsetMin: -180,
    });
    expect(p.landing).toBe('https://nyamath.vercel.app/?utm_source=tg');
    expect(p.landing!.length).toBeLessThanOrEqual(300);
    expect(p.utm_source).toBe('tg');
    expect(p.tz).toBe('Europe/Moscow');
    expect(p.tz_offset_min).toBe(-180);
  });

  it('режет длинные referrer и проставляет returning', () => {
    const p = buildVisitPayload({
      ...base,
      href: 'https://nyamath.vercel.app/',
      referrer: `https://example.com/${'y'.repeat(1000)}`,
      returning: true,
    });
    expect(p.referrer!.length).toBeLessThanOrEqual(300);
    expect(p.returning).toBe(true);
  });

  it('терпит битый href без исключений', () => {
    const p = buildVisitPayload({ ...base, href: 'not a url at all' });
    expect(p.v).toBe(1);
    expect(typeof p.landing).toBe('string');
  });
});

describe('trackVisit', () => {
  it('отправляет хит при каждом вызове, даже в одной сессии вкладки', () => {
    vi.useFakeTimers();
    const session = new Map<string, string>();
    const local = new Map<string, string>();
    const sendBeacon = vi.fn(() => true);
    const nav = { doNotTrack: '0', sendBeacon, language: 'ru-RU' };
    vi.stubGlobal('window', {
      location: {
        hostname: 'nyamath.vercel.app',
        href: 'https://nyamath.vercel.app/',
        protocol: 'https:',
      },
      navigator: nav,
      screen: { width: 1920, height: 1080 },
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    });
    vi.stubGlobal('document', { readyState: 'complete', referrer: '' });
    vi.stubGlobal('navigator', nav);
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => session.get(k) ?? null,
      setItem: (k: string, v: string) => void session.set(k, v),
    });
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => local.get(k) ?? null,
      setItem: (k: string, v: string) => void local.set(k, v),
    });

    trackVisit();
    trackVisit();
    vi.advanceTimersByTime(2500);

    expect(sendBeacon).toHaveBeenCalledTimes(2);
    expect(session.has('nya_visit_sent')).toBe(false);
    expect(local.get('nya_seen')).toBe('1');
  });
});
