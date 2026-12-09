// Tests for src/optics/mie.js (spec §5.3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mie } from '../../src/optics/mie.js';
import { rayleighQsca, lorentzFactor } from '../../src/optics/physics.js';

const FIX = JSON.parse(readFileSync(new URL('./fixtures/mie-miepython.json', import.meta.url)));
const rad = (d) => (d * Math.PI) / 180;

test('Mie → Rayleigh limit: Q_sca within 1e-3 where x ≤ 0.05 and |m|x ≤ 0.1; error falls as x²', () => {
  // Rayleigh requires both x ≪ 1 and |m|x ≪ 1 (spec E9). The high-index case at x = 0.05 has
  // |m|x = 0.195 and is outside that regime, so only the x² convergence is asserted for it.
  for (const m of [1.5, { re: 1.5, im: 0.1 }, { re: 3.9, im: 0.02 }]) {
    const mabs = typeof m === 'number' ? m : Math.hypot(m.re, m.im);
    const err = (x) => { const qr = rayleighQsca(x / Math.PI, 1, m); return Math.abs(mie(m, x).qsca - qr) / qr; };
    for (const x of [0.01, 0.05]) if (mabs * x <= 0.1) assert.ok(err(x) < 1e-3, `Qsca m=${JSON.stringify(m)} x=${x}: ${err(x)}`);
    const ratio = err(0.05) / err(0.01);
    assert.ok(ratio > 20 && ratio < 30, `error ∝ x²: ratio ${ratio} (expected ≈ 25)`);
    const L = lorentzFactor(m);
    if (L.im > 0) for (const x of [0.01, 0.05]) {
      const r = mie(m, x);
      assert.ok(Math.abs(r.qabs - 4 * x * L.im) / (4 * x * L.im) < 2e-2, `Qabs ≈ 4x Im L, x=${x}`);
    }
  }
});

test('Bohren & Huffman example: m 1.55, x 5.213 → Q_sca 3.105 (4 s.f.)', () => {
  const r = mie(1.55, 5.213);
  assert.equal(r.qsca.toPrecision(4), '3.105');
  assert.ok(Math.abs(r.qext - r.qsca) < 1e-12, 'non-absorbing: Qext = Qsca');
});

test('Bohren & Huffman Appendix A sample: radius 0.525 µm, λ 0.6328 µm (x = 5.21282) → Q_sca 3.10543, Q_back 2.92534', () => {
  const x = (2 * Math.PI * 0.525) / 0.6328, r = mie(1.55, x);
  assert.equal(r.qsca.toFixed(5), '3.10543');
  assert.equal(r.qback.toFixed(5), '2.92534');
});

test(`miepython fixtures (${FIX.cases.length} cases): Q_ext, Q_sca, Q_back, g, S1, S2 within 1e-8`, () => {
  for (const c of FIX.cases) {
    const r = mie({ re: c.m[0], im: c.m[1] }, c.x, c.angles_deg.map(rad));
    for (const k of ['qext', 'qsca', 'qback', 'g']) {
      const e = Math.abs(r[k] - c[k]) / Math.max(Math.abs(c[k]), 1e-12);
      assert.ok(e < 1e-8, `${k} m=${c.m} x=${c.x}: ${r[k]} vs ${c[k]}`);
    }
    for (const [name, S, R] of [['S1', c.S1, r.S1], ['S2', c.S2, r.S2]]) S.forEach((s, j) => {
      const e = Math.hypot(R[j].re - s[0], R[j].im - s[1]) / Math.max(Math.hypot(s[0], s[1]), 1e-12);
      assert.ok(e < 1e-8, `${name}(${c.angles_deg[j]}°) m=${c.m} x=${c.x}`);
    });
  }
});

test('Optical theorem Q_ext = (4/x²) Re S(0); S1(0) = S2(0); S1(π) = −S2(π)', () => {
  for (const c of FIX.cases) {
    const r = mie({ re: c.m[0], im: c.m[1] }, c.x, [0, Math.PI]);
    assert.ok(Math.abs((4 / c.x ** 2) * r.S1[0].re - r.qext) <= 1e-10 * Math.max(1, r.qext), `m=${c.m} x=${c.x}`);
    assert.ok(Math.hypot(r.S1[0].re - r.S2[0].re, r.S1[0].im - r.S2[0].im) <= 1e-10 * Math.hypot(r.S1[0].re, r.S1[0].im));
    assert.ok(Math.hypot(r.S1[1].re + r.S2[1].re, r.S1[1].im + r.S2[1].im) <= 1e-9 * Math.max(1e-12, Math.hypot(r.S1[1].re, r.S1[1].im)));
    assert.ok(r.qsca <= r.qext + 1e-12 && r.qabs >= -1e-12, 'Qsca ≤ Qext');
  }
});

test('Large size parameter (x = 100) stays finite and Q_ext → ~2', () => {
  const r = mie({ re: 1.5, im: 0.01 }, 100);
  assert.ok(Number.isFinite(r.qext) && r.qext > 1.9 && r.qext < 2.3);
});
