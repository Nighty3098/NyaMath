#!/usr/bin/env node
/**
 * Отчёт покрытия функций Mathcad в NyaMath.
 *
 * Каталог `db/mathcad-functions.json` (776 функций Mathcad 15/Prime) сверяется
 * с фактическим использованием в переданных листах `.xmcd`/`.mcdx`/`.sm`.
 * Печатает Markdown в stdout; можно сохранить в файл через `--out <path>`.
 *
 *   node scripts/mathcad-coverage.mjs
 *   node scripts/mathcad-coverage.mjs path/to/lab1.xmcd path/to/lab2.xmcd
 *   node scripts/mathcad-coverage.mjs --out coverage.md file.xmcd
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
let outFile = null;
const files = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--out') outFile = argv[++i] ?? null;
  else files.push(argv[i]);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'db/mathcad-functions.json'), 'utf8'));
const functions = catalog.functions ?? [];
const index = new Map();
for (const f of functions) {
  index.set(f.name, f);
  if (!index.has(f.name.toLowerCase())) index.set(f.name.toLowerCase(), f);
}

const statusOf = (name) => index.get(name) ?? index.get(name.toLowerCase());
const counts = { native: 0, implemented: 0, alias: 0, unsupported: 0, unknown: 0 };
for (const f of functions) counts[f.status] = (counts[f.status] ?? 0) + 1;
const total = functions.length;
const covered = counts.native + counts.implemented + counts.alias;

const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) : '0.0');

const lines = [];
lines.push('# Mathcad function coverage', '');
lines.push(
  `Catalog: **${total}** functions · covered **${covered}** (${pct(covered, total)}%) · ` +
    `native ${counts.native}, implemented ${counts.implemented}, alias ${counts.alias}, unsupported ${counts.unsupported}`,
  '',
);

const categories = new Map();
for (const f of functions) {
  const c = categories.get(f.category) ?? { total: 0, covered: 0 };
  c.total++;
  if (f.status !== 'unsupported') c.covered++;
  categories.set(f.category, c);
}
lines.push(
  '## By category',
  '',
  '| Category | Total | Covered | Gap |',
  '| --- | ---: | ---: | ---: |',
);
for (const [cat, c] of [...categories.entries()].sort((a, b) => b[1].total - a[1].total)) {
  lines.push(`| ${cat || '—'} | ${c.total} | ${c.covered} | ${c.total - c.covered} |`);
}
lines.push('');

if (files.length) {
  const usage = new Map();
  const defined = new Set();
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    // Пользовательские функции: <ml:define><ml:function><ml:id>f</ml:id>…
    for (const m of text.matchAll(/<ml:function\b[^>]*>\s*<ml:id\b[^>]*>([^<]+)<\/ml:id>/g)) {
      defined.add(m[1].trim());
    }
    // Вызовы функций: <ml:apply><ml:id>name</ml:id>
    for (const m of text.matchAll(/<ml:apply\b[^>]*>\s*<ml:id\b[^>]*>([^<]+)<\/ml:id>/g)) {
      const name = m[1].trim();
      if (!name) continue;
      usage.set(name, (usage.get(name) ?? 0) + 1);
    }
  }
  const rows = [...usage.entries()]
    .map(([name, n]) => {
      const f = statusOf(name);
      return {
        name,
        n,
        status: f?.status ?? (defined.has(name) ? 'user' : 'unknown'),
        target: f?.nyamath_name && f.nyamath_name !== name ? f.nyamath_name : '',
        category: f?.category ?? '',
      };
    })
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));

  const usedCovered = rows.filter((r) => r.status !== 'unsupported' && r.status !== 'unknown');
  const usedGap = rows.filter((r) => r.status === 'unsupported' || r.status === 'unknown');
  lines.push(`## Used in ${files.length} worksheet(s)`, '');
  lines.push(
    `Distinct calls: **${rows.length}** · covered **${usedCovered.length}** · gap **${usedGap.length}**`,
    '',
  );
  lines.push(
    '| Function | Uses | Status | NyaMath | Category |',
    '| --- | ---: | --- | --- | --- |',
  );
  for (const r of rows.slice(0, 80)) {
    lines.push(
      `| \`${r.name}\` | ${r.n} | ${r.status} | ${r.target ? `\`${r.target}\`` : '—'} | ${r.category || '—'} |`,
    );
  }
  if (rows.length > 80) lines.push(`| … | | | | |`, '');
  if (usedGap.length) {
    lines.push('### Gaps used by the worksheets', '');
    for (const r of usedGap)
      lines.push(`- \`${r.name}\` ×${r.n}${r.category ? ` (${r.category})` : ''}`);
    lines.push('');
  }
}

const report = lines.join('\n');
if (outFile) {
  fs.writeFileSync(outFile, report, 'utf8');
  console.log(`written ${outFile} (${report.length} chars)`);
} else {
  console.log(report);
}
