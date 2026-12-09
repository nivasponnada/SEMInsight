// Tests for the imaging model (spec §5.2, §5.3, §5.6) and the detection pipeline on rendered images.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fft2 } from '../../src/core/fft.js';
import { mie } from '../../src/optics/mie.js';
import { pupil, simulate, particleSignal, particleAmplitude, mieTable, toPixels, pixelMasks } from '../../src/optics/imaging.js';
import { analyse, detectOnce } from '../../src/optics/inspect.js';
import { rng } from '../../src/optics/noise.js';

const BASE = {
  source: 'laser', lambda: 266, lambdaC: 300, dLambda: 100, NA: 0.9, mode: 'BF', polariser: null,
  waveplate: { type: 'none', angle: 0 }, analyser: null, focus: 0, pattern: 'lines', pitch: 160,
  film: 100, filmSigma: 0, ler: 0, reference: 'single', nRef: 3,
  defect: { type: 'none', size: 40, material: 'SiO2', area: 'array', die: 'test' }, seed: 1,
};

/** Coherent image of object o (re, im arrays) under on-axis illumination with pupil `pup`. */
function coherentImage(ore, oim, N, pup) {
  const Or = Float64Array.from(ore), Oi = Float64Array.from(oim);
  fft2(Or, Oi, N);
  const Gr = new Float64Array(N * N), Gi = new Float64Array(N * N);
  for (let t = 0; t < pup.idx.length; t++) {
    const q = pup.idx[t], pr = pup.phr[t], pi = pup.phi[t];
    Gr[q] = Or[q] * pr - Oi[q] * pi; Gi[q] = Or[q] * pi + Oi[q] * pr;
  }
  const Gr0 = Float64Array.from(Gr), Gi0 = Float64Array.from(Gi);
  fft2(Gr, Gi, N, true);
  return { re: Gr, im: Gi, specRe: Gr0, specIm: Gi0 };
}

test('E4 via the imaging pupil: PSF first zero at 0.61 λ/NA within one sample (λ 266 nm, NA 0.9)', (t) => {
  const N = 512, d = 10, L = N * d, lambda = 266, NA = 0.9;
  const ore = new Float64Array(N * N), oim = new Float64Array(N * N);
  ore[(N / 2) * N + N / 2] = 1; // point object at the window centre
  const img = coherentImage(ore, oim, N, pupil(lambda, L, N, NA, 0));
  const I = (i) => img.re[(N / 2) * N + i] ** 2 + img.im[(N / 2) * N + i] ** 2;
  let i = N / 2 + 1; while (I(i + 1) < I(i)) i++;
  const r = (i - N / 2) * d, expected = (0.61 * lambda) / NA;
  t.diagnostic(`first minimum at ${r} nm, expected ${expected.toFixed(1)} nm, sample ${d} nm`);
  assert.ok(Math.abs(r - expected) <= d, `${r} vs ${expected}`);
});

test('Parseval: object energy and pupil-filtered image energy match their spectra', () => {
  const N = 64, rand = rng(5), ore = new Float64Array(N * N), oim = new Float64Array(N * N);
  for (let q = 0; q < N * N; q++) { ore[q] = rand() - 0.5; oim[q] = rand() - 0.5; }
  const Or = Float64Array.from(ore), Oi = Float64Array.from(oim); fft2(Or, Oi, N);
  let e1 = 0, e2 = 0; for (let q = 0; q < N * N; q++) { e1 += ore[q] ** 2 + oim[q] ** 2; e2 += Or[q] ** 2 + Oi[q] ** 2; }
  assert.ok(Math.abs(e1 - e2 / (N * N)) / e1 < 1e-12);
  const img = coherentImage(ore, oim, N, pupil(266, N * 40, N, 0.9, 150));
  let e3 = 0, e4 = 0; for (let q = 0; q < N * N; q++) { e3 += img.re[q] ** 2 + img.im[q] ** 2; e4 += img.specRe[q] ** 2 + img.specIm[q] ** 2; }
  assert.ok(Math.abs(e3 - e4 / (N * N)) / e3 < 1e-12);
});

test('Defocus: ±Δz give identical images for a real object under on-axis coherent illumination', () => {
  const N = 64, rand = rng(9), ore = new Float64Array(N * N), oim = new Float64Array(N * N);
  for (let q = 0; q < N * N; q++) ore[q] = rand();
  const a = coherentImage(ore, oim, N, pupil(266, N * 40, N, 0.9, 300));
  const b = coherentImage(ore, oim, N, pupil(266, N * 40, N, 0.9, -300));
  let mx = 0; for (let q = 0; q < N * N; q++) mx = Math.max(mx, Math.abs((a.re[q] ** 2 + a.im[q] ** 2) - (b.re[q] ** 2 + b.im[q] ** 2)));
  assert.ok(mx < 1e-12, `max difference ${mx}`);
});

test('Darkfield of a uniform film (perfectly flat, no pattern) is exactly zero', () => {
  const r = simulate({ ...BASE, pattern: 'none', mode: 'DF' });
  assert.equal(Math.max(...r.dies[1]), 0);
  const bf = simulate({ ...BASE, pattern: 'none', mode: 'BF' });
  const v = bf.dies[1], mx = Math.max(...v), mn = Math.min(...v);
  assert.ok(mx - mn < 1e-12 && mx > 0.1 && mx < 1, `uniform BF ${mn}–${mx}`);
});

test('Particle amplitude normalisation: collected power equals ∫|S|²/k² dΩ over the pupil cone (no substrate)', (t) => {
  // particle in free space (substrate reflectance 0), normal x-polarised illumination, NA 0.9
  const lambda = 266, d = 80, m = { re: 1.5, im: 0 }, NA = 0.9, k = (2 * Math.PI) / lambda;
  const pp = { tab: mieTable(m, (Math.PI * d) / lambda), fr: { s: () => [0, 0], p: () => [0, 0] }, a: d / 2, k, xp: 0, yp: 0 };
  const amp = new Float64Array(8), nr = 200, nphi = 180;
  let Pt = 0, Pz = 0, ref = 0;
  for (let a = 0; a < nr; a++) {
    const rho = ((a + 0.5) / nr) * NA, drho = NA / nr, co = Math.sqrt(1 - rho * rho);
    const s = mie(m, (Math.PI * d) / lambda, [Math.PI - Math.asin(rho)]); // back-scatter angle into the pupil
    for (let b = 0; b < nphi; b++) {
      const phi = ((b + 0.5) / nphi) * 2 * Math.PI, dphi = (2 * Math.PI) / nphi, qx = rho * Math.cos(phi), qy = rho * Math.sin(phi);
      particleAmplitude(pp, 0, 0, qx, qy, amp);
      const A2 = (lambda ** 2 / (2 * Math.PI * co)) ** 2, w = (co * rho * drho * dphi) / (lambda * lambda); // |A|² cos θ d²f
      const ezr = -(qx * amp[0] + qy * amp[2]) / co, ezi = -(qx * amp[1] + qy * amp[3]) / co; // E·k = 0
      Pt += A2 * (amp[0] ** 2 + amp[1] ** 2 + amp[2] ** 2 + amp[3] ** 2) * w;
      Pz += A2 * (ezr ** 2 + ezi ** 2) * w;
      const s1 = s.S1[0].re ** 2 + s.S1[0].im ** 2, s2 = s.S2[0].re ** 2 + s.S2[0].im ** 2;
      ref += ((s2 * Math.cos(phi) ** 2 + s1 * Math.sin(phi) ** 2) / (k * k)) * ((rho * drho * dphi) / co); // dσ/dΩ dΩ
    }
  }
  t.diagnostic(`collected power: transverse ${Pt.toFixed(3)} nm² + longitudinal ${Pz.toFixed(3)} nm² = ${(Pt + Pz).toFixed(3)} nm²; Mie ${ref.toFixed(3)} nm²; scalar imaging keeps ${((100 * Pt) / ref).toFixed(1)} %`);
  assert.ok(Math.abs(Pt + Pz - ref) / ref < 1e-4, `${Pt + Pz} vs ${ref}`);
});

test('D2: small-particle signal scales as d³ in brightfield and d⁶ in darkfield (log–log slopes, 2 → 4 nm)', (t) => {
  const p = { ...BASE, pattern: 'none', defect: { ...BASE.defect, type: 'particle', material: 'SiO2' } };
  const slope = (mode, d1, d2) => Math.log(Math.abs(particleSignal({ ...p, mode }, { d: d2 }).signal) / Math.abs(particleSignal({ ...p, mode }, { d: d1 }).signal)) / Math.log(d2 / d1);
  const bf = slope('BF', 2, 4), df = slope('DF', 2, 4), bf2 = slope('BF', 8, 16), df2 = slope('DF', 8, 16);
  t.diagnostic(`BF slope ${bf.toFixed(3)} (2–4 nm), ${bf2.toFixed(3)} (8–16 nm); DF slope ${df.toFixed(3)} (2–4 nm), ${df2.toFixed(3)} (8–16 nm)`);
  assert.ok(Math.abs(bf - 3) < 0.15, `BF ${bf}`);
  assert.ok(Math.abs(df - 6) < 0.2, `DF ${df}`);
});

test('Full image agrees with the direct particle-signal integral at the particle centre (bare film, BF and DF)', (t) => {
  for (const [mode, d, tol] of [['BF', 20, 0.05], ['BF', 60, 0.12], ['DF', 20, 0.1], ['DF', 60, 0.15]]) {
    const p = { ...BASE, mode, pattern: 'none', defect: { ...BASE.defect, type: 'particle', size: d } };
    const r = simulate(p), { N, delta } = r.g, T = r.dies[1], L = r.dies[0];
    const c = Math.round(r.site.y / delta) * N + Math.round(r.site.x / delta);
    const img = T[c] - L[c], ps = particleSignal(p, { d }).signal;
    t.diagnostic(`${mode} ${d} nm: image ΔI at centre ${img.toExponential(4)}, direct integral ${ps.toExponential(4)} (source points snapped to the grid in the image)`);
    assert.ok(Math.abs(img - ps) / Math.abs(ps) < tol, `${mode} ${d}: ${img} vs ${ps}`);
  }
});

test('Broadband illumination reduces film-thickness die-to-die differences (σ_t 3 nm)', (t) => {
  const p = { ...BASE, pattern: 'lines', film: 100, filmSigma: 3, seed: 4 };
  const rms = (r) => { const a = r.dies[1], b = r.dies[0]; let s = 0; for (let q = 0; q < a.length; q++) s += (a[q] - b[q]) ** 2; return Math.sqrt(s / a.length); };
  const single = rms(simulate({ ...p, source: 'laser', lambda: 300 }));
  const band = rms(simulate({ ...p, source: 'broadband', lambdaC: 300, dLambda: 160 }));
  t.diagnostic(`rms(T − L): single 300 nm ${single.toExponential(3)}, band 300 ± 80 nm ${band.toExponential(3)}`);
  assert.ok(band < single, `${band} vs ${single}`);
});

test('Sub-wavelength lines are form-birefringent: x- and y-polarised images differ; resolved lines do not', () => {
  const sub = { ...BASE, pitch: 100 }, res = { ...BASE, pitch: 320 };
  const img = (p, pol) => simulate({ ...p, polariser: pol, analyser: pol }).dies[1];
  const diff = (a, b) => { let m = 0; for (let q = 0; q < a.length; q++) m = Math.max(m, Math.abs(a[q] - b[q])); return m; };
  assert.ok(diff(img(sub, 0), img(sub, 90)) > 1e-3);
  assert.ok(diff(img(res, 0), img(res, 90)) < 1e-12);
});

function rendered(p) {
  const r = simulate(p), pix = r.dies.map((d) => toPixels(d, r.g, 50, { cx: r.site?.x, cy: r.site?.y }));
  const W = pix[0].W, masks = pixelMasks(pix[0], r.g, r.site, 150, p.pattern);
  return { r, W, means: pix.map((x) => x.img.map((v) => v * 2e4)), ...masks };
}

test('Detection on rendered images: double arbitration rejects a defect in a reference die; median-of-3 recovers the test defect', () => {
  const defect = { type: 'particle', size: 80, material: 'Cu', area: 'array' };
  // defect only in the left reference die: single neighbour flags a ghost, double arbitration does not
  const ref = rendered({ ...BASE, defect: { ...defect, die: 'ref' } });
  const base = { W: ref.W, areas: ref.areas, footprint: ref.footprint, care: true, norm: true, kArray: 6, kLogic: 6, read: 0, frames: 64, seed: 3, defectInRef: true };
  const single = analyse(ref.means, { ...base, refType: 'single' });
  const dbl = analyse(ref.means, { ...base, refType: 'double' });
  assert.equal(single.ghost, true);
  assert.equal(dbl.ghost, false);
  // median of 3 references with the defect in the test die
  const med = rendered({ ...BASE, reference: 'median', nRef: 3, defect: { ...defect, die: 'test' } });
  const m = analyse(med.means, { ...base, W: med.W, areas: med.areas, footprint: med.footprint, defectInRef: false, refType: 'median' });
  assert.equal(m.captured, true);
  assert.ok(m.snr > 6, `SNR ${m.snr}`);
});

test('Detection thresholds use the robust per-area noise estimate', () => {
  const ren = rendered({ ...BASE, pattern: 'lines', ler: 1.5, defect: { type: 'none' } });
  const det = detectOnce(ren.means, { refType: 'single', kArray: 5, kLogic: 8, care: true, areas: ren.areas });
  assert.ok(det.sigma[0] > 0 && det.sigma[1] > 0);
  let guard = 0;
  for (let q = 0; q < det.t.length; q++) {
    if (ren.areas[q] === 2) { guard++; assert.equal(det.flags[q], 0); continue; } // guard band: never flagged
    assert.equal(det.t[q], (ren.areas[q] ? 8 : 5) * det.sigma[ren.areas[q]]);
  }
  assert.ok(guard > 0, 'guard band present at the array/logic boundary and the window seam');
});
