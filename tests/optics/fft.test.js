// Tests for src/core/fft.js (shared by TEM and optics).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fft1, fft2 } from '../../src/core/fft.js';
import { rng } from '../../src/optics/noise.js';

test('1D FFT matches a direct DFT (N = 16)', () => {
  const N = 16, r = rng(5), re = Float64Array.from({ length: N }, r), im = Float64Array.from({ length: N }, r);
  const dre = new Float64Array(N), dim = new Float64Array(N);
  for (let k = 0; k < N; k++) for (let n = 0; n < N; n++) {
    const a = (-2 * Math.PI * k * n) / N; dre[k] += re[n] * Math.cos(a) - im[n] * Math.sin(a); dim[k] += re[n] * Math.sin(a) + im[n] * Math.cos(a);
  }
  fft1(re, im, N);
  for (let k = 0; k < N; k++) { assert.ok(Math.abs(re[k] - dre[k]) < 1e-12); assert.ok(Math.abs(im[k] - dim[k]) < 1e-12); }
});

test('2D FFT: delta → constant, round trip, Parseval (64 × 32)', () => {
  const nx = 64, ny = 32, n = nx * ny;
  const re = new Float64Array(n), im = new Float64Array(n); re[0] = 1;
  fft2(re, im, nx, false, ny);
  assert.ok(re.every((v) => Math.abs(v - 1) < 1e-14) && im.every((v) => Math.abs(v) < 1e-14));
  const r = rng(8), a = Float64Array.from({ length: n }, r), b = Float64Array.from({ length: n }, r);
  const a0 = Float64Array.from(a), b0 = Float64Array.from(b);
  const e0 = a.reduce((s, v, i) => s + v * v + b[i] * b[i], 0);
  fft2(a, b, nx, false, ny);
  const e1 = a.reduce((s, v, i) => s + v * v + b[i] * b[i], 0) / n;
  assert.ok(Math.abs(e1 - e0) / e0 < 1e-12, 'Parseval');
  fft2(a, b, nx, true, ny);
  for (let i = 0; i < n; i++) { assert.ok(Math.abs(a[i] - a0[i]) < 1e-12 && Math.abs(b[i] - b0[i]) < 1e-12); }
});

test('Non-power-of-two size is rejected', () => {
  assert.throws(() => fft1(new Float64Array(12), new Float64Array(12), 12));
});
