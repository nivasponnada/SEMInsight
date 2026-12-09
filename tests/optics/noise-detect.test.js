// Tests for src/optics/noise.js and src/optics/detect.js (spec §5.7, §5.8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../../src/optics/noise.js';
import * as D from '../../src/optics/detect.js';

test('Seeded generator is deterministic', () => {
  const a = N.rng(7), b = N.rng(7);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test('Poisson mean and variance equal λ within 1 % (10⁶ draws; also within 5 standard errors)', () => {
  const n = 1e6;
  for (const lam of [0.5, 5, 50, 5000]) {
    const r = N.rng(1000 + lam), x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = N.poisson(lam, r);
    const { mean, variance } = N.stats(x);
    const seMean = Math.sqrt(lam / n), seVar = Math.sqrt((lam + 2 * lam * lam) / n);
    // Knuth (λ < 30) is exact; the λ ≥ 30 branch rounds a normal variate, adding 1/12 to the variance
    const round = lam >= 30 ? 1 / 12 : 0;
    assert.ok(Math.abs(mean - lam) < 5 * seMean, `mean λ=${lam}: ${mean}`);
    assert.ok(Math.abs(variance - lam) < 5 * seVar + round, `variance λ=${lam}: ${variance}`);
    assert.ok(Math.abs(mean / lam - 1) < 0.01 && Math.abs(variance / lam - 1) < 0.01, `1 % λ=${lam}: ${mean}, ${variance}`);
  }
});

test('Averaging F frames divides the variance by F (σ/√F)', () => {
  const px = 20000, mean = new Float64Array(px).fill(100), sr = 5, r = N.rng(3);
  const v1 = N.stats(N.averageFrames(mean, sr, 1, r)).variance;
  const v16 = N.stats(N.averageFrames(mean, sr, 16, r)).variance;
  const expected = 100 + sr * sr; // shot + read
  assert.ok(Math.abs(v1 / expected - 1) < 0.03, `single frame ${v1}`);
  assert.ok(Math.abs(v16 / (expected / 16) - 1) < 0.03, `16 frames ${v16}`);
  // F = 4 halves σ
  const v4 = N.stats(N.averageFrames(mean, sr, 4, r)).variance;
  assert.ok(Math.abs(Math.sqrt(v4) / Math.sqrt(expected) - 0.5) < 0.02);
});

test('MAD estimate of Gaussian σ within 2 % (10⁵ samples)', () => {
  const r = N.rng(9), x = new Float64Array(1e5);
  for (let i = 0; i < x.length; i++) x[i] = 3 * N.gauss(r) + 10;
  assert.ok(Math.abs(D.madSigma(x) / 3 - 1) < 0.02);
});

const W = 16, H = 16, idx = (x, y) => y * W + x;
const clean = () => new Float64Array(W * H).fill(100);

test('Single-neighbour difference and median-of-3 with a defect in one reference', () => {
  const T = clean(), R1 = clean(), R2 = clean(), R3 = clean();
  T[idx(4, 4)] += 50; R1[idx(10, 10)] += 50; // defect in a reference die
  const Ds = D.diffSingle(T, R1);
  assert.equal(Ds[idx(4, 4)], 50); assert.equal(Ds[idx(10, 10)], -50); // single neighbour: false call at (10,10)
  const Dm = D.diffMedian(T, [R1, R2, R3]);
  assert.equal(Dm[idx(4, 4)], 50); assert.equal(Dm[idx(10, 10)], 0); // median rejects the reference defect
});

test('Double arbitration flags a test-die defect but not a reference-die defect', () => {
  const T = clean(), L = clean(), R = clean();
  T[idx(3, 3)] += 40; L[idx(12, 12)] += 40;
  const { flags } = D.arbitrate(T, L, R, 20);
  assert.equal(flags[idx(3, 3)], 1);
  assert.equal(flags[idx(12, 12)], 0);
  assert.equal(flags.reduce((a, b) => a + b, 0), 1);
});

test('8-connected components and capture/nuisance classification', () => {
  const f = new Uint8Array(W * H);
  f[idx(1, 1)] = 1; f[idx(2, 2)] = 1; // diagonal neighbours: one component
  f[idx(8, 8)] = 1; f[idx(12, 3)] = 1;
  const { count, sizes } = D.components(f, W, H);
  assert.equal(count, 3); assert.deepEqual(sizes.slice(1).sort(), [1, 1, 2]);
  const foot = new Uint8Array(W * H); foot[idx(8, 8)] = 1;
  const c = D.classify(f, W, H, foot);
  assert.equal(c.captured, true); assert.equal(c.nuisance, 2);
});

test('Adaptive thresholds estimate σ separately per care area', () => {
  const r = N.rng(11), n = 40000, Dimg = new Float64Array(n), areas = new Uint8Array(n);
  for (let i = 0; i < n; i++) { areas[i] = i < n / 2 ? 0 : 1; Dimg[i] = (areas[i] ? 4 : 1) * N.gauss(r); }
  const { t, sigma } = D.adaptiveThreshold(Dimg, areas, { 0: 5, 1: 5 });
  assert.ok(Math.abs(sigma[0] - 1) < 0.03 && Math.abs(sigma[1] - 4) < 0.12);
  assert.ok(Math.abs(t[0] - 5 * sigma[0]) < 1e-12 && Math.abs(t[n - 1] - 5 * sigma[1]) < 1e-12);
});
