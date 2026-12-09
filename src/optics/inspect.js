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

/** Difference image for a reference strategy. dies = [L, T, R, extra refs …]. */
export function difference(dies, refType) {
  const [L, T, R] = dies;
  if (refType === 'median') return diffMedian(T, [dies[0], ...dies.slice(2)]);
  return diffSingle(T, L); // single neighbour; double arbitration also starts from T − L
}

/**
 * Detection on one set of (noisy) dies.
 * opts: { refType, kArray, kLogic, care, areas (Uint8Array 0/1), W }
 * Thresholds: t = k σ̂ per care area with σ̂ the MAD estimate on T − L (single, double) or
 * T − median (median). Double arbitration flags pixels where |T − L| and |T − R| both exceed t
 * with the same sign.
 */
export function detectOnce(dies, opts) {
  const areas = opts.care ? opts.areas : new Uint8Array(opts.areas.length);
  const D = difference(dies, opts.refType);
  const { t, sigma } = adaptiveThreshold(D, areas, { 0: opts.kArray, 1: opts.care ? opts.kLogic : opts.kArray });
  if (opts.refType === 'double') {
    const a = arbitrate(dies[1], dies[0], dies[2], t);
    return { D: a.D, flags: a.flags, t, sigma };
  }
  return { D, flags: threshold(D, t), t, sigma };
}

/**
 * Full analysis for the sandbox: noise, detection, capture/nuisance, defect SNR.
 * means: expected electrons per die (noiseless). footprint: Uint8Array of the injected defect
 * (dilated). defectInRef: the defect sits in the left reference die (experiment 7) — a detection on
 * its footprint is then a ghost, counted as nuisance.
 */
export function analyse(means, opts) {
  const { W, footprint, defectArea = 0, defectInRef = false } = opts;
  const noisy = noisyDies(means, opts);
  const det = detectOnce(noisy, opts);
  const cls = classify(det.flags, W, W, footprint);
  const D0 = opts.refType === 'double' ? arbitrate(means[1], means[0], means[2], 0).D : difference(means, opts.refType);
  // defect signal and noise in its care area (excluding the footprint)
  const areas = opts.care ? opts.areas : new Uint8Array(opts.areas.length);
  const inArea = new Uint8Array(W * W);
  let peak = 0, bg = 0, nbg = 0;
  for (let q = 0; q < W * W; q++) {
    if (footprint && footprint[q]) { if (Math.abs(D0[q]) > Math.abs(peak)) peak = D0[q]; }
    else if (areas[q] === (opts.care ? defectArea : 0)) inArea[q] = 1;
    if (!footprint || !footprint[q]) { bg += means[1][q]; nbg++; }
  }
  const sigTot = madSigma(det.D, inArea), sigWafer = madSigma(D0, inArea);
  const sigShot = Math.sqrt(Math.max(0, sigTot * sigTot - sigWafer * sigWafer));
  const kDef = opts.care && defectArea === 1 ? opts.kLogic : opts.kArray;
  const captured = !defectInRef && cls.captured, ghost = defectInRef && cls.captured;
  const nuisance = defectInRef ? cls.components : cls.nuisance;
  return {
    noisy, D: det.D, D0, flags: det.flags, labels: cls.labels, t: det.t, sigma: det.sigma,
    captured, ghost, nuisance, components: cls.components,
    signal: peak, background: nbg ? bg / nbg : 0, sigmaTotal: sigTot, sigmaWafer: sigWafer, sigmaShot: sigShot,
    snr: sigTot > 0 ? Math.abs(peak) / sigTot : Infinity, kDefect: kDef,
  };
}

/**
 * One noise draw of the capture/nuisance sweep (P4): returns, for each k in ks (applied to both
 * care areas), whether the defect was captured and the nuisance count. Wafer-noise realisations
 * stay fixed (the noiseless dies); only shot and read noise are redrawn.
 */
export function rocDraw(means, opts, ks, seed) {
  const noisy = noisyDies(means, { ...opts, seed });
  const out = [];
  for (const k of ks) {
    const det = detectOnce(noisy, { ...opts, kArray: k, kLogic: k });
    const cls = classify(det.flags, opts.W, opts.W, opts.footprint);
    const cap = !opts.defectInRef && cls.captured;
    out.push({ k, captured: cap ? 1 : 0, nuisance: opts.defectInRef ? cls.components : cls.nuisance });
  }
  return out;
}
