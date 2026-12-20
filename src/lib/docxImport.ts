/**
 * Импорт отчётов Word (.docx).
 *
 * DOCX — это ZIP с `word/document.xml` внутри. Модуль сам читает ZIP
 * (без внешних зависимостей), разбирает WordprocessingML и OMML-формулы,
 * после чего отдаёт обычный `ImportBlock[]` — тот же путь, что у Mathcad/
 * SMath/Calcpad. Чистый код без DOM: работает и в браузере, и в node (MCP).
 *
 * Что переносится:
 *  - заголовки (по стилям outline/Heading, а также по жирному нумерованному
 *    абзацу — Word часто оставляет в отчётах стиль Normal);
 *  - обычный текст, списки;
 *  - формулы OMML и формулы, набранные обычным текстом (`λ = c/f = 36,8 мм`);
 *  - таблицы (как текстовые строки: отдельного табличного блока в NyaMath нет).
 *
 * Формулы приводятся к синтаксису NyaMath. Готовый результат после `=`
 * отбрасывается: NyaMath сам пересчитает и покажет его. Для присваивания
 * `λ = c/f = 36,8` получается `lambda := c/f =`.
 */
import type { ImportBlock, ImportResult } from './importDoc';

export type DocxItemKind = 'heading' | 'text' | 'list' | 'formula' | 'table';

export interface DocxItem {
  kind: DocxItemKind;
  /** heading/text/list — текст; formula — код NyaMath; table — строки. */
  text: string;
  level?: number;
  rows?: string[][];
}

export interface DocxStats {
  headings: number;
  paragraphs: number;
  lists: number;
  equations: number;
  ommlFormulas: number;
  textFormulas: number;
  tables: number;
  images: number;
  objects: number;
}

export interface DocxParseResult {
  items: DocxItem[];
  stats: DocxStats;
  notes: string[];
}

export interface DocxImportOptions {
  headings?: boolean;
  text?: boolean;
  lists?: boolean;
  formulas?: boolean;
  tables?: boolean;
}

export function emptyDocxStats(): DocxStats {
  return {
    headings: 0,
    paragraphs: 0,
    lists: 0,
    equations: 0,
    ommlFormulas: 0,
    textFormulas: 0,
    tables: 0,
    images: 0,
    objects: 0,
  };
}

/* ---------------- ZIP ---------------- */

function le16(b: Uint8Array, p: number): number {
  return (b[p] as number) | ((b[p + 1] as number) << 8);
}

function le32(b: Uint8Array, p: number): number {
  return (
    ((b[p] as number) |
      ((b[p + 1] as number) << 8) |
      ((b[p + 2] as number) << 16) |
      ((b[p + 3] as number) << 24)) >>>
    0
  );
}

interface DecompressReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(): Promise<void>;
}
interface DecompressWriter {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
}
interface DecompressStreamLike {
  readable: { getReader(): DecompressReader };
  writable: { getWriter(): DecompressWriter };
}
type DecompressCtor = new (format: string) => DecompressStreamLike;

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const Ctor = (globalThis as unknown as { DecompressionStream?: DecompressCtor })
    .DecompressionStream;
  if (!Ctor) throw new Error('DecompressionStream недоступен в этой среде');
  const ds = new Ctor('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  let writeError: unknown = null;
  const writeP = (async () => {
    try {
      await writer.write(bytes);
      await writer.close();
    } catch (e) {
      writeError = e;
      await reader.cancel().catch(() => undefined);
    }
  })();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value?.byteLength) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writeP;
  if (writeError) throw writeError;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

function decodeUtf8(bytes: Uint8Array): string {
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(start));
}

async function readZipEntries(
  bytes: Uint8Array,
  wanted: ReadonlySet<string>,
): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const maxBack = Math.min(bytes.length, 66000);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= bytes.length - maxBack && i >= 0; i--) {
    if (le32(bytes, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('DOCX: не найден ZIP End of Central Directory');
  const count = le16(bytes, eocd + 10);
  let pos = le32(bytes, eocd + 16);
  for (let i = 0; i < count; i++) {
    if (pos + 46 > bytes.length || le32(bytes, pos) !== 0x02014b50) break;
    const method = le16(bytes, pos + 10);
    const csize = le32(bytes, pos + 20);
    const nameLen = le16(bytes, pos + 28);
    const extraLen = le16(bytes, pos + 30);
    const commentLen = le16(bytes, pos + 32);
    const local = le32(bytes, pos + 42);
    const name = decodeUtf8(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;
    if (!wanted.has(name)) continue;
    if (local + 30 > bytes.length || le32(bytes, local) !== 0x04034b50) {
      throw new Error(`DOCX: битый локальный заголовок ${name}`);
    }
    const lnLen = le16(bytes, local + 26);
    const lxLen = le16(bytes, local + 28);
    const start = local + 30 + lnLen + lxLen;
    const data = bytes.subarray(start, start + csize);
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, await inflateRaw(data));
    else throw new Error(`DOCX: метод сжатия ${method} не поддерживается`);
  }
  return out;
}

/* ---------------- XML ---------------- */

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: Array<XmlNode | string>;
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|lt|gt|amp|quot|apos);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const hex = code[1]?.toLowerCase() === 'x';
      const n = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    switch (code.toLowerCase()) {
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'amp':
        return '&';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default:
        return m;
    }
  });
}

function parseAttrs(head: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(head)) !== null) {
    attrs[m[1] as string] = decodeEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

/** Минимальный XML-парсер: DOCX всегда корректный XML, DOMParser не нужен. */
export function parseDocxXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#document', attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) {
      const tail = xml.slice(i);
      if (tail.trim()) stack[stack.length - 1]?.children.push(decodeEntities(tail));
      break;
    }
    if (lt > i) {
      const text = xml.slice(i, lt);
      if (text.trim()) stack[stack.length - 1]?.children.push(decodeEntities(text));
    }
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end < 0 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      const text = xml.slice(lt + 9, end < 0 ? xml.length : end);
      stack[stack.length - 1]?.children.push(text);
      i = end < 0 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      i = end < 0 ? xml.length : end + 2;
      continue;
    }
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      i = end < 0 ? xml.length : end + 1;
      continue;
    }
    const gt = xml.indexOf('>', lt + 1);
    if (gt < 0) break;
    const inner = xml.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (!inner) continue;
    if (inner.startsWith('/')) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const selfClose = inner.endsWith('/');
    const body = selfClose ? inner.slice(0, -1).trim() : inner;
    const sp = body.search(/\s/);
    const name = sp < 0 ? body : body.slice(0, sp);
    const attrs = sp < 0 ? {} : parseAttrs(body.slice(sp + 1));
    const node: XmlNode = { name, attrs, children: [] };
    stack[stack.length - 1]?.children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

function localName(name: string): string {
  const i = name.lastIndexOf(':');
  return i < 0 ? name : name.slice(i + 1);
}

function isTag(node: XmlNode | string, name: string): node is XmlNode {
  return typeof node !== 'string' && localName(node.name) === name;
}

function child(node: XmlNode | null | undefined, name: string): XmlNode | null {
  if (!node) return null;
  for (const c of node.children) if (isTag(c, name)) return c;
  return null;
}

function children(node: XmlNode | null | undefined, name: string): XmlNode[] {
  if (!node) return [];
  const out: XmlNode[] = [];
  for (const c of node.children) if (isTag(c, name)) out.push(c);
  return out;
}

function attr(node: XmlNode | null | undefined, name: string): string | null {
  if (!node) return null;
  for (const [k, v] of Object.entries(node.attrs)) {
    if (k === name || localName(k) === name) return v;
  }
  return null;
}

function textContent(node: XmlNode | null | undefined): string {
  if (!node) return '';
  let out = '';
  for (const c of node.children) {
    if (typeof c === 'string') out += c;
    else out += textContent(c);
  }
  return out;
}

function isOn(node: XmlNode | null | undefined): boolean {
  if (!node) return false;
  const v = (attr(node, 'val') ?? '').toLowerCase();
  return v !== '0' && v !== 'false' && v !== 'off';
}

/* ---------------- стили ---------------- */

interface StyleInfo {
  name: string;
  outline: number | null;
}

const HEADING_STYLE_RE = /(heading|заголовок|title|название)/i;

function readStyles(xml: string | undefined): Map<string, StyleInfo> {
  const out = new Map<string, StyleInfo>();
  if (!xml) return out;
  const root = parseDocxXml(xml);
  const walk = (node: XmlNode) => {
    for (const c of node.children) {
      if (typeof c === 'string') continue;
      if (localName(c.name) === 'style') {
        const id = attr(c, 'styleId');
        if (!id) continue;
        const name = attr(child(c, 'name'), 'val') ?? id;
        const pPr = child(c, 'pPr');
        const outlineRaw = attr(child(pPr, 'outlineLvl'), 'val');
        const outline = outlineRaw === null ? null : Number(outlineRaw);
        out.set(id, { name, outline: Number.isFinite(outline) ? (outline as number) : null });
      }
      walk(c);
    }
  };
  walk(root);
  return out;
}

/* ---------------- OMML → NyaMath ---------------- */

function ommlProp(node: XmlNode, propName: string): XmlNode | null {
  return child(node, propName);
}

const OMML_UNARY_FUNCS = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'cosec',
  'sinh',
  'cosh',
  'tanh',
  'coth',
  'sech',
  'csch',
  'asin',
  'acos',
  'atan',
  'acot',
  'actg',
  'arctg',
  'arcctg',
  'tg',
  'ctg',
  'exp',
  'ln',
  'lg',
  'log',
  'log10',
  'sqrt',
  'abs',
  'floor',
  'ceil',
  'round',
  'sgn',
  'sign',
]);

function isFuncToken(token: string): boolean {
  return OMML_UNARY_FUNCS.has(token.toLowerCase());
}

/** Конец операнда: имя, число, закрывающая скобка/модуль. */
function endsOperand(s: string): boolean {
  return /[\p{L}\p{N}_)\]}»]$/u.test(s);
}

/** Начало операнда (не оператор и не закрывающая скобка). */
function startsOperand(s: string): boolean {
  return /^[\p{L}\p{N}_(√]/u.test(s);
}

function endsOperator(s: string): boolean {
  return /[+\-−*/^_=<>≤≥≠,;:([{|·⋅×÷±]$/u.test(s);
}

function startsOperator(s: string): boolean {
  return /^[+\-−*/^_=<>≤≥≠,;:)\]}»|·⋅×÷±°∘]$/u.test(s);
}

/**
 * Склеить соседние OMML-фрагменты. Word не хранит неявное умножение:
 * `πD`, `2a`, `jB` — это отдельные runs, а не одно имя. Без `*` они
 * превращаются в `piD`/`2a`/`jB` и mathjs видит несуществующие переменные.
 * Здесь же распознаётся применение функции (`ln` + `√2` → `ln(sqrt(2))`)
 * и степень функции (`ctg^2` + `(θ)` → `ctg(θ)^2`).
 */
function smartJoin(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  const A = a.trimEnd();
  const B = b.trimStart();
  if (!A) return b;
  if (!B) return a;
  if (endsOperator(A) || startsOperator(B)) return A + B;

  // ΔL, δx — это префикс-обозначение одного имени, а не произведение.
  if (/[Δδ]$/u.test(A) && /^[\p{L}_]/u.test(B)) return A + B;

  // ctg^2 + (θ) → ctg(θ)^2 — степень относится к значению функции.
  const pow = A.match(/([\p{L}_][\p{L}\p{N}_]*)\^([+-]?\d+)$/u);
  if (pow && isFuncToken(pow[1] as string) && B.startsWith('(')) {
    return `${A.slice(0, A.length - (pow[0] as string).length)}${pow[1]}${B}^${pow[2]}`;
  }

  // Функция без скобок: ln + sqrt(2) → ln(sqrt(2)), cosec + θ_C → cosec(θ_C).
  const fn = A.match(/([\p{L}_][\p{L}\p{N}_]*)$/u);
  if (fn && isFuncToken(fn[1] as string)) {
    if (B.startsWith('(')) return A + B;
    return `${A}(${B})`;
  }

  if (endsOperand(A) && startsOperand(B)) {
    // Перед скобкой: `2(x)` и `pi(x)` — умножение, а `KSV_L(Z)` — вызов
    // функции (Word хранит их одинаково). mathjs сам умножает число на
    // скобку, поэтому для чисел достаточно просто склеить.
    if (B.startsWith('(')) {
      if (/[\d)\]}»]$/u.test(A) || /^(?:pi|e|j)$/u.test(A)) return `${A}*${B}`;
      return A + B;
    }
    return `${A}*${B}`;
  }
  return A + B;
}

function joinOMML(nodes: XmlNode[]): string {
  let out = '';
  for (const n of nodes) out = plainJoinDepth > 0 ? out + ommlToMath(n) : smartJoin(out, ommlToMath(n));
  return out;
}

/**
 * Внутри индексов и степеней `*` не ставим: Word дробит имя (`Δ`+`L`,
 * `к`+`р`) на runs, и это один идентификатор, а не произведение.
 */
let plainJoinDepth = 0;
function ommlToMathPlain(node: XmlNode): string {
  plainJoinDepth++;
  try {
    return ommlToMath(node);
  } finally {
    plainJoinDepth--;
  }
}


function simpleBase(s: string): boolean {
  return /^[\p{L}\p{N}_]+$/u.test(s);
}

function ommlToMath(node: XmlNode): string {
  const n = localName(node.name);
  switch (n) {
    case 'r':
      return textContent(child(node, 't') ?? node);
    case 't':
      return textContent(node);
    case 'oMath':
    case 'oMathPara':
    case 'e':
    case 'num':
    case 'den':
    case 'sub':
    case 'sup':
    case 'deg':
    case 'fName':
    case 'lim':
    case 'box':
    case 'borderBox':
    case 'phant':
    case 'groupChr':
    case 'eqArr':
    case 'argPr':
      return joinOMML(
        node.children.filter(
          (c): c is XmlNode =>
            typeof c !== 'string' &&
            !localName(c.name).endsWith('Pr') &&
            localName(c.name) !== 'ctrlPr',
        ),
      );
    case 'f': {
      const num = ommlToMath(
        child(node, 'num') ?? ({ name: 'x', attrs: {}, children: [] } as XmlNode),
      );
      const den = ommlToMath(
        child(node, 'den') ?? ({ name: 'x', attrs: {}, children: [] } as XmlNode),
      );
      return `${fractionOperand(num)}/${fractionOperand(den)}`;
    }
    case 'sSup': {
      const base = ommlToMathPlain(child(node, 'e') ?? node);
      const sup = ommlToMathPlain(child(node, 'sup') ?? node);
      if (/^[∘°º]$/u.test(sup.trim())) return `${base} deg`;
      return simpleBase(base) ? `${base}^${superGroup(sup)}` : `(${base})^${superGroup(sup)}`;
    }
    case 'sSub': {
      const base = ommlToMathPlain(child(node, 'e') ?? node);
      const sub = subscriptText(ommlToMathPlain(child(node, 'sub') ?? node));
      return simpleBase(base) ? `${base}_${sub}` : `${base}_(${sub})`;
    }
    case 'sSubSup': {
      const base = ommlToMathPlain(child(node, 'e') ?? node);
      const sub = subscriptText(ommlToMathPlain(child(node, 'sub') ?? node));
      const sup = ommlToMathPlain(child(node, 'sup') ?? node);
      return simpleBase(base)
        ? `${base}_${sub}^${superGroup(sup)}`
        : `(${base})_(${sub})^${superGroup(sup)}`;
    }
    case 'rad': {
      const degNode = child(node, 'deg');
      const deg = degNode ? ommlToMath(degNode) : '';
      const body = ommlToMath(child(node, 'e') ?? node);
      return deg.trim() ? `nthRoot(${body}, ${deg})` : `sqrt(${body})`;
    }
    case 'd': {
      const dPr = ommlProp(node, 'dPr');
      const beg = (attr(child(dPr, 'begChr'), 'val') ?? '(').trim();
      const end = (attr(child(dPr, 'endChr'), 'val') ?? ')').trim();
      const inner = children(node, 'e')
        .map((e) => ommlToMath(e))
        .join(', ');
      if (beg === '' && end === '') return inner;
      if (beg === '|' || beg === '‖') return `abs(${inner})`;
      return `${beg}${inner}${end}`;
    }
    case 'nary':
      return ommlNary(node);
    case 'func': {
      const name = ommlToMath(child(node, 'fName') ?? node).trim();
      const arg = ommlToMath(child(node, 'e') ?? node).trim();
      if (!name) return arg;
      return `${name}(${arg})`;
    }
    case 'limLow':
    case 'limUpp': {
      const base = ommlToMath(child(node, 'e') ?? node);
      const lim = ommlToMath(child(node, n === 'limLow' ? 'lim' : 'lim') ?? node);
      return n === 'limLow' ? `${base}_${lim}` : `${base}^${superGroup(lim)}`;
    }
    case 'bar':
    case 'acc': {
      const body = ommlToMath(child(node, 'e') ?? node);
      return body;
    }
    case 'm': {
      const rows = children(node, 'mr').map((mr) => {
        const cells = children(mr, 'e').map((e) => ommlToMath(e).trim());
        return `[${cells.join(', ')}]`;
      });
      return `[${rows.join(', ')}]`;
    }
    default:
      return joinOMML(
        node.children.filter(
          (c): c is XmlNode =>
            typeof c !== 'string' &&
            !localName(c.name).endsWith('Pr') &&
            localName(c.name) !== 'ctrlPr',
        ),
      );
  }
}

/** Операнд дроби: простое имя/число/вызов оставляем без лишних скобок. */
function fractionOperand(s: string): string {
  const t = s.trim();
  if (/^[\p{L}\p{N}_]+(?:\^[+-]?\d+)?$/u.test(t)) return t;
  if (/^[A-Za-z_][A-Za-z0-9_]*\([^()]*\)$/u.test(t)) return t;
  return `(${t})`;
}

function superGroup(s: string): string {
  const t = s.trim();
  if (/^[+-]?\d+$/.test(t) || /^[\p{L}\p{N}]$/u.test(t)) return t;
  return `(${t})`;
}

/** Индекс не должен содержать запятых: `B_{L,эксп}` → `B_L_eksp`. */
function subscriptText(s: string): string {
  return s
    .trim()
    .replace(/(?<=[\p{L}\p{N}])\*(?=[\p{L}\p{N}])/gu, '')
    .replace(/\s*[,;]\s*/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}


function ommlNary(node: XmlNode): string {
  const pr = ommlProp(node, 'naryPr');
  const chr = attr(child(pr, 'chr'), 'val') ?? '∑';
  const sub = ommlToMath(child(node, 'sub') ?? node).trim();
  const sup = ommlToMath(child(node, 'sup') ?? node).trim();
  const body = ommlToMath(child(node, 'e') ?? node).trim();
  const range = sub.match(/^\s*([\p{L}\p{N}_]+)\s*=\s*(.+)$/u);
  const variable = range?.[1] ?? 'i';
  const from = range?.[2]?.trim() ?? (sub || '1');
  const to = sup || 'Infinity';
  if (!body) return chr;
  if (chr === '∫' || chr === '∬' || chr === '∭') {
    return `numint("${body.replace(/"/g, '\\"')}", "${variable}", ${from}, ${to})`;
  }
  if (chr === '∏') {
    return `numprod("${body.replace(/"/g, '\\"')}", "${variable}", ${from}, ${to})`;
  }
  return `numsum("${body.replace(/"/g, '\\"')}", "${variable}", ${from}, ${to})`;
}

/* ---------------- формульный текст ---------------- */

const GREEK: Record<string, string> = {
  α: 'alpha',
  β: 'beta',
  γ: 'gamma',
  δ: 'delta',
  ε: 'epsilon',
  ϵ: 'epsilon',
  ζ: 'zeta',
  η: 'eta',
  θ: 'theta',
  ϑ: 'theta',
  ι: 'iota',
  κ: 'kappa',
  λ: 'lambda',
  μ: 'mu',
  µ: 'mu',
  ν: 'nu',
  ξ: 'xi',
  ο: 'omicron',
  π: 'pi',
  ρ: 'rho',
  σ: 'sigma',
  ς: 'sigma',
  τ: 'tau',
  υ: 'upsilon',
  φ: 'phi',
  ϕ: 'phi',
  χ: 'chi',
  ψ: 'psi',
  ω: 'omega',
  Γ: 'Gamma',
  Δ: 'Delta',
  Θ: 'Theta',
  Λ: 'Lambda',
  Ξ: 'Xi',
  Π: 'Pi',
  Σ: 'Sigma',
  Υ: 'Upsilon',
  Φ: 'Phi',
  Ψ: 'Psi',
  Ω: 'Omega',
  ℓ: 'l',
  ℏ: 'h',
};

const CYR_TO_LAT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

const UNITS: Record<string, string> = {
  мм: 'mm',
  см: 'cm',
  дм: 'dm',
  км: 'km',
  мкм: 'um',
  нм: 'nm',
  м: 'm',
  мс: 'ms',
  мкс: 'us',
  нс: 'ns',
  с: 's',
  мин: 'min',
  ч: 'h',
  ГГц: 'GHz',
  МГц: 'MHz',
  кГц: 'kHz',
  Гц: 'Hz',
  кВ: 'kV',
  мВ: 'mV',
  В: 'V',
  мА: 'mA',
  А: 'A',
  МОм: 'Mohm',
  кОм: 'kohm',
  Ом: 'ohm',
  кВт: 'kW',
  Вт: 'W',
  кДж: 'kJ',
  Дж: 'J',
  МПа: 'MPa',
  кПа: 'kPa',
  Па: 'Pa',
  кН: 'kN',
  Н: 'N',
  кг: 'kg',
  мг: 'mg',
  г: 'g',
  т: 't',
  мкФ: 'uF',
  пФ: 'pF',
  Ф: 'F',
  мГн: 'mH',
  Гн: 'H',
  Тл: 'T',
  Вб: 'Wb',
  мл: 'mL',
  л: 'L',
  рад: 'rad',
  град: 'deg',
  '°C': 'degC',
  '°С': 'degC',
  '°': 'deg',
};

const UNIT_RE = new RegExp(
  `(${Object.keys(UNITS)
    .sort((a, b) => b.length - a.length)
    .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})(?![\\p{L}\\p{N}_])`,
  'gu',
);

const FUNCTION_NAMES = [
  'arcctg',
  'arctg',
  'actg',
  'cosech',
  'cosec',
  'asinh',
  'acosh',
  'atanh',
  'sinh',
  'cosh',
  'tanh',
  'coth',
  'sech',
  'csch',
  'asin',
  'acos',
  'atan',
  'acot',
  'log10',
  'floor',
  'round',
  'sqrt',
  'sign',
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'ctg',
  'tg',
  'exp',
  'ln',
  'lg',
  'log',
  'abs',
  'sgn',
]
  .sort((a, b) => b.length - a.length)
  .join('|');

/** Русские/международные сокращения тригонометрии → имена mathjs. */
const FUNC_ALIASES: Array<[RegExp, string]> = [
  [/\bcosech\b/gi, 'csch'],
  [/\bcosec\b/gi, 'csc'],
  [/\barcctg\b/gi, 'acot'],
  [/\barctg\b/gi, 'atan'],
  [/\bactg\b/gi, 'acot'],
  [/\bctg\b/gi, 'cot'],
  [/\btg\b/gi, 'tan'],
  [/\blg\b/gi, 'log10'],
];


const BUILTIN_FN = new Set(
  `${FUNCTION_NAMES}|nthRoot|min|max|sum|prod|mean|median|mode|std|var|det|inv|transpose|identity|concat|flatten|sort|filter|zeros|ones|eye|size|length|dot|cross|norm|reshape|kron|limit|numsum|numprod|numint|root|nlsolve|Re|Im|conj|arg`
    .split('|')
    .map((s) => s.toLowerCase()),
);

// Прозаическое слово: 3+ кириллических буквы и хотя бы одна строчная.
// Аббревиатуры вроде «КСВ», «СВЧ» — не проза, это имена переменных.
const STANDALONE_CYR_WORD = /(^|[\s(])[\u0400-\u04FF]{2,}[а-яё][\u0400-\u04FF]*(?=$|[\s),.;:])/u;

function translitCyrillic(s: string): string {
  return s.replace(/[\u0400-\u04FF]/g, (ch) => {
    const lower = ch.toLowerCase();
    const mapped = CYR_TO_LAT[lower] ?? '';
    return ch === lower ? mapped : mapped.charAt(0).toUpperCase() + mapped.slice(1);
  });
}

/** Десятичные запятые → точки, но не внутри матриц `[1, 2]`. */
function decimalCommas(s: string): string {
  let out = '';
  const stack: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] as string;
    if (ch === '[' || ch === '(' || ch === '{') stack.push(ch);
    else if (ch === ']' || ch === ')' || ch === '}') stack.pop();
    if (
      ch === ',' &&
      stack[stack.length - 1] !== '[' &&
      /\d/.test(s[i - 1] ?? '') &&
      /\d/.test(s[i + 1] ?? '')
    ) {
      out += '.';
    } else {
      out += ch;
    }
  }
  return out;
}

/** `ctg^2(θ)` → `cot(θ)^2`: mathjs не умеет степень функции. */
function rewriteFunctionPowers(input: string): string {
  const re = new RegExp(`\\b(${FUNCTION_NAMES})\\^(\\d+)\\(`, 'i');
  let s = input;
  for (let guard = 0; guard < 100; guard++) {
    const m = re.exec(s);
    if (!m) break;
    const open = (m.index as number) + (m[0] as string).length - 1;
    let depth = 0;
    let end = -1;
    for (let i = open; i < s.length; i++) {
      const ch = s[i] as string;
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end < 0) break;
    const arg = s.slice(open + 1, end);
    const replacement = `${m[1]}(${arg})^${m[2]}`;
    s = s.slice(0, m.index) + replacement + s.slice(end + 1);
  }
  return s;
}

/** Привести фрагмент формулы к синтаксису NyaMath. */
export function normalizeDocxMath(input: string): string {
  let s = input
    .replace(/\u00a0|\u202f|\u2009/g, ' ')
    .replace(/[−–—]/g, '-')
    .replace(/[·⋅×∙∗·]/g, '*')
    .replace(/÷/g, '/')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/≈/g, '=')
    .replace(/≡/g, '==')
    .replace(/∞/g, 'Infinity')
    .replace(/[∘º]/g, '°');

  // единицы — до транслитерации кириллицы
  s = s.replace(UNIT_RE, (u) => UNITS[u] ?? u);

  // верхние/нижние индексы Unicode
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g, (m) => {
    const conv = m
      .split('')
      .map(
        (ch) =>
          ({
            '⁰': '0',
            '¹': '1',
            '²': '2',
            '³': '3',
            '⁴': '4',
            '⁵': '5',
            '⁶': '6',
            '⁷': '7',
            '⁸': '8',
            '⁹': '9',
            '⁺': '+',
            '⁻': '-',
          })[ch] ?? ch,
      )
      .join('');
    return /^[+-]?\d+$/.test(conv) ? `^${conv}` : `^(${conv})`;
  });
  s = s.replace(/[₀₁₂₃₄₅₆₇₈₉₊₋]+/g, (m) => {
    const conv = m
      .split('')
      .map(
        (ch) =>
          ({
            '₀': '0',
            '₁': '1',
            '₂': '2',
            '₃': '3',
            '₄': '4',
            '₅': '5',
            '₆': '6',
            '₇': '7',
            '₈': '8',
            '₉': '9',
            '₊': '+',
            '₋': '-',
          })[ch] ?? ch,
      )
      .join('');
    return `_${conv}`;
  });

  // греческие буквы → имена (их понимает mathjs и красиво рисует KaTeX)
  s = s.replace(/[Α-ωℓℏ]/g, (ch) => GREEK[ch] ?? ch);

  // кириллические индексы, приклеенные к символу: fкр → f_kr, Vф → V_f
  s = s.replace(
    /([A-Za-z])([\u0400-\u04FF]{1,4})(?![A-Za-z0-9_])/g,
    (_m, base: string, sub: string) => {
      return `${base}_${translitCyrillic(sub).toLowerCase()}`;
    },
  );
  // оставшаяся кириллица (например, имя переменной) — транслит
  s = translitCyrillic(s);

  // русские сокращения функций: ctg → cot, tg → tan, cosec → csc …
  for (const [re, to] of FUNC_ALIASES) s = s.replace(re, to);
  s = rewriteFunctionPowers(s);

  // запятая внутри индекса: `L_смещ,L` → `L_смещ_L` (после транслита)
  s = s.replace(/_([A-Za-z0-9]+),([A-Za-z0-9]+)/g, '_$1_$2');

  // max/min — это индексы: `E_y max` / `Eymax` → `E_y_max`
  s = s.replace(/\b([A-Za-z][A-Za-z0-9_]*)\s+(max|min)\b/gi, '$1_$2');
  s = s.replace(/\b([A-Za-z](?:[A-Za-z0-9_]*[A-Za-z0-9])?)(max|min)\b/gi, '$1_$2');

  // разряды в числах: «21 000» → «21000»
  s = s.replace(/(?<=\d) (?=\d{3}\b)/g, '');

  // корень: √(…) → sqrt(…), √21 000 → sqrt(21000), √x → sqrt(x)
  s = s.replace(/√\s*\(/g, 'sqrt(');
  s = s.replace(
    /√\s*(\d+(?:[ \u00a0]\d{3})*)/g,
    (_m, n: string) => `sqrt(${n.replace(/\s/g, '')})`,
  );
  s = s.replace(/√\s*([A-Za-z0-9_.]+)/g, 'sqrt($1)');
  s = s.replace(/\|([^|]+)\|/g, 'abs($1)');

  // функции без скобок: sin φ → sin(phi), sinπx → sin(pi*x)
  s = s.replace(
    new RegExp(`\\b(${FUNCTION_NAMES})\\s*(?![\\s(])\\s*([A-Za-z_][A-Za-z0-9_]*)`, 'gi'),
    (_m, fn: string, arg: string) => `${fn}(${arg})`,
  );

  // неявное умножение, потерянное Word: πD → pi*D, jB → j*B, 2a → 2*a,
  // λ_вln(…) → lambda_v*ln(…). Имена функций при этом не разрезаем.
  s = s.replace(/\bpi(?=[A-Za-z_])/g, 'pi*');
  s = s.replace(/\bj(?=[A-Za-z0-9_(])/g, 'j*');
  s = s.replace(/(\d)(?![eE]\d)(?=[A-Za-z_])/g, '$1*');
  s = s.replace(
    new RegExp(`([A-Za-z0-9_]+)(?=(${FUNCTION_NAMES})\\b)`, 'gi'),
    (m, pre: string, fn: string) => {
      if (/^\d+$/.test(pre) || isFuncToken(`${pre}${fn}`)) return m;
      return `${pre}*`;
    },
  );

  s = decimalCommas(s);
  s = s.replace(/[{}]/g, (ch) => (ch === '{' ? '(' : ')'));
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/**
 * OMML-фрагменты из HTML-буфера обмена (Word/OneNote) → строки NyaMath.
 * Word кладёт в `text/html` настоящие `m:oMath`; берём все формулы по порядку.
 * null — формул нет (обычная вставка продолжается как раньше).
 */
export function ommlHtmlToMath(html: string): string | null {
  const fragments = html.match(/<m:oMath[\s>][\s\S]*?<\/m:oMath>/gi) ?? [];
  if (!fragments.length) return null;
  const out: string[] = [];
  for (const frag of fragments) {
    try {
      const root = parseDocxXml(
        `<root xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">${frag.replace(/&nbsp;/g, ' ')}</root>`,
      );
      const math: XmlNode[] = [];
      const walk = (node: XmlNode): void => {
        for (const c of node.children) {
          if (typeof c === 'string') continue;
          if (localName(c.name) === 'oMath') math.push(c);
          else walk(c);
        }
      };
      walk(root);
      for (const node of math) {
        const text = normalizeDocxMath(ommlToMath(node));
        if (text) out.push(text);
      }
    } catch {
      /* битый фрагмент пропускаем, остальные формулы читаем */
    }
  }
  return out.length ? out.join('\n') : null;
}

/* ---------------- разбор абзаца ---------------- */

interface ParagraphPart {
  type: 'text' | 'formula';
  text: string;
}

interface CollectedParagraph {
  parts: ParagraphPart[];
  /** Все непробельные текстовые символы абзаца набраны жирным. */
  allBold: boolean;
}

function runIsBold(r: XmlNode): boolean {
  const rPr = child(r, 'rPr');
  const b = child(rPr, 'b');
  return isOn(b);
}

function collectRun(
  run: XmlNode,
  info: { images: number; objects: number },
): { text: string; bold: boolean } {
  const rPr = child(run, 'rPr');
  const vert = (attr(child(rPr, 'vertAlign'), 'val') ?? '').toLowerCase();
  let text = '';
  const walk = (node: XmlNode) => {
    for (const c of node.children) {
      if (typeof c === 'string') continue;
      const n = localName(c.name);
      if (n === 'rPr') continue;
      if (n === 't') text += textContent(c);
      else if (n === 'tab') text += ' ';
      else if (n === 'br' || n === 'cr') text += '\n';
      else if (n === 'noBreakHyphen') text += '-';
      else if (n === 'softHyphen') text += '';
      else if (n === 'drawing') info.images++;
      else if (n === 'pict') info.images++;
      else if (n === 'object') info.objects++;
      else if (n === 'instrText') continue;
      else walk(c);
    }
  };
  walk(run);
  if (!text) return { text: '', bold: false };
  if (vert === 'superscript') {
    const t = text.trim();
    return {
      text: /^[+-]?\d+$/.test(t) || /^[\p{L}\p{N}]$/u.test(t) ? `^${t}` : `^(${text})`,
      bold: runIsBold(run),
    };
  }
  if (vert === 'subscript') {
    const t = text.trim();
    // Word иногда делает сабскриптом весь хвост «y max» — индекс только первый токен.
    const m = t.match(/^(\S+)([\s\S]*)$/u);
    if (m) return { text: `_${m[1]}${m[2]}`, bold: runIsBold(run) };
    return {
      text: /^[\p{L}\p{N}]+$/u.test(t) ? `_${t}` : `_(${text})`,
      bold: runIsBold(run),
    };
  }
  return { text, bold: runIsBold(run) };
}

function collectParagraph(
  p: XmlNode,
  info: { images: number; objects: number },
): CollectedParagraph {
  const parts: ParagraphPart[] = [];
  let buffer = '';
  let totalChars = 0;
  let boldChars = 0;
  const flush = () => {
    if (buffer) {
      parts.push({ type: 'text', text: buffer });
      buffer = '';
    }
  };
  const addRun = (run: XmlNode) => {
    const r = collectRun(run, info);
    if (!r.text) return;
    const visible = r.text.trim().length;
    totalChars += visible;
    if (r.bold) boldChars += visible;
    buffer += r.text;
  };
  const walk = (node: XmlNode) => {
    for (const c of node.children) {
      if (typeof c === 'string') continue;
      const n = localName(c.name);
      if (n === 'pPr' || n === 'rPr') continue;
      if (n === 'r') {
        addRun(c);
        continue;
      }
      if (n === 'oMath' || n === 'oMathPara') {
        flush();
        parts.push({ type: 'formula', text: ommlToMath(c) });
        continue;
      }
      if (n === 'del') continue;
      if (n === 'drawing' || n === 'pict') {
        info.images++;
        continue;
      }
      if (n === 'object') {
        info.objects++;
        continue;
      }
      if (n === 't' || n === 'tab' || n === 'br') {
        buffer += n === 't' ? textContent(c) : n === 'tab' ? ' ' : '\n';
        continue;
      }
      walk(c);
    }
  };
  walk(p);
  flush();
  return { parts, allBold: totalChars > 0 && boldChars === totalChars };
}

function paragraphText(parts: ParagraphPart[]): string {
  return parts
    .map((p) => p.text)
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/* ---------------- формулы из текста ---------------- */

interface TextChunk {
  type: 'text' | 'formula';
  text: string;
}

function bareEqPositions(s: string): number[] {
  const out: number[] = [];
  let depth = 0;
  let instr: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (instr) {
      if (c === instr) instr = null;
      else if (c === '\\') i++;
      continue;
    }
    if (c === '"' || c === "'") {
      instr = c;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
    else if (c === '=' && depth === 0) {
      const prev = s[i - 1];
      const next = s[i + 1];
      if (
        prev === ':' ||
        prev === '=' ||
        prev === '!' ||
        prev === '<' ||
        prev === '>' ||
        next === '='
      )
        continue;
      out.push(i);
    }
  }
  return out;
}

function isAssignable(lhs: string): boolean {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/u.test(lhs)) return true;
  const call = lhs.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)$/u);
  if (!call) return false;
  // sin(phi) := … переопределил бы встроенную функцию — это не определение.
  return !BUILTIN_FN.has((call[1] as string).toLowerCase());
}

/** Разбить сегмент текста на независимые формулы: `Γ=…, КСВ=…`. */
function splitFormulaStatements(raw: string): string[] {
  const out: string[] = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i] as string;
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    if (depth !== 0 || (ch !== ',' && ch !== ';')) continue;
    // десятичная запятая — не граница формул
    if (ch === ',' && /\d/.test(raw[i - 1] ?? '') && /\d/.test(raw[i + 1] ?? '')) continue;
    const before = raw.slice(start, i);
    const after = raw.slice(i + 1);
    if (bareEqPositions(before).length && bareEqPositions(after).length) {
      out.push(before);
      start = i + 1;
    }
  }
  out.push(raw.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Word иногда теряет закрывающую скобку при переносе формулы: добиваем баланс. */
export function balanceParens(s: string): string {
  let depth = 0;
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
  }
  return depth > 0 ? s + ')'.repeat(depth) : s;
}

/** Сегмент текста → формула NyaMath или null. */
function formulaFromSegment(segment: string, cleanParens = true): string | null {
  let s = segment.trim();
  s = cleanParens
    ? s.replace(/^[«»"'()\s]+|[«»"'\s]+$/g, '')
    : s.replace(/^[«»"'\s]+|[«»"'\s]+$/g, '');
  s = s.replace(/[.;,]+$/g, '').trim();
  if (!s || s.length > 400) return null;
  const eqs = bareEqPositions(s);
  if (!eqs.length) return null;
  const eq1 = eqs[0] as number;
  const lhsRaw = s.slice(0, eq1).trim();
  if (!lhsRaw || /[=<>]/.test(lhsRaw)) return null;
  // прозаические слова в левой части — не формула
  if (STANDALONE_CYR_WORD.test(lhsRaw)) return null;
  if (/^(рис|табл|формула|пример|где|при|для|от|до|на|из|по)\b/i.test(lhsRaw)) return null;
  if (/[;!?]/.test(lhsRaw)) return null;
  const eq2 = eqs[1] ?? -1;
  const rhs1 = (eq2 >= 0 ? s.slice(eq1 + 1, eq2) : s.slice(eq1 + 1)).trim();
  // Неравенства/сравнения — не повод что-то присваивать.
  if (/(?:<=|>=|!=|==|[<>])/.test(rhs1)) return null;
  // диапазоны «3,98…4,90» — не одно значение, не пытаемся присвоить
  if (/…|\.\.\./.test(rhs1)) return null;
  const lhs = normalizeDocxMath(lhsRaw);
  const rhs = balanceParens(normalizeDocxMath(rhs1));
  if (!lhs || !rhs) return null;
  if (isAssignable(lhs)) return `${lhs} := ${rhs} =`;
  return `${lhs} =`;
}

/** Разбить абзац на предложения/формулы, сохранив порядок. */
function splitAtAssignmentCommas(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === ',') {
      // запятая между цифрами — десятичный разделитель, не граница формул
      if (/\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? '')) continue;
      const tail = text.slice(i + 1);
      const beforeEq = tail.split('=')[0] ?? '';
      const looksLikeLhs =
        tail.includes('=') &&
        beforeEq.length <= 80 &&
        !/[\u0400-\u04FF]{3,}/u.test(beforeEq) &&
        /^[\p{L}\p{N}_()[\]{}^*/+\-.\s]+$/u.test(beforeEq);
      if (looksLikeLhs) {
        out.push(text.slice(start, i));
        start = i + 1;
      }
    }
  }
  out.push(text.slice(start));
  return out;
}

const BARE_NUMBER = /^[+-]?\d+(?:[.,]\d+)?(?:\s*[\p{L}/]+)?$/u;

function splitTextChunks(text: string): TextChunk[] {
  const sentences: string[] = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === ';' || ch === '\n')) {
      sentences.push(...splitAtAssignmentCommas(text.slice(start, i)));
      start = i + 1;
    } else if (depth === 0 && ch === '.' && /(\s|$)/.test(text[i + 1] ?? '')) {
      sentences.push(...splitAtAssignmentCommas(text.slice(start, i)));
      start = i + 1;
    }
  }
  sentences.push(...splitAtAssignmentCommas(text.slice(start)));

  // «f = 8,15; 8,55; … ГГц» — это перечисление значений, а не присваивание.
  const valueList = sentences.some((s, i) => {
    const next = sentences[i + 1]?.trim() ?? '';
    return bareEqPositions(s).length > 0 && BARE_NUMBER.test(next);
  });

  const out: TextChunk[] = [];
  const pushText = (t: string) => {
    const clean = t.trim();
    if (!clean) return;
    const prev = out[out.length - 1];
    if (prev?.type === 'text') prev.text = `${prev.text} ${clean}`.trim();
    else out.push({ type: 'text', text: clean });
  };
  if (valueList) {
    const all = sentences
      .map((s) => s.trim())
      .filter(Boolean)
      .join('; ');
    if (all) out.push({ type: 'text', text: all });
    return out;
  }
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    // «Подпись: формула» — подпись оставляем текстом, формулу разбираем отдельно
    const colon = sentence.lastIndexOf(':');
    if (colon > 0) {
      const prefix = sentence.slice(0, colon).trim();
      const tail = sentence.slice(colon + 1).trim();
      const formula = formulaFromSegment(tail);
      if (formula) {
        pushText(prefix ? `${prefix}:` : '');
        out.push({ type: 'formula', text: formula });
        continue;
      }
    }
    const whole = formulaFromSegment(sentence);
    if (whole) {
      out.push({ type: 'formula', text: whole });
      continue;
    }
    pushText(sentence);
  }
  return out;
}

/* ---------------- документ ---------------- */

function outlineLevel(pPr: XmlNode | null, styles: Map<string, StyleInfo>): number | null {
  const direct = attr(child(pPr, 'outlineLvl'), 'val');
  if (direct !== null && Number.isFinite(Number(direct))) return Number(direct);
  const styleId = attr(child(pPr, 'pStyle'), 'val') ?? '';
  const style = styles.get(styleId);
  if (style?.outline !== null && style?.outline !== undefined) return style.outline;
  return null;
}

function detectHeading(
  pPr: XmlNode | null,
  parts: ParagraphPart[],
  allBold: boolean,
  styles: Map<string, StyleInfo>,
): { isHeading: boolean; level: number } {
  const text = paragraphText(parts);
  if (!text) return { isHeading: false, level: 1 };
  const styleId = attr(child(pPr, 'pStyle'), 'val') ?? '';
  const style = styles.get(styleId);
  const outline = outlineLevel(pPr, styles);
  if (outline !== null) return { isHeading: true, level: Math.max(1, Math.min(6, outline + 1)) };
  if (style && HEADING_STYLE_RE.test(style.name)) {
    const m = style.name.match(/(\d+)/);
    return { isHeading: true, level: m ? Math.max(1, Math.min(6, Number(m[1]))) : 1 };
  }
  // Отчёты часто верстают в Normal: заголовок = короткий жирный абзац
  // с номером раздела (`4.1. …`) или без него (титул/название работы).
  const numbered = /^\s*\d+(?:\.\d+)*[.)]?\s+\S/.test(text);
  const short = text.length <= 140;
  const words = text.split(/\s+/).filter(Boolean).length;
  if (short && allBold && (numbered || words <= 10)) return { isHeading: true, level: 1 };
  return { isHeading: false, level: 1 };
}

function paragraphIsList(pPr: XmlNode | null): boolean {
  if (child(pPr, 'numPr')) return true;
  return false;
}

function tableRows(tbl: XmlNode): string[][] {
  return children(tbl, 'tr').map((tr) =>
    children(tr, 'tc').map((tc) =>
      children(tc, 'p')
        .map((p) => paragraphText(collectParagraph(p, { images: 0, objects: 0 }).parts))
        .filter(Boolean)
        .join(' ')
        .trim(),
    ),
  );
}

function walkBlocks(
  body: XmlNode,
  styles: Map<string, StyleInfo>,
  stats: DocxStats,
  notes: string[],
): DocxItem[] {
  const items: DocxItem[] = [];
  const tableCount = { n: 0 };

  const walk = (node: XmlNode) => {
    for (const c of node.children) {
      if (typeof c === 'string') continue;
      const n = localName(c.name);
      if (n === 'sectPr') continue;
      if (n === 'sdt') {
        walk(child(c, 'sdtContent') ?? c);
        continue;
      }
      if (n === 'tbl') {
        const rows = tableRows(c).filter((r) => r.some((cell) => cell.trim()));
        if (rows.length) {
          tableCount.n++;
          stats.tables++;
          items.push({ kind: 'table', text: `Таблица ${tableCount.n}`, rows });
        }
        continue;
      }
      if (n !== 'p') {
        walk(c);
        continue;
      }

      const pPr = child(c, 'pPr');
      const info = { images: 0, objects: 0 };
      const collected = collectParagraph(c, info);
      const parts = collected.parts;
      stats.images += info.images;
      stats.objects += info.objects;
      const text = paragraphText(parts);
      if (!text && !parts.some((p) => p.type === 'formula')) continue;

      const heading = detectHeading(pPr, parts, collected.allBold, styles);
      if (heading.isHeading) {
        stats.headings++;
        items.push({ kind: 'heading', text, level: heading.level });
        continue;
      }

      const isList = paragraphIsList(pPr);
      if (isList) stats.lists++;
      else stats.paragraphs++;

      // OMML-формулы идут отдельными блоками; текст вокруг остаётся текстом.
      for (const part of parts) {
        if (part.type === 'formula') {
          stats.ommlFormulas++;
          items.push({ kind: 'formula', text: part.text });
        } else if (part.text.trim()) {
          items.push({ kind: isList ? 'list' : 'text', text: part.text.trim() });
        }
      }
    }
  };

  walk(body);
  if (stats.images) {
    notes.push(
      `Изображений: ${stats.images}. NyaMath пока не импортирует картинки — они пропущены.`,
    );
  }
  if (stats.objects) {
    notes.push(
      `Объектов OLE: ${stats.objects}. Формулы MathType/Equation 3.0 внутри OLE-объектов не читаются.`,
    );
  }
  return items;
}

/** DOCX-байты → элементы документа (без фильтрации по галочкам). */
export async function parseDocxFile(bytes: Uint8Array): Promise<DocxParseResult> {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    throw new Error('Это не .docx (нет ZIP-подписи). Старый .doc не поддерживается.');
  }
  const entries = await readZipEntries(
    bytes,
    new Set(['word/document.xml', 'word/styles.xml', 'word/numbering.xml']),
  );
  const docXml = entries.get('word/document.xml');
  if (!docXml) throw new Error('DOCX: внутри нет word/document.xml');
  const styles = readStyles(
    entries.get('word/styles.xml')
      ? decodeUtf8(entries.get('word/styles.xml') as Uint8Array)
      : undefined,
  );
  const root = parseDocxXml(decodeUtf8(docXml));
  const body = child(root, 'body') ?? root;
  const stats = emptyDocxStats();
  const notes: string[] = [];
  const items = walkBlocks(body, styles, stats, notes);
  // Текстовые формулы распознаются при конвертации; для диалога посчитаем
  // их заранее, чтобы пользователь видел полное число.
  for (const item of items) {
    if (item.kind === 'text' || item.kind === 'list') {
      const chunks = splitTextChunks(item.text);
      stats.textFormulas += chunks.filter((c) => c.type === 'formula').length;
    }
  }
  stats.equations = stats.ommlFormulas + stats.textFormulas;
  return { items, stats, notes };
}

/** Строка таблицы вида «Параметр | a | 23 мм» → `a := 23 mm =`. */
function tableDataDefinition(cells: string[]): string | null {
  if (cells.length < 3) return null;
  const sym = (cells[1] ?? '').trim();
  const val = (cells[2] ?? '').trim();
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(sym)) return null;
  if (!/^[+\-−]?\d/u.test(val) || val.length > 60) return null;
  const lhs = normalizeDocxMath(sym);
  const rhs = normalizeDocxMath(val);
  if (!lhs || !rhs) return null;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(lhs)) return null;
  return `${lhs} := ${rhs} =`;
}

/** DocxParseResult + выбранные галочки → ImportResult для NyaMath. */
export function docxToImport(
  parsed: DocxParseResult,
  options: DocxImportOptions = {},
): ImportResult {
  const opt = {
    headings: options.headings ?? true,
    text: options.text ?? true,
    lists: options.lists ?? true,
    formulas: options.formulas ?? true,
    tables: options.tables ?? true,
  };
  const blocks: ImportBlock[] = [];
  const notes = [...parsed.notes];
  let y = 60;
  const seenDefs = new Set<string>();
  const push = (kind: ImportBlock['kind'], body: string, dy: number) => {
    // Одно и то же присваивание может встретиться в таблице данных и в прозе.
    if (kind === 'math' && /^[\p{L}_][\p{L}\p{N}_]* := /u.test(body)) {
      if (seenDefs.has(body)) return;
      seenDefs.add(body);
    }
    blocks.push({ kind, body, x: 80, y });
    y += dy;
  };

  for (const item of parsed.items) {
    if (item.kind === 'heading') {
      if (!opt.headings) continue;
      push('text', `// ${item.text}`, 56);
      continue;
    }
    if (item.kind === 'list') {
      if (!opt.lists && !opt.text) continue;
      const body = item.text.replace(/^[-–—•]\s*/, '');
      push('text', opt.lists ? `// • ${body}` : `// ${body}`, 44);
      continue;
    }
    if (item.kind === 'table') {
      if (!opt.tables) continue;
      const rows = item.rows ?? [];
      for (const row of rows) {
        const cells = row.map((cell) => cell.replace(/\s+/g, ' ').trim());
        const def = tableDataDefinition(cells);
        if (def) {
          push('math', def, 72);
          continue;
        }
        const line = cells.join(' | ');
        if (line.trim()) push('text', `// ${line}`, 32);
      }
      continue;
    }
    if (item.kind === 'text') {
      if (!opt.text && !opt.formulas) continue;
      // Если формул нет — это обычный текст. Если есть — вытаскиваем
      // встроенные формулы и оставляем вокруг них текст.
      const chunks = opt.formulas
        ? splitTextChunks(item.text)
        : [{ type: 'text' as const, text: item.text }];
      for (const chunk of chunks) {
        if (chunk.type === 'formula') {
          if (opt.formulas) push('math', chunk.text, 72);
        } else if (opt.text) {
          push('text', `// ${chunk.text}`, 40);
        }
      }
      continue;
    }
    if (item.kind === 'formula') {
      if (!opt.formulas) continue;
      for (const part of splitFormulaStatements(item.text)) {
        const code = formulaToBlock(part);
        if (code) push('math', code, 72);
        else notes.push(`Формула без «=» пропущена: ${part.slice(0, 80)}`);
      }
      continue;
    }
  }

  if (parsed.stats.images && opt.text) {
    notes.push('Картинки из Word не переносятся: в NyaMath пока нет блока изображения.');
  }
  return { blocks, notes, format: 'docx' };
}

/**
 * Формула (OMML или строка) → блок NyaMath. Всё после готового результата
 * после `=` отбрасывается, чтобы NyaMath сам пересчитал и показал его.
 */
export function formulaToBlock(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const def = s.indexOf(':=');
  if (def > 0) {
    const lhs = normalizeDocxMath(s.slice(0, def));
    const rhs = normalizeDocxMath(s.slice(def + 2).replace(/=+\s*$/, ''));
    if (lhs && rhs) return `${lhs} := ${rhs} =`;
  }
  // OMML-формула уже размечена: скобки в начале — часть выражения, не мусор.
  return formulaFromSegment(s, false);
}

/** Быстрые счётчики для диалога (после парсинга и без учёта галочек). */
export function docxHasItems(parsed: DocxParseResult): boolean {
  return parsed.items.length > 0;
}
