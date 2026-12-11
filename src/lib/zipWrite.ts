/**
 * lib/zipWrite — минимальный ZIP-writer без зависимостей (метод store).
 *
 * Нужен для настоящих Office-форматов: `.docx` и `.xlsx` — это ZIP-архивы
 * с XML-частями. Хранимые (несжатые) записи валидны для Word/Excel/LibreOffice
 * и не требуют `CompressionStream`, поэтому writer работает и в старом Electron.
 * Чтение архива уже есть в `docxImport.ts` (local/central headers, inflate).
 */

/** Таблица CRC-32 (IEEE 802.3, полином 0xEDB88320) — считается один раз. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 байтов (тот же алгоритм, что в ZIP-заголовках). */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ (bytes[i] as number)) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** DOS-время/дата из Date (ZIP хранит локальное время без зоны). */
function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time:
      (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/** Растущий байтовый буфер для сборки ZIP без лишних копий. */
class ByteSink {
  private chunks: Uint8Array[] = [];
  length = 0;

  push(bytes: Uint8Array): void {
    this.chunks.push(bytes);
    this.length += bytes.length;
  }

  u16(v: number): void {
    this.push(new Uint8Array([v & 0xff, (v >>> 8) & 0xff]));
  }

  u32(v: number): void {
    this.push(
      new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]),
    );
  }

  concat(): Uint8Array {
    const out = new Uint8Array(this.length);
    let off = 0;
    for (const c of this.chunks) {
      out.set(c, off);
      off += c.length;
    }
    return out;
  }
}

export interface ZipEntry {
  /** Путь внутри архива: `[Content_Types].xml`, `word/document.xml`, … */
  name: string;
  data: string | Uint8Array;
}

/**
 * Собрать ZIP (метод store) из частей.
 * @param entries части архива; порядок сохраняется
 * @param date время файлов (по умолчанию «сейчас»; в тестах фиксируется)
 */
export function zipStore(entries: ZipEntry[], date = new Date()): Uint8Array {
  const { time, date: dosDate } = dosDateTime(date);
  const sink = new ByteSink();
  const central: Array<{
    name: Uint8Array;
    crc: number;
    size: number;
    offset: number;
  }> = [];

  for (const entry of entries) {
    const name = utf8(entry.name);
    const data = typeof entry.data === 'string' ? utf8(entry.data) : entry.data;
    const crc = crc32(data);
    const offset = sink.length;

    // local file header
    sink.u32(0x04034b50);
    sink.u16(20); // version needed
    sink.u16(0x0800); // UTF-8 names
    sink.u16(0); // method: store
    sink.u16(time);
    sink.u16(dosDate);
    sink.u32(crc);
    sink.u32(data.length);
    sink.u32(data.length);
    sink.u16(name.length);
    sink.u16(0); // extra
    sink.push(name);
    sink.push(data);

    central.push({ name, crc, size: data.length, offset });
  }

  const centralStart = sink.length;
  for (const e of central) {
    // central directory header
    sink.u32(0x02014b50);
    sink.u16(20); // version made by
    sink.u16(20); // version needed
    sink.u16(0x0800);
    sink.u16(0);
    sink.u16(time);
    sink.u16(dosDate);
    sink.u32(e.crc);
    sink.u32(e.size);
    sink.u32(e.size);
    sink.u16(e.name.length);
    sink.u16(0); // extra
    sink.u16(0); // comment
    sink.u16(0); // disk
    sink.u16(0); // internal attrs
    sink.u32(0); // external attrs
    sink.u32(e.offset);
    sink.push(e.name);
  }
  const centralSize = sink.length - centralStart;

  // end of central directory
  sink.u32(0x06054b50);
  sink.u16(0);
  sink.u16(0);
  sink.u16(central.length);
  sink.u16(central.length);
  sink.u32(centralSize);
  sink.u32(centralStart);
  sink.u16(0); // comment

  return sink.concat();
}
