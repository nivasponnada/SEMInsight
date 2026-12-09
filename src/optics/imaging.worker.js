// Web Worker wrapper for the imaging model (spec §5.11). Receives { id, params, full, plots } and
// returns the noiseless die images on the simulation grid; full requests also return the data for
// plots P1 (signal vs particle size, BF and DF) and P2 (signal vs NA and vs wavelength).
// Noise, thresholds, reference strategy and care areas are applied on the main thread, so changing
// them never re-images.
import { simulate, particleSignal } from './imaging.js';
import { availability } from './materials.js';

const SIZES = Array.from({ length: 22 }, (_, i) => 10 * Math.pow(50, i / 21)); // 10 → 500 nm
const NAS = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95];
const LINES = [193, 266, 355, 532];

function plotData(p) {
  const lam = p.source === 'laser' ? p.lambda : p.lambdaC;
  const mat = p.defect && p.defect.type === 'particle' ? p.defect.material : 'SiO2';
  if (!availability(mat, [lam]).ok) return null;
  const q = { ...p, pattern: 'none' }, o = { nr: 14, nphi: 28, material: mat, focus: p.focus || 0 };
  const p1 = { d: SIZES, bf: [], df: [], material: mat, lambda: lam };
  for (const d of SIZES) {
    p1.bf.push(particleSignal(q, { ...o, d, mode: 'BF', lambda: lam }).signal);
    p1.df.push(particleSignal(q, { ...o, d, mode: 'DF', lambda: lam }).signal);
  }
  let p2 = null;
  if (p.defect && p.defect.type === 'particle') {
    const d = p.defect.size, mode = p.mode;
    p2 = { na: NAS, naSig: [], naBg: [], lines: [], lSig: [], lBg: [], mode, lambda: lam };
    for (const NA of NAS) { const s = particleSignal(q, { ...o, d, mode, NA, lambda: lam }); p2.naSig.push(s.signal); p2.naBg.push(s.without); }
    for (const l of LINES) {
      if (!availability(mat, [l]).ok) continue;
      const s = particleSignal(q, { ...o, d, mode, lambda: l });
      p2.lines.push(l); p2.lSig.push(s.signal); p2.lBg.push(s.without);
    }
  }
  return { p1, p2 };
}

self.onmessage = (e) => {
  const { id, params, full, plots } = e.data;
  try {
    const t0 = performance.now();
    const r = simulate(params, { full });
    const t1 = performance.now();
    const pd = plots ? plotData(params) : null;
    const t2 = performance.now();
    const res = { g: r.g, ill: r.ill, band: r.band, nSrc: r.nSrc, site: r.site, filmT: r.filmT, subLambda: r.subLambda, defDie: r.defDie, nDies: r.nDies, dies: r.dies, clean: r.clean };
    const bufs = r.dies.map((d) => d.buffer); if (r.clean) bufs.push(r.clean.buffer);
    self.postMessage({ id, ok: true, full, res, plots: pd, msImage: t1 - t0, msPlots: t2 - t1 }, bufs);
  } catch (err) {
    self.postMessage({ id, ok: false, full, error: String((err && err.message) || err) });
  }
};
