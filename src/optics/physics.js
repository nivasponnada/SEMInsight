// Closed-form optics relations for the OptiInsight module. Pure functions, no DOM.
// Equation ids (E1…E21) refer to docs/optical-inspection-spec.md §5.
// Units: lengths in nm unless stated; angles in radians; NA dimensionless.

/** E1 Poisson yield. D0 [defects/cm²], A [cm²] → Y [0..1]. Valid for random, unclustered killer defects. */
export const poissonYield = (D0, A) => Math.exp(-D0 * A);

/** E3 Abbe sine condition: pupil radius [same unit as f] = f · NA (aplanatic objective). */
/**
 * E2 Wien displacement (intuition only; a plasma is not a blackbody): λ_max = b/T.
 * b = hc/(k_B x), x = 4.965114 the root of x = 5(1 − e^{−x}). Returns nm for T in K.
 */
export const WIEN_B = 2.897771955e-3; // m·K (CODATA 2018)
export const wienPeak = (T) => (WIEN_B / T) * 1e9;

export const pupilRadius = (fObj, NA) => fObj * NA;
/** E3 Partial-coherence factor σ = NA_ill / NA_obj (0 = coherent, ≥1 = incoherent-like). */
export const coherenceFactor = (NAill, NAobj) => NAill / NAobj;

/** Bessel J1(x) by the integral representation J1(x) = (1/π)∫₀^π cos(τ − x sin τ) dτ (Simpson, 400 panels). */
export function besselJ1(x) {
  const N = 400, h = Math.PI / N;
  let s = 0;
  for (let i = 0; i <= N; i++) {
    const t = i * h, w = i === 0 || i === N ? 1 : i % 2 ? 4 : 2;
    s += w * Math.cos(t - x * Math.sin(t));
  }
  return (s * h) / 3 / Math.PI;
}
/** Airy intensity [2J1(v)/v]², v = 2π NA r / λ. r, λ in nm. Normalised to 1 at r = 0. */
export function airy(r, lambda, NA) {
  const v = (2 * Math.PI * NA * r) / lambda;
  if (Math.abs(v) < 1e-9) return 1;
  const a = (2 * besselJ1(v)) / v;
  return a * a;
}
/** First zero of J1 (v ≈ 3.8317), found numerically by bisection. */
export function besselJ1FirstZero() {
  let lo = 3, hi = 4.5;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; besselJ1(lo) * besselJ1(m) <= 0 ? (hi = m) : (lo = m); }
  return (lo + hi) / 2;
}
/**
 * E4 Rayleigh resolution R = 0.61 λ/NA [nm]. The exact coefficient is v₁/(2π) = 0.6098 from the
 * Airy first zero. Valid: incoherent, aberration-free, circular pupil, scalar.
 */
export const rayleighR = (lambda, NA) => (0.61 * lambda) / NA;

/**
 * E5 Depth of field (total range) by the Rayleigh quarter-wave criterion on defocus:
 * exact (non-paraxial) DoF = λ / [2 n (1 − cos α)], sin α = NA/n. Units of λ.
 */
export function dofExact(lambda, NA, n = 1) {
  const s = NA / n, c = Math.sqrt(1 - s * s);
  return lambda / (2 * n * (1 - c));
}
/** E5 paraxial limit DoF ≈ n λ / NA². Overestimates at high NA. */
export const dofParaxial = (lambda, NA, n = 1) => (n * lambda) / (NA * NA);

/** E6 Maréchal approximation: Strehl S ≈ exp[−(2π W_rms/λ)²]. Valid for S ≳ 0.3. W_rms, λ same unit. */
export const strehl = (Wrms, lambda) => Math.exp(-(((2 * Math.PI * Wrms) / lambda) ** 2));

/** E7 Longitudinal chromatic focal shift of a singlet across F–C: Δf ≈ f / V (V = Abbe number). Same unit as f. */
export const chromaticShift = (f, V) => f / V;

/** E8 Nyquist pixel for incoherent imaging: p ≤ λ / (4 NA) (cut-off frequency 2NA/λ). */
export const nyquistPixel = (lambda, NA) => lambda / (4 * NA);

/** Complex helpers for E9 (index m = n + iκ given as {re, im}). */
const cmul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cdiv = (a, b) => { const d = b.re * b.re + b.im * b.im; return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d }; };
/** Clausius–Mossotti factor (m² − 1)/(m² + 2) for relative index m (number or {re, im}). */
export function lorentzFactor(m) {
  const mm = typeof m === 'number' ? { re: m, im: 0 } : m, m2 = cmul(mm, mm);
  return cdiv({ re: m2.re - 1, im: m2.im }, { re: m2.re + 2, im: m2.im });
}
/**
 * E9 Rayleigh scattering efficiency Q_sca = (8/3) x⁴ |(m²−1)/(m²+2)|², x = π d / λ.
 * Valid: x ≪ 1 and |m| x ≪ 1 (see spec for the measured departure from Mie).
 */
export function rayleighQsca(d, lambda, m) {
  const x = (Math.PI * d) / lambda, L = lorentzFactor(m);
  return (8 / 3) * x ** 4 * (L.re * L.re + L.im * L.im);
}
/** E9 Scattering cross-section σ = Q_sca · π d²/4 [nm²]. */
export const rayleighSigma = (d, lambda, m) => rayleighQsca(d, lambda, m) * (Math.PI * d * d) / 4;
/** E9 Polarisability volume α = 4π a³ (m²−1)/(m²+2) [nm³], returned as {re, im}. */
export function polarisability(d, m) {
  const a = d / 2, L = lorentzFactor(m), s = 4 * Math.PI * a ** 3;
  return { re: s * L.re, im: s * L.im };
}
/** E10 Relative small-defect signal scaling: darkfield ∝ d⁶/λ⁴, brightfield (interference term) ∝ d³/λ². */
export const darkfieldScale = (d, lambda) => d ** 6 / lambda ** 4;
export const brightfieldScale = (d, lambda) => d ** 3 / lambda ** 2;

/** E11 helper: thin-film fringe period in thickness at normal incidence, Δt = λ/(2n). */
export const fringePeriod = (lambda, n) => lambda / (2 * n);

/** E14 Malus's law I/I₀ = cos²θ. */
export const malus = (theta) => Math.cos(theta) ** 2;

/** E16 Total noise σ = √(σ_shot² + σ_read² + σ_wafer²) with σ_shot = √S for S electrons. */
export const noiseSigma = (S, sigmaRead = 0, sigmaWafer = 0) => Math.sqrt(S + sigmaRead ** 2 + sigmaWafer ** 2);
/** E16 SNR = ΔS / σ. */
export const snr = (dS, sigma) => dS / sigma;

/** 300 mm wafer area in mm² (π · 150²). */
export const WAFER_AREA_MM2 = Math.PI * 150 * 150;
/**
 * E20 Throughput. pixel [nm], pixelRate [pixels/s], fraction inspected [0..1], overhead [s].
 * Returns { scanSeconds, totalSeconds, wph }. Valid: scan-limited, constant speed, no re-scans.
 * Default parameters are ILLUSTRATIVE, not those of any tool.
 */
export function throughput({ pixel, pixelRate = 1e10, fraction = 1, overhead = 60, waferArea = WAFER_AREA_MM2 }) {
  const area = fraction * waferArea * 1e12; // nm²
  const scanSeconds = area / (pixel * pixel) / pixelRate;
  const totalSeconds = scanSeconds + overhead;
  return { scanSeconds, totalSeconds, wph: 3600 / totalSeconds };
}

/** E21 Purity = DOI / (DOI + nuisance); expected random review images to see k DOIs = k / purity. */
export const purity = (doi, nuisance) => (doi + nuisance > 0 ? doi / (doi + nuisance) : 0);
export const reviewsNeeded = (k, p) => (p > 0 ? k / p : Infinity);

// ---------------------------------------------------------------- band sampling (D7, spec §5.2)
/** Gauss–Legendre nodes x ∈ (−1, 1) and weights w (Σw = 2) for N points (Newton iteration on P_N). */
export function gaussLegendre(N) {
  const x = new Array(N), w = new Array(N);
  for (let i = 0; i < N; i++) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (N + 0.5)), pp = 0;
    for (let it = 0; it < 100; it++) {
      let p1 = 1, p2 = 0;
      for (let j = 1; j <= N; j++) { const p3 = p2; p2 = p1; p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j; }
      pp = (N * (z * p1 - p2)) / (z * z - 1);
      const dz = p1 / pp; z -= dz;
      if (Math.abs(dz) < 1e-15) break;
    }
    x[i] = -z; w[i] = 2 / ((1 - z * z) * pp * pp);
  }
  return { x, w };
}
/** Number of thin-film fringe cycles inside a band: n_fr = 2 n t Δλ / λc². */
export const fringeCycles = (n, t, dLambda, lambdaC) => (2 * n * t * dLambda) / (lambdaC * lambdaC);
/** Adaptive node count N = clamp(7, 15, ⌈4 n_fr⌉ + 3). */
export const bandNodes = (nfr) => Math.min(15, Math.max(7, Math.ceil(4 * nfr) + 3));
/**
 * Wavelength samples for a flat band [λc − Δλ/2, λc + Δλ/2]: Gauss–Legendre nodes with weights
 * summing to 1. `nfr` (fringe cycles of the thickest film) selects N unless N is given.
 * Returns { lambdas, weights, N, approximate } (approximate: more than 0.25 fringe cycles per node,
 * where the measured error of the band-averaged dR/dt exceeds a few per cent; tools/optics/band_sampling_check.py).
 */
export const APPROX_CYCLES_PER_NODE = 0.25;
export function bandSamples(lambdaC, dLambda, { nfr = 0, N } = {}) {
  const n = N || bandNodes(nfr);
  if (dLambda <= 0) return { lambdas: [lambdaC], weights: [1], N: 1, approximate: false };
  const { x, w } = gaussLegendre(n);
  return { lambdas: x.map((xi) => lambdaC + (xi * dLambda) / 2), weights: w.map((wi) => wi / 2), N: n, approximate: nfr / n > APPROX_CYCLES_PER_NODE };
}
