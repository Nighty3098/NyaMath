import { describe, expect, it } from 'vitest';
import { mathToOmml, xmlEscape } from './omml';

describe('omml', () => {
  it('степень → структурный sSup', () => {
    const xml = mathToOmml('x^2');
    expect(xml).toContain('<m:sSup>');
    expect(xml).toContain('<m:sup>');
    expect(xml).toContain('x');
  });

  it('дробь → m:f с числителем и знаменателем', () => {
    const xml = mathToOmml('a/(b+c)');
    expect(xml).toContain('<m:f>');
    expect(xml).toContain('<m:num>');
    expect(xml).toContain('<m:den>');
  });

  it('sqrt → радикал без степени', () => {
    const xml = mathToOmml('sqrt(x+1)');
    expect(xml).toContain('<m:rad>');
    expect(xml).toContain('<m:degHide m:val="1"/>');
  });

  it('индекс и степень → sSubSup', () => {
    const xml = mathToOmml('V_0^2');
    expect(xml).toContain('<m:sSubSup>');
    expect(xml).toContain('<m:sub>');
    expect(xml).toContain('<m:sup>');
  });

  it('много букв в имени функции → прямой шрифт', () => {
    const xml = mathToOmml('sin(x)');
    expect(xml).toContain('<m:sty m:val="p"/>');
    expect(xml).toContain('sin');
  });

  it('экранирует XML и переносит строки', () => {
    expect(xmlEscape('a<b&c')).toBe('a&lt;b&amp;c');
    const xml = mathToOmml('a < b\nc > d');
    expect(xml).toContain('&lt;');
    expect(xml).not.toContain('\n');
  });

  it('матрица не ломает вывод: текстовый run внутри oMath', () => {
    const xml = mathToOmml('[1, 2; 3, 4]');
    expect(xml.startsWith('<m:oMath>')).toBe(true);
    expect(xml.endsWith('</m:oMath>')).toBe(true);
    expect(xml).toContain('1');
  });

  it('пустой ввод → пустая строка', () => {
    expect(mathToOmml('   ')).toBe('');
  });
});
