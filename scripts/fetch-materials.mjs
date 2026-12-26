/**
 * Import selected-material densities and tabulated friction coefficients into
 * the reference database from Engineering ToolBox.
 *
 *   node scripts/fetch-materials.mjs           # dry-run
 *   node scripts/fetch-materials.mjs --write   # update db/seed.json
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replaceTopKey } from './fetch-elements.mjs';

export const DENSITIES_URL = 'https://www.engineeringtoolbox.com/density-solids-d_1265.html';
export const FRICTION_URL = 'https://www.engineeringtoolbox.com/friction-coefficients-d_778.html';
export const PERIODIC_TABLE_URL =
  'https://raw.githubusercontent.com/Bowserinator/Periodic-Table-JSON/master/PeriodicTableJSON.json';
export const MATERIAL_SOURCE = 'Engineering ToolBox';

const decodeEntities = (s) =>
  s
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&sup3;/gi, '3')
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number.parseInt(n, 10)));

const cellText = (html) =>
  decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

const tables = (html) => [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1]);
const rows = (table) => [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
const cells = (row) =>
  [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => cellText(m[1]));
const exactNumber = (s) => (/^\d+(?:\.\d+)?$/.test(s) ? Number(s) : null);

/** Parse exact scalar densities (the source table unit is 10^3 kg/m^3). */
export function parseSolidDensities(html) {
  const table = tables(html).find((t) => /\bSolid\b/i.test(t) && /\bDensity\b/i.test(t));
  if (!table) throw new Error('density table not found');
  const out = [];
  for (const [index, row] of rows(table).entries()) {
    const [material, rawValue] = cells(row);
    const value = exactNumber(rawValue);
    if (!material || value === null || value <= 0) continue;
    out.push({
      id: `density-solid-${index}`,
      material,
      property: 'density',
      value: value * 1000,
      unit: 'kg/m³',
      conditions: 'Typical value; depends on composition, grade and temperature.',
      source_title: 'Solids - Densities',
      source_url: DENSITIES_URL,
    });
  }
  return out;
}

/** Parse scalar static/kinetic coefficients; ranges are intentionally omitted. */
export function parseFrictionCoefficients(html) {
  const table = tables(html).find((t) => {
    const header = rows(t).slice(0, 3).map(cellText).join(' ');
    return (
      /material/i.test(header) &&
      /condition/i.test(header) &&
      /static/i.test(header) &&
      /kinetic/i.test(header)
    );
  });
  if (!table) throw new Error('friction coefficient table not found');
  const out = [];
  for (const [index, row] of rows(table).entries()) {
    const [material_a, material_b, condition, staticValue, kineticValue] = cells(row);
    if (!material_a || !material_b || !condition) continue;
    for (const [type, raw] of [
      ['static', staticValue],
      ['kinetic', kineticValue],
    ]) {
      const value = exactNumber(raw ?? '');
      if (value === null || value < 0) continue;
      out.push({
        id: `friction-${index}-${type}`,
        material_a,
        material_b,
        condition,
        coefficient_type: type,
        value,
        source_title: 'Friction - Coefficients for Common Materials and Surfaces',
        source_url: FRICTION_URL,
      });
    }
  }
  return out;
}

export function elementDensityRows(elements) {
  return (elements ?? [])
    .filter((e) => Number.isFinite(e.density) && e.density > 0)
    .map((e) => ({
      id: `density-element-${e.number}`,
      material: `${e.name_en} (${e.symbol})`,
      property: 'density',
      value: e.phase === 'Gas' ? e.density : e.density * 1000,
      unit: 'kg/m³',
      conditions: 'Reference value; source units are g/L for gases and g/cm³ for other phases.',
      source_title: 'Periodic Table JSON',
      source_url: PERIODIC_TABLE_URL,
    }));
}

function renderRows(rows) {
  return rows.map((row) => `  ${JSON.stringify(row)}`).join(',\n');
}

async function main() {
  const write = process.argv.includes('--write');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const seedPath = path.join(root, 'db', 'seed.json');
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));

  console.log(`fetch ${DENSITIES_URL}`);
  const densityResponse = await fetch(DENSITIES_URL);
  if (!densityResponse.ok)
    throw new Error(`density source responded HTTP ${densityResponse.status}`);
  const densities = parseSolidDensities(await densityResponse.text());

  console.log(`fetch ${FRICTION_URL}`);
  const frictionResponse = await fetch(FRICTION_URL);
  if (!frictionResponse.ok)
    throw new Error(`friction source responded HTTP ${frictionResponse.status}`);
  const interactions = parseFrictionCoefficients(await frictionResponse.text());

  const properties = [...elementDensityRows(seed.elements), ...densities];
  if (densities.length < 20 || interactions.length < 20 || properties.length < 50) {
    throw new Error(
      `source validation failed: ${properties.length} densities, ${interactions.length} friction values`,
    );
  }
  console.log(
    `normalized ${properties.length} densities and ${interactions.length} friction values`,
  );

  const currentProperties = seed.material_properties ?? [];
  const currentInteractions = seed.material_interactions ?? [];
  const same =
    JSON.stringify(currentProperties) === JSON.stringify(properties) &&
    JSON.stringify(currentInteractions) === JSON.stringify(interactions);
  if (same) {
    console.log('seed.json material data up to date');
    return;
  }
  if (!write) {
    process.exitCode = 2;
    console.log('seed.json material data differ; run with --write');
    return;
  }

  let next = fs.readFileSync(seedPath, 'utf8');
  next = replaceTopKey(next, 'material_properties', renderRows(properties));
  next = replaceTopKey(next, 'material_interactions', renderRows(interactions));
  const check = JSON.parse(next);
  if (
    check.material_properties.length !== properties.length ||
    check.material_interactions.length !== interactions.length
  ) {
    throw new Error('seed rewrite validation failed');
  }
  fs.writeFileSync(seedPath, next);
  console.log('seed.json updated. Then run: npm run seed');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`fetch-materials: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  });
}
