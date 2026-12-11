/**
 * lib/omml — NyaMath-выражение → Office Math (OMML) для настоящего `.docx`.
 *
 * Обратная сторона импорта из Word (`docxImport.ts` читает OMML). Здесь не
 * полный конвертер LaTeX, а честный разбор обычной записи листа:
 * числа, переменные, `+ - * /`, степени `^`, индексы `_`, скобки, `sqrt(...)`.
 * Дроби и степени становятся структурной математикой Word, а не текстом.
 * Матрицы и нестандартные конструкции деградируют в обычный math-run.
 */

/** XML-экранирование текста и атрибутов. */
export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface Token {
  value: string;
  /** num | ident | op | punct */
  type: 'num' | 'ident' | 'op' | 'punct';
}

const MULTI_OPS = [':=', '==', '!=', '<=', '>=', '->', '..'];

function tokenize(input: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const isLetter = (ch: string): boolean => /[\p{L}]/u.test(ch);
  const isDigit = (ch: string): boolean => /[0-9]/.test(ch);
  while (i < input.length) {
    const ch = input[i] as string;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const multi = MULTI_OPS.find((op) => input.startsWith(op, i));
    if (multi) {
      out.push({ value: multi, type: 'op' });
      i += multi.length;
      continue;
    }
    if (isDigit(ch) || (ch === '.' && isDigit(input[i + 1] ?? ''))) {
      let j = i;
      while (j < input.length && /[0-9.]/.test(input[j] as string)) j++;
      out.push({ value: input.slice(i, j), type: 'num' });
      i = j;
      continue;
    }
    if (isLetter(ch) || ch === '$') {
      let j = i;
      while (j < input.length && (isLetter(input[j] as string) || isDigit(input[j] as string))) {
        j++;
      }
      out.push({ value: input.slice(i, j), type: 'ident' });
      i = j;
      continue;
    }
    if ('+-*/^_=<>'.includes(ch)) {
      out.push({ value: ch === '-' ? '−' : ch, type: 'op' });
      i++;
      continue;
    }
    if ('()[]{},;|'.includes(ch)) {
      out.push({ value: ch, type: 'punct' });
      i++;
      continue;
    }
    // незнакомый символ (юникод-оператор, кириллическая буква уже выше) — как есть
    out.push({ value: ch, type: 'op' });
    i++;
  }
  return out;
}

function run(text: string, plain = false): string {
  if (!text) return '';
  const rPr = plain ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : '';
  return `<m:r>${rPr}<m:t xml:space="preserve">${xmlEscape(text)}</m:t></m:r>`;
}

function frac(num: string, den: string): string {
  return `<m:f><m:num>${num}</m:num><m:den>${den}</m:den></m:f>`;
}

function sup(base: string, exp: string): string {
  return `<m:sSup><m:e>${base}</m:e><m:sup>${exp}</m:sup></m:sSup>`;
}

function sub(base: string, index: string): string {
  return `<m:sSub><m:e>${base}</m:e><m:sub>${index}</m:sub></m:sSub>`;
}

function subSup(base: string, index: string, exp: string): string {
  return `<m:sSubSup><m:e>${base}</m:e><m:sub>${index}</m:sub><m:sup>${exp}</m:sup></m:sSubSup>`;
}

function radical(body: string): string {
  return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${body}</m:e></m:rad>`;
}

function delimiter(body: string, beg: string, end: string): string {
  return `<m:d><m:dPr><m:begChr m:val="${xmlEscape(beg)}"/><m:endChr m:val="${xmlEscape(end)}"/></m:dPr><m:e>${body}</m:e></m:d>`;
}

/** Собирает текст токенов обратно для «сырых» конструкций вроде матриц. */
function tokensToText(tokens: Token[]): string {
  let out = '';
  for (const tok of tokens) {
    const prev = out[out.length - 1] ?? '';
    const needSpace =
      out.length > 0 &&
      /[\p{L}\p{N}]$/u.test(prev) &&
      /^[\p{L}\p{N}]/u.test(tok.value);
    out += (needSpace ? ' ' : '') + tok.value;
  }
  return out;
}

class OmmlParser {
  private i = 0;
  private readonly tokens: Token[];
  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  parse(): string {
    const out = this.expr();
    if (this.i < this.tokens.length) throw new Error('omml: trailing tokens');
    return out;
  }

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private next(): Token {
    const tok = this.tokens[this.i++];
    if (!tok) throw new Error('omml: unexpected end');
    return tok;
  }

  private eat(value: string): boolean {
    if (this.peek()?.value === value) {
      this.i++;
      return true;
    }
    return false;
  }

  private startsPrimary(): boolean {
    const tok = this.peek();
    if (!tok) return false;
    return tok.type === 'num' || tok.type === 'ident' || tok.value === '(' || tok.value === '[';
  }

  private expr(): string {
    let left = this.term();
    for (;;) {
      const op = this.peek()?.value;
      if (op !== '+' && op !== '−') break;
      this.next();
      const right = this.term();
      left += run(` ${op} `, true) + right;
    }
    return left;
  }

  private term(): string {
    let left = this.unary();
    for (;;) {
      const tok = this.peek();
      if (tok?.value === '*') {
        this.next();
        left += run('·', true) + this.unary();
      } else if (tok?.value === '/') {
        this.next();
        left = frac(left, this.unary());
      } else if (this.startsPrimary()) {
        // неявное умножение: 2x, (a+b)(c-d)
        left += this.unary();
      } else break;
    }
    return left;
  }

  private unary(): string {
    if (this.eat('−')) return run('−', true) + this.unary();
    if (this.eat('+')) return this.unary();
    return this.power();
  }

  private power(): string {
    const base = this.primary();
    let index: string | null = null;
    let exponent: string | null = null;
    for (;;) {
      if (!index && this.eat('_')) index = this.primary();
      else if (!exponent && this.eat('^')) exponent = this.unary();
      else break;
    }
    if (index && exponent) return subSup(base, index, exponent);
    if (index) return sub(base, index);
    if (exponent) return sup(base, exponent);
    return base;
  }

  private primary(): string {
    const tok = this.next();
    if (tok.type === 'num') return run(tok.value, true);
    if (tok.type === 'ident') {
      const isFunc = tok.value.length > 1;
      const head = run(tok.value, isFunc);
      if (this.peek()?.value === '(') {
        this.next(); // съесть открывающую скобку вызова
        const body = this.groupUntil(')');
        if (tok.value === 'sqrt') return radical(body);
        return head + delimiter(body, '(', ')');
      }
      return head;
    }
    if (tok.value === '(') return delimiter(this.groupUntil(')'), '(', ')');
    if (tok.value === '[') {
      const raw = this.rawUntil('[', ']');
      return raw;
    }
    if (tok.value === '|') {
      // |x| → модуль, если есть закрывающая черта
      const body = this.groupUntil('|');
      return delimiter(body, '|', '|');
    }
    return run(tok.value, true);
  }

  /** Содержимое уже открытой скобки: выражение до закрывающего токена. */
  private groupUntil(close: string): string {
    const out = this.expr();
    if (!this.eat(close)) throw new Error(`omml: missing ${close}`);
    return out;
  }

  /** Открывающая скобка уже съедена: собираем «как есть» до парной закрывающей. */
  private rawUntil(open: string, close: string): string {
    let depth = 1;
    const collected: Token[] = [{ value: open, type: 'punct' }];
    while (this.i < this.tokens.length) {
      const tok = this.next();
      collected.push(tok);
      if (tok.value === open) depth++;
      else if (tok.value === close) {
        depth--;
        if (!depth) break;
      }
    }
    return run(tokensToText(collected), true);
  }
}

/**
 * Выражение → `<m:oMath>…</m:oMath>` (inline-математика внутри `w:p`).
 * Пустой ввод → пустая строка; неразборное выражение → один текстовый run.
 */
export function mathToOmml(input: string): string {
  const text = input.replace(/\r?\n/g, ' ').trim();
  if (!text) return '';
  try {
    const body = new OmmlParser(tokenize(text)).parse();
    return `<m:oMath>${body}</m:oMath>`;
  } catch {
    return `<m:oMath>${run(text)}</m:oMath>`;
  }
}
