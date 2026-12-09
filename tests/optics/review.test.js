// Tests added after the independent review (docs/optical-inspection-qc-report.md, "Review findings").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mie } from '../../src/optics/mie.js';
import { index } from '../../src/optics/materials.js';
import * as P from '../../src/optics/physics.js';
import { pupil, mieTable, particleAmplitude, toPixels, wavelengths } from '../../src/optics/imaging.js';
import { normalise, captureMask } from '../../src/optics/inspect.js';

// ------------------------------------------------------------------ E12 defocus sign convention
test('E12 defocus sign: pupil phase is −kΔz(1 − cos θ) (e^{−iωt}; Δz > 0 = wafer below focus)', () => {
  const lambda = 266, L = 5000, N = 128, NA = 0.9, dz = 150, k = (2 * Math.PI) / lambda;
  const pu = pupil(lambda, L, N, NA, dz);
  let checked = 0;
  for (let i = 0; i < pu.idx.length; i++) {
    const c = pu.co[i], ph = -k * dz * (1 - c);
    assert.ok(Math.abs(pu.phr[i] - Math.cos(ph)) < 1e-12 && Math.abs(pu.phi[i] - Math.sin(ph)) < 1e-12);
    checked++;
  }
  // an off-axis point with a small phase must have a negative imaginary part for Δz > 0
  const j = pu.co.findIndex((c) => { const ph = k * dz * (1 - c); return ph > 0.05 && ph < 1; });
  assert.ok(j >= 0 && pu.phi[j] < 0, 'sign flipped');
  assert.ok(checked > 100);
});

// ------------------------------------------------------------------ E9 Rayleigh → Mie crossover per material
test('E9: Rayleigh vs Mie for m = 1.5 (−1.0 % at x = 0.5, +7.2 % at x = 1.0) and per-material crossover at 266 nm', (t) => {
  const rel = (m, x) => P.rayleighQsca(x, Math.PI, m) / mie(m, x).qsca - 1; // d = x, λ = π ⇒ πd/λ = x
  assert.ok(Math.abs(rel(1.5, 0.5) - -0.0102) < 0.002, `x 0.5: ${rel(1.5, 0.5)}`);
  assert.ok(Math.abs(rel(1.5, 1.0) - 0.072) < 0.003, `x 1.0: ${rel(1.5, 1.0)}`);
  const rows = [];
  for (const mat of ['SiO2', 'Si', 'Cu', 'W']) {
    const n = index(mat, 266), m = { re: n.re, im: n.im }, mabs = Math.hypot(n.re, n.im);
    let xc = null;
    for (let x = 0.01; x <= 2.0; x += 0.005) if (Math.abs(rel(m, x)) > 0.1) { xc = x; break; }
    // inside the Rayleigh regime (|m|x ≤ 0.1) the error is small for every material
    const x0 = 0.1 / mabs;
    assert.ok(Math.abs(rel(m, x0)) < 0.03, `${mat} at |m|x = 0.1: ${rel(m, x0)}`);
    rows.push(`${mat} (|m| ${mabs.toFixed(2)}): 10 % crossover at x ≈ ${xc?.toFixed(3)}, d ≈ ${xc ? ((xc * 266) / Math.PI).toFixed(0) : '–'} nm`);
    assert.ok(xc != null);
  }
  t.diagnostic(rows.join('; '));
  // the low-index dielectric stays Rayleigh-like longest
  const xcOf = (mat) => { const n = index(mat, 266), m = { re: n.re, im: n.im }; for (let x = 0.01; x <= 2; x += 0.005) if (Math.abs(rel(m, x)) > 0.1) return x; return 2; };
  assert.ok(xcOf('SiO2') > xcOf('Si') && xcOf('SiO2') > xcOf('Cu'));
});

// ------------------------------------------------------------------ §5.3 substrate correction vs the image-dipole result
test('§5.3 substrate correction: small particle at normal incidence follows (1 + r e^{2ika})² relative to free space', () => {
  const lambda = 266, d = 4, a = d / 2, k = (2 * Math.PI) / lambda;
  const tab = mieTable({ re: 1.5, im: 0 }, (Math.PI * d) / lambda);
  const mk = (r) => ({ tab, fr: { s: () => [r, 0], p: () => [r, 0] }, a, k, lambda, xp: 0, yp: 0 });
  const out = new Float64Array(8);
  const amp = (r) => { particleAmplitude(mk(r), 0, 0, 0, 0, out); return [out[0], out[1]]; }; // x ← x
  const [fr0, fi0] = amp(0);
  for (const r of [-1, 1, 0.5]) {
    const [re, im] = amp(r);
    // expected ratio (1 + r e^{2ika})²
    const zr = 1 + r * Math.cos(2 * k * a), zi = r * Math.sin(2 * k * a);
    const er = zr * zr - zi * zi, ei = 2 * zr * zi;
    const gr = (re * fr0 + im * fi0) / (fr0 * fr0 + fi0 * fi0), gi = (im * fr0 - re * fi0) / (fr0 * fr0 + fi0 * fi0);
    assert.ok(Math.hypot(gr - er, gi - ei) < 0.02 * Math.max(1, Math.hypot(er, ei)), `r ${r}: got ${gr},${gi} expected ${er},${ei}`);
  }
});

// ------------------------------------------------------------------ §5.8 normalisation and capture mask
test('§5.8 gain/offset normalisation removes an affine die-to-die change exactly, per care area', () => {
  const n = 400, R = new Float64Array(n), T = new Float64Array(n), areas = new Uint8Array(n);
  for (let q = 0; q < n; q++) { R[q] = 100 + 50 * Math.sin(q * 0.37) + (q % 7); areas[q] = q < n / 2 ? 0 : 1; T[q] = areas[q] ? 0.9 * R[q] - 4 : 1.1 * R[q] + 7; }
  const out = normalise(T, R, areas);
  for (let q = 0; q < n; q++) assert.ok(Math.abs(out[q] - T[q]) < 1e-9);
  const g = normalise(T, R, null); // a single global map cannot fit two different areas exactly
  let maxd = 0; for (let q = 0; q < n; q++) maxd = Math.max(maxd, Math.abs(g[q] - T[q]));
  assert.ok(maxd > 1);
});
test('§5.8 capture mask keeps footprint pixels where the defect signal is at least half its peak', () => {
  const n = 9, footprint = new Uint8Array([0, 1, 1, 1, 1, 1, 0, 0, 0]);
  const clean = new Float64Array(n).fill(100);
  const test = Float64Array.from([100, 103, 140, 200, 149, 151, 300, 100, 100]); // peak |Δ| 100 at q = 3
  const m = captureMask([null, test], { footprint, clean, defDie: 1 });
  assert.deepEqual(Array.from(m), [0, 0, 0, 1, 0, 1, 0, 0, 0]);
  assert.equal(captureMask([null, test], { footprint: null }), null);
  assert.equal(captureMask([null, test], { footprint, clean: null }), footprint);
});

// ------------------------------------------------------------------ §5.2 detector pixel transfer
test('§5.2 pixel box transfer: a sinusoid of frequency f is attenuated by sinc(π f p)', () => {
  const N = 128, delta = 10, L = N * delta, g = { N, L, delta }, f = 16 / L, p = 3 * delta;
  const I = new Float64Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) I[j * N + i] = 1 + Math.cos(2 * Math.PI * f * (i + 0.5) * delta);
  const { img, W, x0 } = toPixels(I, g, p);
  const u = Math.PI * f * p, s = Math.sin(u) / u;
  for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) * p, expect = 1 + s * Math.cos(2 * Math.PI * f * x);
    assert.ok(Math.abs(img[i] - expect) < 1e-9, `pixel ${i}: ${img[i]} vs ${expect}`);
  }
  assert.ok(Math.abs(s - 0.7843) < 1e-3); // sinc(0.375π)
});

// ------------------------------------------------------------------ E2 Wien
test('E2 Wien constant from hc/(k_B x), x = 4.965114 root of x = 5(1 − e^{−x}); peak at 5778 K ≈ 501.5 nm', () => {
  let x = 5; for (let i = 0; i < 50; i++) x = 5 * (1 - Math.exp(-x));
  const h = 6.62607015e-34, c = 299792458, kB = 1.380649e-23;
  assert.ok(Math.abs(x - 4.965114) < 1e-6);
  assert.ok(Math.abs((h * c) / (kB * x) / P.WIEN_B - 1) < 1e-6);
  assert.ok(Math.abs(P.wienPeak(5778) - 501.5) < 0.1);
});

// ------------------------------------------------------------------ D7 band sampling: reachable warning, data-range clamp
test('D7: approximate-band warning is reachable in the sandbox ranges and the band is clamped to 190–700 nm', () => {
  const base = { source: 'broadband', film: 500, filmSigma: 5 };
  const wide = wavelengths({ ...base, lambdaC: 300, dLambda: 200 });
  assert.equal(wide.N, 15);
  assert.equal(wide.approximate, true, `cycles/node ${wide.N}`);
  const narrow = wavelengths({ ...base, lambdaC: 400, dLambda: 40 });
  assert.equal(narrow.approximate, false);
  const low = wavelengths({ ...base, lambdaC: 200, dLambda: 200 });
  assert.equal(low.clamped, true);
  assert.ok(low.lo >= 190 && Math.min(...low.lambdas) >= 190);
  const high = wavelengths({ ...base, lambdaC: 600, dLambda: 200 });
  assert.ok(high.hi <= 700 && Math.max(...high.lambdas) <= 700);
  assert.equal(wavelengths({ ...base, lambdaC: 400, dLambda: 100 }).clamped, false);
});
