/** Потоковая печать: SSE-дельты в реальном времени + результат после пересчёта. */
import { strict as assert } from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(here, '../dist/index.js');

let pass = 0;
const check = (cond, label) => {
  assert.ok(cond, `FAIL: ${label}`);
  pass++;
  console.log(`ok: ${label}`);
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });

// Один процесс: stdio-инструменты и SSE-шина должны быть в одной сессии.
const port = Number(process.env['STREAM_TEST_PORT'] ?? (await freePort()));
const base = `http://localhost:${port}`;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath, `--port=${port}`],
});
const client = new Client({ name: 'stream-test', version: '0.0.0' });
await client.connect(transport);
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
  return { isError: !!r.isError, data: JSON.parse(text) };
};

// SSE-слушатель: собираем только именованные кадры `stream`.
const frames = [];
const sseAbort = new AbortController();
const sseTask = (async () => {
  const res = await fetch(`${base}/events`, { signal: sseAbort.signal });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const frame = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const lines = frame.split('\n');
      const event = lines
        .find((l) => l.startsWith('event:'))
        ?.slice(6)
        .trim();
      const data = lines
        .find((l) => l.startsWith('data:'))
        ?.slice(5)
        .trim();
      if (event === 'stream' && data) frames.push(JSON.parse(data));
    }
  }
})();

try {
  // Ждём, пока SSE реально подключится (первый кадр — snapshot).
  await fetch(`${base}/status`);
  await new Promise((resolve) => setTimeout(resolve, 100));

  const text = 'stream_probe := 6*7';
  let r = await call('nya_stream_write', {
    kind: 'math',
    text,
    x: 80,
    y: 4200,
    chunkSize: 2,
    delayMs: 5,
  });
  check(!r.isError, `stream_write ok (${r.data.error ?? ''})`);
  check(r.data.rawInput === text, `rawInput assembled: ${r.data.rawInput}`);
  check(r.data.result === '42', `result returned to agent: ${r.data.result}`);
  check(r.data.streamed === Math.ceil(text.length / 2), 'chunk count');

  // Первая буква уже пришла в стартовом snapshot — в SSE остальные.
  const expected = Math.ceil(text.length / 2);
  const deadline = Date.now() + 3000;
  while (
    frames.filter((f) => f.op === 'append' && f.text).length < expected - 1 &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const appends = frames.filter((f) => f.op === 'append' && f.text);
  check(appends.length >= expected - 1, `SSE deltas received: ${appends.length}`);
  check(
    appends.map((f) => f.text).join('') === text.slice(2),
    `SSE deltas assemble to remaining "${text.slice(2)}"`,
  );
  check(
    appends.every((f, i) => i === 0 || f.seq > appends[i - 1].seq),
    'SSE seq monotonic',
  );

  r = await call('nya_wait_result', { id: r.data.id, timeoutMs: 1000 });
  check(!r.isError && r.data.result === '42', 'wait_result returns computed value');

  r = await call('nya_stream_append', {
    id: r.data.id,
    text: '\nstream_probe2 := 2+3',
    chunkSize: 40,
    delayMs: 0,
  });
  check(!r.isError && r.data.added === 1, 'stream_append without recalc');
  r = await call('nya_stream_end', { id: r.data.id });
  check(!r.isError && r.data.rawInput.includes('stream_probe2'), 'stream_end finalizes');

  r = await call('nya_focus', { id: r.data.id });
  check(!r.isError && r.data.ok === true, 'focus event accepted');
  const deadline2 = Date.now() + 2000;
  while (!frames.some((f) => f.op === 'focus') && Date.now() < deadline2) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  check(
    frames.some((f) => f.op === 'focus'),
    'focus SSE delta received',
  );
} finally {
  sseAbort.abort();
  await sseTask.catch(() => {});
  await client.close().catch(() => {});
}

console.log(`\nSTREAM PASS: ${pass} checks`);
