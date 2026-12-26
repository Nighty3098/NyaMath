/**
 * Полное обновление справочной БД одной командой:
 *   1. scripts/fetch-codata.mjs --write — значения констант из NIST CODATA;
 *   2. scripts/fetch-elements.mjs --write — таблица хим. элементов;
 *   3. scripts/fetch-materials.mjs --write — плотности и коэффициенты трения;
 *   4. scripts/seed-db.mjs — пересборка public/NyaMath.db.
 *
 * Запуск: npm run update-db
 * После — проверьте `git diff` (seed.json, NyaMath.db), прогоните `npm run test` и коммитьте.
 */
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const node = process.execPath;

console.log('==> [1/4] NIST CODATA check (fetch-codata --write)');
execFileSync(node, [path.join(here, 'fetch-codata.mjs'), '--write'], { stdio: 'inherit' });

console.log('==> [2/4] chemical elements (fetch-elements --write)');
execFileSync(node, [path.join(here, 'fetch-elements.mjs'), '--write'], { stdio: 'inherit' });

console.log('==> [3/4] material data (fetch-materials --write)');
execFileSync(node, [path.join(here, 'fetch-materials.mjs'), '--write'], { stdio: 'inherit' });

console.log('==> [4/4] rebuild NyaMath.db (seed-db)');
execFileSync(node, [path.join(here, 'seed-db.mjs')], { stdio: 'inherit' });

console.log('done. Next: review `git diff`, run `npm run test`, commit seed.json + NyaMath.db');
