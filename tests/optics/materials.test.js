// Tests for src/optics/materials.js (spec §5.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRID_NM, MATERIAL_DATA, MATERIALS, index, info } from '../../src/optics/materials.js';

test('Grid: 190–700 nm in 5 nm steps, strictly increasing', () => {
  assert.equal(GRID_NM[0], 190); assert.equal(GRID_NM.at(-1), 700); assert.equal(GRID_NM.length, 103);
  for (let i = 1; i < GRID_NM.length; i++) assert.equal(GRID_NM[i] - GRID_NM[i - 1], 5);
});

test('All five materials present; values finite, n > 0, κ ≥ 0', () => {
  assert.deepEqual(MATERIALS.sort(), ['Cu', 'PMMA', 'Si', 'SiO2', 'W']);
  for (const m of MATERIALS) {
    const d = MATERIAL_DATA[m];
    assert.equal(d.n.length, GRID_NM.length); assert.equal(d.k.length, GRID_NM.length);
    d.n.forEach((v) => assert.ok(Number.isFinite(v) && v > 0, `${m} n`));
    d.k.forEach((v) => assert.ok(Number.isFinite(v) && v >= 0, `${m} k`));
    assert.ok(info(m).source.length > 20);
  }
});

test('Interpolation reproduces grid nodes exactly and is linear between them', () => {
  // PMMA nodes below 400 nm are refused (D13), so only its measured nodes are checked.
  for (const m of MATERIALS) GRID_NM.forEach((w, i) => {
    if (m === 'PMMA' && w < 400) return;
    const v = index(m, w);
    assert.equal(v.re, MATERIAL_DATA[m].n[i]); assert.equal(v.im, MATERIAL_DATA[m].k[i]);
  });
  const a = index('Si', 400), b = index('Si', 405), c = index('Si', 402.5);
  assert.ok(Math.abs(c.re - (a.re + b.re) / 2) < 1e-12 && Math.abs(c.im - (a.im + b.im) / 2) < 1e-12);
});

test('Flags: extrapolated or secondary-source regions are marked dubious', () => {
  assert.equal(index('Si', 195).dubious, true); assert.equal(index('Si', 300).dubious, false);
  assert.equal(index('SiO2', 200).dubious, true); assert.equal(index('SiO2', 266).dubious, false);
  assert.equal(index('PMMA', 500).dubious, false);
  assert.equal(index('Cu', 193).dubious, false); assert.equal(index('W', 193).dubious, false);
  assert.equal(index('Si', 150).dubious, true); // outside the grid
});

test('Spot values against well-known constants', () => {
  // fused silica at 193 nm ≈ 1.560 (Sellmeier extrapolation of Malitson)
  assert.ok(Math.abs(index('SiO2', 193).re - 1.560) < 0.003);
  // fused silica at 532 nm ≈ 1.4607
  assert.ok(Math.abs(index('SiO2', 532).re - 1.4607) < 0.001);
  // crystalline Si at 633 nm ≈ 3.88 + 0.02i
  const si = index('Si', 633);
  assert.ok(Math.abs(si.re - 3.88) < 0.01 && Math.abs(si.im - 0.019) < 0.003);
});

test('PMMA is refused below its measured floor of 400 nm (D13); never extrapolated', async () => {
  const { index: idx, availability, MEASURED_FLOOR } = await import('../../src/optics/materials.js');
  assert.equal(MEASURED_FLOOR.PMMA, 400);
  assert.throws(() => idx('PMMA', 399), /no measured optical constants below 400 nm/);
  assert.throws(() => idx('PMMA', 266), /PMMA/);
  assert.doesNotThrow(() => idx('PMMA', 400));
  assert.equal(availability('PMMA', [380, 420, 460]).ok, false);
  assert.equal(availability('PMMA', [400, 500]).ok, true);
  assert.equal(availability('SiO2', [193]).ok, true);
});
