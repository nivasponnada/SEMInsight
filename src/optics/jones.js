// E14 Jones calculus and the form-birefringence pattern model (spec §5.6). Pure functions.
// Jones vector: [Ex, Ey] of complex {re, im}; Jones matrix: [[a, b], [c, d]] of complex.
// Convention: e^{−iωt}; a retarder of phase Γ delays the slow (y′) component by e^{iΓ}.
// Elements are ideal and achromatic (stated limitation).

const C = (re, im = 0) => ({ re, im });
const add = (a, b) => C(a.re + b.re, a.im + b.im);
const mul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const conj = (a) => C(a.re, -a.im);
const abs2 = (a) => a.re * a.re + a.im * a.im;

export const vec = (ex, ey) => [typeof ex === 'number' ? C(ex) : ex, typeof ey === 'number' ? C(ey) : ey];
/** Linear polarisation at angle θ [rad] from x. */
export const linear = (theta) => vec(Math.cos(theta), Math.sin(theta));
/** Matrix product A·B. */
export function mmul(A, B) {
  return [
    [add(mul(A[0][0], B[0][0]), mul(A[0][1], B[1][0])), add(mul(A[0][0], B[0][1]), mul(A[0][1], B[1][1]))],
    [add(mul(A[1][0], B[0][0]), mul(A[1][1], B[1][0])), add(mul(A[1][0], B[0][1]), mul(A[1][1], B[1][1]))],
  ];
}
/** Apply matrix to vector. */
export const apply = (M, v) => [add(mul(M[0][0], v[0]), mul(M[0][1], v[1])), add(mul(M[1][0], v[0]), mul(M[1][1], v[1]))];
/** Intensity |Ex|² + |Ey|². */
export const intensity = (v) => abs2(v[0]) + abs2(v[1]);
/** Rotation matrix R(θ). */
export const rotation = (t) => [[C(Math.cos(t)), C(-Math.sin(t))], [C(Math.sin(t)), C(Math.cos(t))]];
/** Ideal linear polariser with transmission axis at θ: [[cos², sc], [sc, sin²]]. */
export function polariser(t) {
  const c = Math.cos(t), s = Math.sin(t);
  return [[C(c * c), C(s * c)], [C(s * c), C(s * s)]];
}
/** Retarder of phase Γ [rad] with fast axis at θ: R(θ)·diag(1, e^{iΓ})·R(−θ). */
export function retarder(gamma, t) {
  const D = [[C(1), C(0)], [C(0), C(Math.cos(gamma), Math.sin(gamma))]];
  return mmul(mmul(rotation(t), D), rotation(-t));
}
export const halfWave = (t) => retarder(Math.PI, t);
export const quarterWave = (t) => retarder(Math.PI / 2, t);
/** Diagonal matrix in a frame rotated by θ (e.g. a line pattern with lines along θ): R(θ)·diag(a, b)·R(−θ). */
export const diagonal = (a, b, t = 0) => mmul(mmul(rotation(t), [[a, C(0)], [C(0), b]]), rotation(-t));
/** M†M (for unitarity checks). */
export function gram(M) {
  const H = [[conj(M[0][0]), conj(M[1][0])], [conj(M[0][1]), conj(M[1][1])]];
  return mmul(H, M);
}
/** Polarisation azimuth [rad] of a linearly polarised (real-ratio) vector. */
export const azimuth = (v) => Math.atan2(v[1].re, v[0].re);

/**
 * Form birefringence of a sub-wavelength line/space grating (Rytov zero-order effective medium):
 * ε_TE = f ε₁ + (1 − f) ε₂ (E parallel to lines), 1/ε_TM = f/ε₁ + (1 − f)/ε₂ (E perpendicular).
 * ε as complex {re, im} (ε = ñ²); f = fill fraction of material 1.
 * Valid only for pitch ≪ λ (zero-order regime; no propagating diffraction orders).
 * Returns { te, tm } as complex permittivities and { nTE, nTM } as complex indices.
 */
export function effectiveMedium(eps1, eps2, f) {
  const e1 = typeof eps1 === 'number' ? C(eps1) : eps1, e2 = typeof eps2 === 'number' ? C(eps2) : eps2;
  const te = C(f * e1.re + (1 - f) * e2.re, f * e1.im + (1 - f) * e2.im);
  const inv = (a) => { const d = abs2(a); return C(a.re / d, -a.im / d); };
  const i1 = inv(e1), i2 = inv(e2);
  const tm = inv(C(f * i1.re + (1 - f) * i2.re, f * i1.im + (1 - f) * i2.im));
  return { te, tm, nTE: csqrt(te), nTM: csqrt(tm) };
}
/** ε = ñ² for ñ = n + iκ. */
export const epsFromN = (n) => (typeof n === 'number' ? C(n * n) : C(n.re * n.re - n.im * n.im, 2 * n.re * n.im));
function csqrt(a) {
  const m = Math.hypot(a.re, a.im), r = Math.sqrt(Math.max(0, (m + a.re) / 2)), i = Math.sqrt(Math.max(0, (m - a.re) / 2));
  return C(r, a.im < 0 ? -i : i);
}
