import { describe, expect, it } from 'vitest';
import { crc32, zipStore, type ZipEntry } from './zipWrite';

/** Разбор хранимого ZIP для проверки writer'а (аналог readZipEntries в docxImport). */
function unzip(bytes: Uint8Array): Map<string, string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  expect(eocd).toBeGreaterThanOrEqual(0);
  const count = dv.getUint16(eocd + 10, true);
  let pos = dv.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  for (let k = 0; k < count; k++) {
    expect(dv.getUint32(pos, true)).toBe(0x02014b50);
    const method = dv.getUint16(pos + 10, true);
    const csize = dv.getUint32(pos + 20, true);
    const nameLen = dv.getUint16(pos + 28, true);
    const extraLen = dv.getUint16(pos + 30, true);
    const commentLen = dv.getUint16(pos + 32, true);
    const local = dv.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;
    expect(method).toBe(0);
    expect(dv.getUint32(local, true)).toBe(0x04034b50);
    const lnLen = dv.getUint16(local + 26, true);
    const lxLen = dv.getUint16(local + 28, true);
    const start = local + 30 + lnLen + lxLen;
    out.set(name, new TextDecoder().decode(bytes.subarray(start, start + csize)));
  }
  return out;
}

describe('zipWrite', () => {
  it('CRC-32 совпадает с эталоном IEEE', () => {
    // Стандартная проверка: CRC-32("123456789") = 0xCBF43926
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('собирает валидный архив из строк и байтов', () => {
    const entries: ZipEntry[] = [
      { name: '[Content_Types].xml', data: '<Types/>' },
      { name: 'word/document.xml', data: '<w:document>Привет</w:document>' },
      { name: 'bin/data.bin', data: new Uint8Array([1, 2, 3]) },
    ];
    const bytes = zipStore(entries, new Date(2026, 0, 2, 3, 4, 6));
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const files = unzip(bytes);
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml',
      'word/document.xml',
      'bin/data.bin',
    ]);
    expect(files.get('word/document.xml')).toBe('<w:document>Привет</w:document>');
  });

  it('детерминирован при фиксированной дате', () => {
    const date = new Date(2026, 5, 1, 12, 0, 0);
    const a = zipStore([{ name: 'a.txt', data: 'x' }], date);
    const b = zipStore([{ name: 'a.txt', data: 'x' }], date);
    expect([...a]).toEqual([...b]);
  });

  it('пустой архив — только EOCD', () => {
    const bytes = zipStore([], new Date(2026, 0, 1));
    expect(bytes.length).toBe(22);
  });
});
