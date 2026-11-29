/**
 * Release notes for the version in package.json.
 *
 * Collects conventional commits since the previous version tag and prints
 * the full GitHub release body to stdout. Used by .github/workflows/electron.yml
 * so a release always lists the changes that actually went into that version.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const tagArg = process.argv.includes('--tag')
  ? process.argv[process.argv.indexOf('--tag') + 1]
  : `v${version}`;

function git(args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function repoSlug() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const remote = git(['config', '--get', 'remote.origin.url']);
  const m = remote.match(/github\.com[:/](.+?)(?:\.git)?$/);
  return m ? m[1] : '';
}

const repo = repoSlug();
const tags = git(['tag', '--list', 'v*', '--sort=-version:refname'])
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean);
const prevTag = tags.find((t) => t !== tagArg) || '';

const format = '%H%x1f%h%x1f%s';
const logArgs = ['log', '--no-merges', `--pretty=format:${format}`];
if (prevTag) logArgs.push(`${prevTag}..HEAD`);
const raw = git(logArgs);

const sections = [
  { title: 'Features', keys: ['feat', 'feature'] },
  { title: 'Fixes', keys: ['fix'] },
  { title: 'Performance', keys: ['perf'] },
  { title: 'Documentation', keys: ['docs'] },
  { title: 'Maintenance', keys: ['chore', 'build', 'ci', 'refactor', 'test'] },
  { title: 'Other changes', keys: [] },
];
const groups = new Map(sections.map((s) => [s.title, []]));

for (const line of raw.split('\n')) {
  if (!line.trim()) continue;
  const [hash, short, subject] = line.split('\x1f');
  if (!hash || !subject) continue;
  const match = subject.match(/^([a-z]+)(?:\([^)]*\))?(!)?\s*:\s*(.+)$/i);
  const type = match ? match[1].toLowerCase() : '';
  const breaking = match?.[2] === '!';
  const section = sections.find((s) => s.keys.includes(type)) ?? sections[sections.length - 1];
  const label = subject.replace(/^([a-z]+\([^)]*\)!?|[a-z]+!?):\s*/i, '');
  const commit = repo ? `([${short}](https://github.com/${repo}/commit/${hash}))` : `(${short})`;
  groups.get(section.title).push(`- ${breaking ? '**[BREAKING]** ' : ''}${label} ${commit}`);
}

const lines = [
  `![${pkg.desktopName || pkg.name}](https://raw.githubusercontent.com/${repo}/${tagArg}/banner.png)`,
  '',
  `**${pkg.desktopName || pkg.name} ${version}**`,
  '',
  "## What's changed",
  '',
];
let hasChanges = false;
for (const section of sections) {
  const items = groups.get(section.title);
  if (!items.length) continue;
  hasChanges = true;
  lines.push(`### ${section.title}`, '', ...items, '');
}
if (!hasChanges) lines.push('- No commits since the previous release.', '');
if (prevTag && repo) {
  lines.push(`**Full Changelog**: https://github.com/${repo}/compare/${prevTag}...${tagArg}`, '');
}
lines.push(
  'Builds: Windows (NSIS), Linux (AppImage, deb), macOS (dmg, zip).',
  `Tag and name are generated from \`package.json\` (commit \`${git(['rev-parse', 'HEAD'])}\`).`,
  '',
);
process.stdout.write(lines.join('\n'));
