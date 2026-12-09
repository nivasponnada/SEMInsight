// Radix-2 in-place complex FFT shared by the TEM and optics modules. Pure functions.
// Arrays re, im hold a row-major nx × ny complex field (nx, ny powers of two).
// Forward transform uses e^{−2πi kn/N}; the inverse is scaled by 1/(nx·ny).

const tables = new Map();
function table(N) {
  let t = tables.get(N);
  if (t) return t;
  if (N < 2 || (N & (N - 1))) throw new Error(`FFT size must be a power of two, got ${N}`);
  const bits = Math.log2(N), rev = new Uint32Array(N);
  for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  const cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = Math.sin((2 * Math.PI * i) / N); }
  t = { rev, cosT, sinT };
  tables.set(N, t);
  return t;
}

/** 1D FFT of N points stored at re/im[off + i·stride], in place. */
export function fft1(re, im, N, off = 0, stride = 1, inverse = false) {
  const { rev, cosT, sinT } = table(N);
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { const a = off + i * stride, b = off + j * stride; let t = re[a]; re[a] = re[b]; re[b] = t; t = im[a]; im[a] = im[b]; im[b] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let s = 0; s < N; s += size) for (let k = 0; k < half; k++) {
      const wr = cosT[k * step], wi = inverse ? sinT[k * step] : -sinT[k * step];
      const a = off + (s + k) * stride, b = off + (s + k + half) * stride;
      const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}

/** 2D FFT of an nx (row length) × ny field, in place. Inverse scaled by 1/(nx·ny). */
export function fft2(re, im, nx, inverse = false, ny = nx) {
  for (let j = 0; j < ny; j++) fft1(re, im, nx, j * nx, 1, inverse);
  for (let i = 0; i < nx; i++) fft1(re, im, ny, i, nx, inverse);
  if (inverse) { const s = 1 / (nx * ny); for (let k = 0; k < nx * ny; k++) { re[k] *= s; im[k] *= s; } }
}
