// Tests for src/optics/tmm.js (spec §5.5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reflect, bareR } from '../../src/optics/tmm.js';
import { index } from '../../src/optics/materials.js';
import { rng } from '../../src/optics/noise.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b} ± ${tol}, got ${a}`);

test('R + T = 1 for random lossless stacks, s and p, 0–80°', () => {
  const rand = rng(42);
  for (let trial = 0; trial < 300; trial++) {
    const layers = Array.from({ length: 1 + Math.floor(rand() * 6) }, () => ({ n: 1.3 + rand() * 1.2, d: rand() * 400 }));
    const stack = { incident: 1, layers, substrate: 1.4 + rand() * 1.0 };
    const th = (rand() * 80 * Math.PI) / 180, lambda = 200 + rand() * 500;
    for (const pol of ['s', 'p']) {
      const { R, T } = reflect(stack, lambda, th, pol);
      near(R + T, 1, 1e-12, `trial ${trial} ${pol}`);
    }
  }
});

test('Quarter-wave single layer: R = [(n0 ns − n1²)/(n0 ns + n1²)]²; MgF₂ on glass → 1.26 %', () => {
  const lambda = 550, n1 = 1.38, ns = 1.52;
  const { R } = reflect({ layers: [{ n: n1, d: lambda / (4 * n1) }], substrate: ns }, lambda);
  const formula = ((ns - n1 * n1) / (ns + n1 * n1)) ** 2;
  near(R, formula, 1e-12, 'formula');
  near(R * 100, 1.26, 0.005, 'percent');
});

test('Half-wave layer is an absentee: R equals the bare substrate', () => {
  const lambda = 400, n1 = 2.1, ns = { re: 4.2, im: 0.3 };
  const { R } = reflect({ layers: [{ n: n1, d: lambda / (2 * n1) }], substrate: ns }, lambda);
  near(R, bareR(ns), 1e-12);
});

test('Bare Si at 633 nm: formula with ñ = 3.882 + 0.019i gives 0.3485; table value agrees', () => {
  near(bareR({ re: 3.882, im: 0.019 }), 0.3485, 5e-5, 'formula');
  const nSi = index('Si', 633);
  const Rtab = reflect({ layers: [], substrate: nSi }, 633).R;
  near(Rtab, bareR(nSi), 1e-14, 'TMM with no layers = bare interface');
  near(Rtab, 0.3485, 2e-3, 'table value');
});

test('Brewster angle on glass: R_p = 0', () => {
  const th = Math.atan(1.52);
  assert.ok(reflect({ layers: [], substrate: 1.52 }, 500, th, 'p').R < 1e-20);
});

test('s and p coincide at normal incidence', () => {
  const st = { layers: [{ n: 1.46, d: 120 }, { n: { re: 1.8, im: 4.4 }, d: 3 }], substrate: { re: 1.8, im: 4.4 } };
  near(reflect(st, 266, 0, 's').R, reflect(st, 266, 0, 'p').R, 1e-14);
});

test('Thick absorbing layer: R tends to the bare-material value (checks Snell branch and sign)', () => {
  const nSi = index('Si', 300);
  const { R } = reflect({ layers: [{ n: nSi, d: 2000 }], substrate: 1.46 }, 300, 0.4, 's');
  const Rbare = reflect({ layers: [], substrate: nSi }, 300, 0.4, 's').R;
  near(R, Rbare, 1e-9);
});

test('Total internal reflection: glass → air at 60° gives R = 1 (s and p)', () => {
  for (const pol of ['s', 'p']) near(reflect({ incident: 1.52, layers: [], substrate: 1 }, 500, Math.PI / 3, pol).R, 1, 1e-12, pol);
});
