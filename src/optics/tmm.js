// E11 Thin-film multilayer optics by the characteristic-matrix method
// (Born & Wolf, Principles of Optics, ch. 1, wave propagation in a stratified medium;
// H. A. Macleod, Thin-Film Optical Filters, ch. 2). Pure functions.
// Convention: e^{−iωt}, ñ = n + iκ (κ ≥ 0 absorbing). Admittances in units of the free-space
// admittance: η = ñ cos θ (s, TE) or ñ / cos θ (p, TM).
// Valid: planar, laterally homogeneous, isotropic layers; coherent within each layer.

const C = (re, im = 0) => ({ re, im });
const add = (a, b) => C(a.re + b.re, a.im + b.im);
const sub = (a, b) => C(a.re - b.re, a.im - b.im);
const mul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => { const d = b.re * b.re + b.im * b.im; return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const abs2 = (a) => a.re * a.re + a.im * a.im;
function csqrt(a) {
  const m = Math.hypot(a.re, a.im), r = Math.sqrt(Math.max(0, (m + a.re) / 2)), i = Math.sqrt(Math.max(0, (m - a.re) / 2));
  return C(r, a.im < 0 ? -i : i);
}
const ccos = (a) => C(Math.cos(a.re) * Math.cosh(a.im), -Math.sin(a.re) * Math.sinh(a.im));
const csin = (a) => C(Math.sin(a.re) * Math.cosh(a.im), Math.cos(a.re) * Math.sinh(a.im));
const asC = (n) => (typeof n === 'number' ? C(n) : C(n.re, n.im || 0));

/**
 * cos θ_j in a medium of index ñ_j from the invariant s = n₀ sin θ₀ (Snell's law, complex form).
 * Branch chosen so that Im(ñ_j cos θ_j) ≥ 0 (wave decays or is evanescent in +z) and, when that
 * is zero, Re(ñ_j cos θ_j) ≥ 0 (forward propagation).
 */
export function cosTheta(nj, s) {
  const r = div(C(s), nj), c = csqrt(sub(C(1), mul(r, r)));
  const kz = mul(nj, c);
  if (kz.im < -1e-15 || (Math.abs(kz.im) <= 1e-15 && kz.re < 0)) return C(-c.re, -c.im);
  return c;
}

/**
 * Reflection from a multilayer.
 * @param {{incident?: number|{re,im}, layers: {n: number|{re,im}, d: number}[], substrate: number|{re,im}}} stack
 *   layers listed from the incident side; d in nm.
 * @param {number} lambda  vacuum wavelength [nm]
 * @param {number} theta0  angle of incidence in the incident medium [rad]
 * @param {'s'|'p'} pol
 * @returns {{r: {re,im}, R: number, T: number}} amplitude reflection coefficient (admittance
 *   convention), reflectance, and transmittance into the substrate (T meaningful for a
 *   non-absorbing incident medium).
 */
export function reflect(stack, lambda, theta0 = 0, pol = 's') {
  const n0 = asC(stack.incident ?? 1);
  const s = n0.re * Math.sin(theta0); // n₀ sin θ₀ (incident medium assumed non-absorbing)
  const eta = (n, c) => (pol === 's' ? mul(n, c) : div(n, c));
  const eta0 = eta(n0, cosTheta(n0, s));
  const nsub = asC(stack.substrate), etaS = eta(nsub, cosTheta(nsub, s));
  // [B; C] = Π M_j [1; η_sub], multiplied from the substrate side upward.
  let B = C(1), Cc = etaS;
  for (let j = stack.layers.length - 1; j >= 0; j--) {
    const L = stack.layers[j], nj = asC(L.n), cj = cosTheta(nj, s), ej = eta(nj, cj);
    const delta = mul(C((2 * Math.PI * L.d) / lambda), mul(nj, cj));
    const cd = ccos(delta), sd = csin(delta), mi = C(0, -1);
    // M = [[cos δ, −i sin δ / η], [−i η sin δ, cos δ]]
    const nB = add(mul(cd, B), mul(mul(mi, div(sd, ej)), Cc));
    const nC = add(mul(mul(mi, mul(ej, sd)), B), mul(cd, Cc));
    B = nB; Cc = nC;
  }
  const num = sub(mul(eta0, B), Cc), den = add(mul(eta0, B), Cc);
  const r = div(num, den);
  const T = (4 * eta0.re * etaS.re) / abs2(den);
  return { r, R: abs2(r), T };
}

/** Normal-incidence reflectance of a bare interface: |(n₀ − ñ)/(n₀ + ñ)|². */
export function bareR(n, n0 = 1) {
  const nn = asC(n), a = sub(C(n0), nn), b = add(C(n0), nn);
  return abs2(a) / abs2(b);
}
