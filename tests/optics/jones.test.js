// Tests for src/optics/jones.js (spec §5.6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as J from '../../src/optics/jones.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b} ± ${tol}, got ${a}`);
const deg = (d) => (d * Math.PI) / 180;

test("Malus's law: I = cos²θ through polariser + analyser", () => {
  for (const d of [0, 15, 30, 45, 60, 75, 90]) {
    const v = J.apply(J.polariser(deg(d)), J.linear(0));
    near(J.intensity(v), Math.cos(deg(d)) ** 2, 1e-14, `${d}°`);
  }
});

test('Crossed polarisers transmit nothing', () => {
  const v = J.apply(J.polariser(deg(90)), J.apply(J.polariser(0), J.vec(1, 0.3)));
  near(J.intensity(v), 0, 1e-30);
});

test('Half-wave plate at θ rotates linear polarisation by 2θ (22.5° → 45°)', () => {
  for (const d of [10, 22.5, 30]) {
    const v = J.apply(J.halfWave(deg(d)), J.linear(0));
    // a HWP returns a linear state up to a global phase; remove it before reading the azimuth
    const ph = Math.atan2(v[0].im, v[0].re), c = Math.cos(-ph), s = Math.sin(-ph);
    const r = v.map((z) => ({ re: z.re * c - z.im * s, im: z.re * s + z.im * c }));
    near((J.azimuth(r) * 180) / Math.PI, 2 * d, 1e-9, `${d}°`);
    near(J.intensity(v), 1, 1e-14);
  }
});

test('Quarter-wave plate at 45° turns x-polarised light circular', () => {
  const v = J.apply(J.quarterWave(deg(45)), J.linear(0));
  const a = Math.hypot(v[0].re, v[0].im), b = Math.hypot(v[1].re, v[1].im);
  near(a, b, 1e-14, 'equal amplitudes');
  const dphi = Math.atan2(v[1].im, v[1].re) - Math.atan2(v[0].im, v[0].re);
  near(Math.abs(Math.cos(dphi)), 0, 1e-14, '90° phase');
});

test('Retarders and rotations are unitary', () => {
  for (const M of [J.halfWave(0.3), J.quarterWave(1.1), J.retarder(0.7, -0.4), J.rotation(0.9)]) {
    const G = J.gram(M);
    near(G[0][0].re, 1, 1e-14); near(G[1][1].re, 1, 1e-14);
    near(Math.hypot(G[0][1].re, G[0][1].im), 0, 1e-14); near(Math.hypot(G[0][0].im), 0, 1e-14);
  }
});

test('Effective medium: limits f → 1 and f → 0, and positive form birefringence', () => {
  const e1 = J.epsFromN({ re: 1.46, im: 0 }), e2 = J.epsFromN({ re: 1.0, im: 0 });
  const one = J.effectiveMedium(e1, e2, 1), zero = J.effectiveMedium(e1, e2, 0);
  near(one.te.re, e1.re, 1e-14); near(one.tm.re, e1.re, 1e-14);
  near(zero.te.re, e2.re, 1e-14); near(zero.tm.re, e2.re, 1e-14);
  const half = J.effectiveMedium(e1, e2, 0.5);
  assert.ok(half.nTE.re > half.nTM.re, 'n_TE > n_TM for a dielectric grating');
  // metal lines (Cu at 532 nm, ε with large negative real part) in SiO₂
  const cu = J.epsFromN({ re: 1.12, im: 2.6 }), m = J.effectiveMedium(cu, J.epsFromN(1.46), 0.5);
  assert.ok(Number.isFinite(m.nTE.re) && Number.isFinite(m.nTM.re) && m.nTE.im >= 0 && m.nTM.im >= 0);
});
