import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/hit';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function request(): Request {
  return new Request('https://nyamath.vercel.app/api/hit', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.7',
      'user-agent': 'vitest',
    },
    body: JSON.stringify({
      v: 1,
      landing: 'https://nyamath.vercel.app/',
      ts_client: '2026-11-29T00:00:00.000Z',
      returning: true,
    }),
  });
}

describe('/api/hit', () => {
  it('шлёт в Telegram при каждом POST, включая повторного посетителя', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
    vi.stubEnv('TELEGRAM_CHAT_ID', '123');
    const send = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response('{}', { status: 200 }),
    );
    vi.stubGlobal('fetch', send);

    await handler(request());
    await handler(request());

    expect(send).toHaveBeenCalledTimes(2);
    expect(String(send.mock.calls[0]?.[0])).toContain(
      'https://api.telegram.org/bottest-token/sendMessage',
    );
  });
});
