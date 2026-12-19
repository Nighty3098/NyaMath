/**
 * engine/fft.ts — быстрое преобразование Фурье на Float64Array.
 *
 * Раньше бабочки работали с объектами `{re, im}`: на 50k точках это миллионы
 * аллокаций и тяжёлый GC. Теперь данные в двух Float64Array, а для длин не
 * степени двойки используется Bluestein (chirp-z) поверх radix-2.
 *
 * Соглашение о знаке: forward — exp(-i·2πkn/N), inverse дополнительно делит на N.
 * Численный результат тот же, что у прямого ДПФ (проверяется тестами).
 */

export interface ComplexArray {
  re: Float64Array;
  im: Float64Array;
}

/** In-place radix-2 DIT FFT; длина обязана быть степенью двойки. */
function fftPow2(re: Float64Array, im: Float64Array, invert: boolean): void {
  const n = re.length;
  if (n <= 1) return;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i] as number;
      re[i] = re[j] as number;
      re[j] = t;
      t = im[i] as number;
      im[i] = im[j] as number;
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((invert ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const vr = (re[b] as number) * cr - (im[b] as number) * ci;
        const vi = (re[b] as number) * ci + (im[b] as number) * cr;
        const ur = re[a] as number;
        const ui = im[a] as number;
        re[a] = ur + vr;
        im[a] = ui + vi;
        re[b] = ur - vr;
        im[b] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  if (invert) {
    for (let i = 0; i < n; i++) {
      re[i] = (re[i] as number) / n;
      im[i] = (im[i] as number) / n;
    }
  }
}

/** FFT любой длины; вход не мутируется. */
export function fft(reIn: Float64Array, imIn: Float64Array, invert: boolean): ComplexArray {
  const n = reIn.length;
  if (n <= 1) return { re: Float64Array.from(reIn), im: Float64Array.from(imIn) };
  if ((n & (n - 1)) === 0) {
    const re = Float64Array.from(reIn);
    const im = Float64Array.from(imIn);
    fftPow2(re, im, invert);
    return { re, im };
  }
  const sign = invert ? 1 : -1;
  let m = 1;
  while (m < 2 * n + 1) m <<= 1;
  const ar = new Float64Array(m);
  const ai = new Float64Array(m);
  const br = new Float64Array(m);
  const bi = new Float64Array(m);
  for (let k = 0; k < n; k++) {
    // k² по модулю 2n: аргумент чирпа периодичен, и это защищает от потери точности
    const ang = (sign * Math.PI * ((k * k) % (2 * n))) / n;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    ar[k] = (reIn[k] as number) * wr - (imIn[k] as number) * wi;
    ai[k] = (reIn[k] as number) * wi + (imIn[k] as number) * wr;
    br[k] = wr;
    bi[k] = -wi;
    if (k > 0) {
      br[m - k] = wr;
      bi[m - k] = -wi;
    }
  }
  fftPow2(ar, ai, false);
  fftPow2(br, bi, false);
  for (let k = 0; k < m; k++) {
    const rr = (ar[k] as number) * (br[k] as number) - (ai[k] as number) * (bi[k] as number);
    const ii = (ar[k] as number) * (bi[k] as number) + (ai[k] as number) * (br[k] as number);
    ar[k] = rr;
    ai[k] = ii;
  }
  fftPow2(ar, ai, true);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const ang = (sign * Math.PI * ((k * k) % (2 * n))) / n;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    re[k] = (ar[k] as number) * wr - (ai[k] as number) * wi;
    im[k] = (ar[k] as number) * wi + (ai[k] as number) * wr;
  }
  if (invert) {
    for (let k = 0; k < n; k++) {
      re[k] = (re[k] as number) / n;
      im[k] = (im[k] as number) / n;
    }
  }
  return { re, im };
}
