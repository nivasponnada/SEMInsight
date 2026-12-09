// Noise models (spec §5.7). Pure functions with a seeded, deterministic generator.

/** Mulberry32 PRNG: returns a function giving uniform floats in [0, 1). Deterministic for a seed. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Standard normal by Box–Muller. */
export function gauss(rand) {
  let u = rand();
  while (u <= 1e-300) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
/**
 * Poisson(λ): Knuth's multiplication method for λ < 30; for λ ≥ 30 the normal approximation
 * round(λ + √λ·z) clipped at 0 (same scheme as the SEM module). Mean and variance λ.
 */
export function poisson(lambda, rand) {
  if (lambda <= 0) return 0;
  if (lambda < 30) {
    const L = Math.exp(-lambda);
    let k = 0, p = 1;
    do { k++; p *= rand(); } while (p > L);
    return k - 1;
  }
  return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gauss(rand)));
}
/**
 * One detected frame: photoelectrons Poisson(mean) plus Gaussian read noise σ_r [e⁻].
 * `mean` is an array of expected electrons per pixel. Returns Float64Array of e⁻.
 */
export function frame(mean, sigmaRead, rand) {
  const out = new Float64Array(mean.length);
  for (let i = 0; i < mean.length; i++) out[i] = poisson(mean[i], rand) + sigmaRead * gauss(rand);
  return out;
}
/**
 * Average of F independent frames (noise falls as 1/√F because the frames are independent draws,
 * not because a formula is applied).
 */
export function averageFrames(mean, sigmaRead, F, rand) {
  const acc = new Float64Array(mean.length);
  for (let f = 0; f < F; f++) { const fr = frame(mean, sigmaRead, rand); for (let i = 0; i < acc.length; i++) acc[i] += fr[i]; }
  for (let i = 0; i < acc.length; i++) acc[i] /= F;
  return acc;
}
/** Sample mean and (unbiased) variance. */
export function stats(a) {
  let m = 0; for (const v of a) m += v; m /= a.length;
  let s = 0; for (const v of a) s += (v - m) ** 2;
  return { mean: m, variance: s / (a.length - 1) };
}
