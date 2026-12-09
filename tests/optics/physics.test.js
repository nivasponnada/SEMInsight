// Tests for src/optics/physics.js (spec §5.1, sanity table §7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../src/optics/physics.js';
import { index } from '../../src/optics/materials.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b} ± ${tol}, got ${a}`);
const rel = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${msg ?? ''} expected ${b} (rel ${tol}), got ${a}`);

test('E4 Airy: first zero of J1 is 3.8317 and gives 0.6098 λ/NA', () => {
  const v1 = P.besselJ1FirstZero();
  near(v1, 3.8317, 1e-4, 'J1 zero');
  near(v1 / (2 * Math.PI), 0.6098, 1e-4, 'coefficient');
  // Airy intensity vanishes at r = v1 λ /(2π NA)
  const r0 = (v1 * 266) / (2 * Math.PI * 0.9);
  assert.ok(P.airy(r0, 266, 0.9) < 1e-10);
  near(P.airy(0, 266, 0.9), 1, 1e-12, 'centre');
});

test('E4 Rayleigh R sanity values (§7)', () => {
  near(P.rayleighR(266, 0.9), 180.3, 0.05);
  near(P.rayleighR(193, 0.9), 130.8, 0.05);
  near(P.rayleighR(532, 0.5), 649.0, 0.05);
});

test('E5 DoF: exact and paraxial values (§7)', () => {
  near(P.dofExact(266, 0.9), 235.8, 0.05);
  near(P.dofParaxial(266, 0.9), 328.4, 0.05);
  near(P.dofExact(266, 0.5), 992.7, 0.05);
  near(P.dofParaxial(266, 0.5), 1064, 1e-9);
  near(P.dofExact(266, 0.9) / P.dofParaxial(266, 0.9), 0.718, 5e-4, 'exact/paraxial at NA 0.9');
});

test('E5 DoF scales as NA⁻² in the paraxial limit; exact ratio for 0.45 → 0.90', () => {
  for (const NA of [0.001, 0.01]) near((P.dofExact(266, NA) * NA * NA) / 266, 1, 1e-4, `NA ${NA}`);
  near(P.dofParaxial(266, 0.45) / P.dofParaxial(266, 0.9), 4, 1e-12, 'paraxial ratio');
  near(P.dofExact(266, 0.45) / P.dofExact(266, 0.9), 5.27, 0.005, 'exact ratio');
});

test('E8 Nyquist pixel λ/(4NA)', () => near(P.nyquistPixel(266, 0.9), 73.9, 0.05));

test('E9 Rayleigh scattering sanity (§7): d 20 nm, λ 266 nm, m 1.5', () => {
  near((Math.PI * 20) / 266, 0.2362, 1e-4, 'x');
  rel(P.rayleighQsca(20, 266, 1.5), 7.18e-4, 1e-3, 'Qsca');
  rel(P.rayleighSigma(20, 266, 1.5), 0.2256, 1e-3, 'σ nm²');
  // complex index: Clausius–Mossotti factor reduces to the real case when κ = 0
  rel(P.rayleighQsca(20, 266, { re: 1.5, im: 0 }), P.rayleighQsca(20, 266, 1.5), 1e-14);
  // polarisability volume 4πa³L
  rel(P.polarisability(20, 1.5).re, 4 * Math.PI * 1000 * (1.25 / 4.25), 1e-12);
});

test('E10 darkfield ∝ d⁶, brightfield ∝ d³: 40 vs 20 nm', () => {
  near(P.darkfieldScale(40, 266) / P.darkfieldScale(20, 266), 64, 1e-9);
  near(P.brightfieldScale(40, 266) / P.brightfieldScale(20, 266), 8, 1e-9);
});

test('E11 fringe period λ/(2n) for SiO₂ from the materials table', () => {
  near(P.fringePeriod(532, index('SiO2', 532).re), 182, 0.5);
  near(P.fringePeriod(266, index('SiO2', 266).re), 88.7, 0.1);
});

test('E14 Malus 60° → 0.25', () => near(P.malus(Math.PI / 3), 0.25, 1e-12));

test('E16 shot + read noise: 10⁴ e⁻, σ_r 10 e⁻ → 100.5 e⁻', () => near(P.noiseSigma(1e4, 10), 100.5, 0.01));

test('E20 throughput (illustrative): p 50 nm, 10¹⁰ px/s, 60 s → 1.25 WPH', () => {
  const t = P.throughput({ pixel: 50 });
  near(t.scanSeconds, 2827.4, 0.1);
  near(t.wph, 1.25, 0.005);
  // halving the pixel quarters WPH when overhead is negligible
  near(P.throughput({ pixel: 25, overhead: 0 }).wph / P.throughput({ pixel: 50, overhead: 0 }).wph, 0.25, 1e-12);
});

test('E1 Poisson yield D0 0.1 cm⁻², A 1 cm² → 0.905', () => near(P.poissonYield(0.1, 1), 0.905, 5e-4));

test('E3 sine condition and coherence factor', () => {
  near(P.pupilRadius(2, 0.9), 1.8, 1e-12);
  near(P.coherenceFactor(0.45, 0.9), 0.5, 1e-12);
});

test('E6 Maréchal: W_rms = λ/14 gives S ≥ 0.8', () => {
  assert.ok(P.strehl(1 / 14, 1) >= 0.8);
  near(P.strehl(0, 1), 1, 0);
});

test('E7 chromatic shift f/V', () => near(P.chromaticShift(2, 64.2), 2 / 64.2, 1e-15));

test('E21 purity and reviews needed', () => {
  near(P.purity(10, 90), 0.1, 1e-12);
  near(P.reviewsNeeded(5, 0.1), 50, 1e-9);
  assert.equal(P.reviewsNeeded(5, 0), Infinity);
});

test('Band sampling: Gauss–Legendre is exact for polynomials of degree ≤ 2N − 1', () => {
  for (const N of [7, 11, 15]) {
    const { x, w } = P.gaussLegendre(N);
    near(w.reduce((a, b) => a + b, 0), 2, 1e-13, `Σw N=${N}`);
    for (let k = 0; k <= 2 * N - 1; k++) {
      const q = x.reduce((s, xi, i) => s + w[i] * xi ** k, 0), exact = k % 2 ? 0 : 2 / (k + 1);
      near(q, exact, 1e-12, `N=${N} k=${k}`);
    }
  }
});

test('Band sampling: adaptive node count N = clamp(7, 15, ⌈4 n_fr⌉ + 3)', () => {
  const cases = [[0, 7], [1, 7], [1.01, 8], [2, 11], [3, 15], [10, 15]];
  for (const [nfr, N] of cases) assert.equal(P.bandNodes(nfr), N, `n_fr ${nfr}`);
  // n_fr from the fringe condition: SiO₂ 500 nm, n 1.5, band 300 ± 50 nm → 1.667 cycles
  near(P.fringeCycles(1.5, 500, 100, 300), 1.6667, 1e-4);
  const b = P.bandSamples(300, 100, { nfr: 1.6667 });
  assert.equal(b.N, 10);
  near(b.weights.reduce((a, c) => a + c, 0), 1, 1e-13, 'Σ weights');
  assert.ok(b.lambdas.every((l) => l > 250 && l < 350));
  near(b.lambdas[0] + b.lambdas[b.N - 1], 600, 1e-9, 'symmetric');
  assert.equal(P.bandSamples(300, 0).N, 1);
  assert.equal(P.bandSamples(300, 200, { nfr: 40 }).approximate, true);
  assert.equal(P.bandSamples(300, 200, { nfr: 4.33 }).approximate, true); // 0.29 cycles/node
  assert.equal(P.bandSamples(300, 200, { nfr: 3.27 }).approximate, false); // 0.22 cycles/node, 1.4 % error
});
