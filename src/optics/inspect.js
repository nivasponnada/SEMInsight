// Noise, die-to-die detection, SNR and capture/nuisance statistics on pixel images (spec §5.7, §5.8).
// Pure functions; images are Float64Array W×W in units of relative reflectance (mirror = 1) until
// converted to electrons here.
import { rng, averageFrames } from './noise.js';
import { diffSingle, diffMedian, arbitrate, madSigma, adaptiveThreshold, threshold, classify } from './detect.js';

/** Expected electrons per pixel: relative intensity × electrons at unit reflectance (light level). */
export const toElectrons = (img, Nfull) => img.map((v) => v * Nfull);

/** Noisy copies of the dies: Poisson + read noise, F frames averaged (independent draws). */
export function noisyDies(means, { read, frames, seed }) {
  const rand = rng(seed);
  return means.map((m) => averageFrames(m, read, frames, rand));
}

/**
 * Die-to-die intensity normalisation (addition to spec §5.8, standard practice before
 * subtraction): per care area, the reference is mapped to the test die by the least-squares gain
 * and offset, R' = a·R + b minimising Σ (T − a R − b)². A global film-thickness change shifts the
 * reflectance of each material by a different amount; for a two-material area an affine map
 * removes it exactly, leaving local differences (defects, roughness, mixed pixels).
 */
export function normalise(T, R, areas) {
  const out = new Float64Array(R.length), ids = areas ? [...new Set(areas)] : [0];
  for (const id of ids) {
    let n = 0, sr = 0, st = 0, srr = 0, srt = 0;
    for (let q = 0; q < R.length; q++) if (!areas || areas[q] === id) { n++; sr += R[q]; st += T[q]; srr += R[q] * R[q]; srt += R[q] * T[q]; }
    const den = n * srr - sr * sr, a = den > 1e-12 * n * n ? (n * srt - sr * st) / den : 1, b = (st - a * sr) / n;
    for (let q = 0; q < R.length; q++) if (!areas || areas[q] === id) out[q] = a * R[q] + b;
  }
  return out;
}
/** References normalised to the test die (when enabled). dies = [L, T, R, extra refs …]. */
export function references(dies, norm, areas) {
  const T = dies[1], refs = [dies[0], ...dies.slice(2)];
  return norm ? refs.map((R) => normalise(T, R, areas)) : refs;
}
/** Difference image for a reference strategy. dies = [L, T, R, extra refs …]. */
export function difference(dies, refType, norm = false, areas = null) {
  const T = dies[1], refs = references(dies, norm, areas);
  if (refType === 'median') return diffMedian(T, refs);
  return diffSingle(T, refs[0]); // single neighbour; double arbitration also starts from T − L
}

/** Threshold regions: care areas as given, or one global region (guard band kept) when care areas are off. */
const careAreas = (opts) => (opts.care ? opts.areas : opts.areas.map((a) => (a === 2 ? 2 : 0)));

/**
 * Detection on one set of (noisy) dies.
 * opts: { refType, kArray, kLogic, care, areas (Uint8Array 0/1), W }
 * Thresholds: t = k σ̂ per care area with σ̂ the MAD estimate on T − L (single, double) or
 * T − median (median). Double arbitration flags pixels where |T − L| and |T − R| both exceed t
 * with the same sign.
 */
export function detectOnce(dies, opts) {
  const areas = careAreas(opts);
  const normAreas = opts.areas; // normalise per physical region even when one threshold is used
  const D = difference(dies, opts.refType, opts.norm, normAreas);
  // the guard band (id 2) gets an infinite threshold: excluded from detection
  const { t, sigma } = adaptiveThreshold(D, areas, { 0: opts.kArray, 1: opts.care ? opts.kLogic : opts.kArray, 2: Infinity });
  if (opts.refType === 'double') {
    const [L, R] = references(dies, opts.norm, normAreas);
    const a = arbitrate(dies[1], L, R, t);
    return { D: a.D, Dt: D, flags: a.flags, t, sigma };
  }
  return { D, Dt: D, flags: threshold(D, t), t, sigma };
}

/** Noiseless difference image (wafer noise only) for the current strategy. */
export function noiselessDifference(means, opts) {
  if (opts.refType === 'double') { const [L, R] = references(means, opts.norm, opts.areas); return arbitrate(means[1], L, R, 0).D; }
  return difference(means, opts.refType, opts.norm, opts.areas);
}
/**
 * Pixels that count as "the defect" for capture: inside the dilated geometric footprint and where
 * the defect's own noiseless contribution (die with defect − same die without it) is at least half
 * its peak. A detection elsewhere in the footprint is noise, not a capture.
 */
export function captureMask(means, opts) {
  const { footprint, clean, defDie = 1 } = opts;
  if (!footprint) return null;
  if (!clean) return footprint;
  const n = footprint.length, c = new Float64Array(n);
  let pk = 0;
  for (let q = 0; q < n; q++) if (footprint[q]) { c[q] = Math.abs(means[defDie][q] - clean[q]); pk = Math.max(pk, c[q]); }
  const m = new Uint8Array(n);
  for (let q = 0; q < n; q++) m[q] = footprint[q] && pk > 0 && c[q] >= 0.5 * pk ? 1 : 0;
  return m;
}

/**
 * Full analysis for the sandbox: noise, detection, capture/nuisance, defect SNR.
 * means: expected electrons per die (noiseless). footprint: Uint8Array of the injected defect
 * (dilated). defectInRef: the defect sits in the left reference die (experiment 7) — a detection on
 * its footprint is then a ghost, counted as nuisance.
 */
export function analyse(means, opts) {
  const { W, footprint, defectArea = 0, defectInRef = false, clean = null, defDie = 1 } = opts;
  const noisy = noisyDies(means, opts);
  const det = detectOnce(noisy, opts);
  const capMask = captureMask(means, opts);
  const cls = classify(det.flags, W, W, capMask);
  const D0 = noiselessDifference(means, opts);
  // defect signal and noise in its care area (excluding the footprint)
  const areas = careAreas(opts);
  const inArea = new Uint8Array(W * W);
  // ΔS (E16): the defect's own noiseless contribution, (die with defect) − (same die without it),
  // as it appears in the test-minus-reference difference (negative when the defect is in a reference)
  let peak = 0, bg = 0, nbg = 0;
  const sgn = defDie === 1 ? 1 : -1;
  for (let q = 0; q < W * W; q++) {
    if (footprint && footprint[q]) {
      const v = clean ? sgn * (means[defDie][q] - clean[q]) : D0[q];
      if (Math.abs(v) > Math.abs(peak)) peak = v;
    } else if (areas[q] === (opts.care ? defectArea : 0)) inArea[q] = 1;
    if (!footprint || !footprint[q]) { bg += means[1][q]; nbg++; }
  }
  // σ on the same difference image that sets the threshold (T − L for double arbitration), so
  // SNR ≥ k means the defect clears the threshold in that image
  const D0t = opts.refType === 'double' ? difference(means, 'single', opts.norm, opts.areas) : D0;
  const sigTot = madSigma(det.Dt, inArea), sigWafer = madSigma(D0t, inArea);
  const sigShot = Math.sqrt(Math.max(0, sigTot * sigTot - sigWafer * sigWafer));
  const kDef = opts.care && defectArea === 1 ? opts.kLogic : opts.kArray;
  const captured = !defectInRef && cls.captured, ghost = defectInRef && cls.captured;
  const nuisance = defectInRef ? cls.components : cls.nuisance;
  return {
    noisy, D: det.D, D0, capMask, flags: det.flags, labels: cls.labels, t: det.t, sigma: det.sigma,
    captured, ghost, nuisance, components: cls.components,
    signal: peak, background: nbg ? bg / nbg : 0, sigmaTotal: sigTot, sigmaWafer: sigWafer, sigmaShot: sigShot,
    snr: sigTot > 0 ? Math.abs(peak) / sigTot : Infinity, kDefect: kDef,
  };
}

/**
 * One noise draw of the capture/nuisance sweep (P4): returns, for each k in ks (applied to both
 * care areas), whether the defect was captured and the nuisance count. Wafer-noise realisations
 * stay fixed (the noiseless dies); only shot and read noise are redrawn. The difference image and
 * σ̂ are computed once per draw; only the threshold changes with k.
 */
export function rocDraw(means, opts, ks, seed) {
  const noisy = noisyDies(means, { ...opts, seed });
  const capMask = opts.capMask || captureMask(means, opts);
  const areas = careAreas(opts);
  const D = difference(noisy, opts.refType, opts.norm, opts.areas);
  const sig = adaptiveThreshold(D, areas, { 0: 1, 1: 1, 2: Infinity }).t; // σ̂ per pixel (k = 1)
  const refs = opts.refType === 'double' ? references(noisy, opts.norm, opts.areas) : null;
  const t = new Float64Array(D.length), out = [];
  for (const k of ks) {
    for (let q = 0; q < D.length; q++) t[q] = k * sig[q];
    const flags = refs ? arbitrate(noisy[1], refs[0], refs[1], t).flags : threshold(D, t);
    const cls = classify(flags, opts.W, opts.W, capMask);
    const cap = !opts.defectInRef && cls.captured;
    out.push({ k, captured: cap ? 1 : 0, nuisance: opts.defectInRef ? cls.components : cls.nuisance });
  }
  return out;
}
