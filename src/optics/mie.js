// Mie scattering by a homogeneous sphere: port of the Bohren & Huffman BHMIE algorithm
// (Absorption and Scattering of Light by Small Particles, Wiley 1983, Appendix A), written from the
// published equations. Convention: e^{−iωt}, relative index m = n + iκ (κ ≥ 0 absorbing).
// Pure function, inline complex arithmetic. Valid for any size parameter tested (x ≤ 100).

/**
 * @param {{re:number, im:number}|number} m  relative refractive index (particle / medium)
 * @param {number} x  size parameter 2π a n_med / λ
 * @param {number[]} [angles]  scattering angles θ [rad] for S1, S2
 * @returns {{qext, qsca, qabs, qback, g, S1: {re,im}[], S2: {re,im}[], nstop}}
 *   Efficiencies are dimensionless (cross-section / geometric πa²). S1, S2 are the Bohren–Huffman
 *   amplitude functions: scattered field ∝ S·e^{ikr}/(−ikr); Qext = (4/x²) Re S(0).
 */
export function mie(m, x, angles = []) {
  const mr = typeof m === 'number' ? m : m.re, mi = typeof m === 'number' ? 0 : m.im;
  // y = m x
  const yr = mr * x, yi = mi * x, ymod = Math.hypot(yr, yi);
  // Wiscombe (1980) truncation x + 4.05 x^{1/3} + 2 (Bohren–Huffman use 4 x^{1/3}); one or two more terms.
  const xstop = x + 4.05 * Math.cbrt(x) + 2;
  const nstop = Math.floor(xstop);
  // Start of the downward D_n recurrence. Bohren–Huffman use max(xstop, |y|) + 15; for large |m|x
  // that is not converged (relative error 1e-5 in Qback at m = 3.9 + 0.02i, x = 20), so the start is
  // moved further out by |y|/2, which converges the test grid to double precision.
  const nmx = Math.round(Math.max(xstop, ymod)) + 15 + Math.ceil(ymod / 2);
  // Logarithmic derivative D_n(y) by downward recurrence: D_{n−1} = n/y − 1/(D_n + n/y)
  const Dr = new Float64Array(nmx + 1), Di = new Float64Array(nmx + 1);
  const yd = yr * yr + yi * yi;
  const invYr = yr / yd, invYi = -yi / yd; // 1/y
  for (let n = nmx; n >= 2; n--) {
    const nyr = n * invYr, nyi = n * invYi; // n/y
    const sr = Dr[n] + nyr, si = Di[n] + nyi;
    const sd = sr * sr + si * si;
    Dr[n - 1] = nyr - sr / sd; Di[n - 1] = nyi + si / sd;
  }
  const nang = angles.length;
  const mu = angles.map(Math.cos);
  const S1r = new Float64Array(nang), S1i = new Float64Array(nang), S2r = new Float64Array(nang), S2i = new Float64Array(nang);
  const pi0 = new Float64Array(nang), pi1 = new Float64Array(nang).fill(1);
  // Riccati–Bessel ψ, χ (ξ = ψ − iχ)
  let psi0 = Math.cos(x), psi1 = Math.sin(x), chi0 = -Math.sin(x), chi1 = Math.cos(x);
  let xi1r = psi1, xi1i = -chi1;
  let qsca = 0, gsum = 0, s0r = 0, s0i = 0, sbr = 0, sbi = 0;
  let anPr = 0, anPi = 0, bnPr = 0, bnPi = 0; // a_{n−1}, b_{n−1}
  // |m|² for division by m
  const md = mr * mr + mi * mi;
  for (let n = 1; n <= nstop; n++) {
    const fn = (2 * n + 1) / (n * (n + 1));
    const psi = ((2 * n - 1) * psi1) / x - psi0;
    const chi = ((2 * n - 1) * chi1) / x - chi0;
    const xir = psi, xii = -chi;
    // a_n: (D/m + n/x)
    const dmr = (Dr[n] * mr + Di[n] * mi) / md + n / x, dmi = (Di[n] * mr - Dr[n] * mi) / md;
    let nr = dmr * psi - psi1, ni = dmi * psi;
    let dr = dmr * xir - dmi * xii - xi1r, di = dmr * xii + dmi * xir - xi1i;
    let dd = dr * dr + di * di;
    const anr = (nr * dr + ni * di) / dd, ani = (ni * dr - nr * di) / dd;
    // b_n: (m D + n/x)
    const mdr = mr * Dr[n] - mi * Di[n] + n / x, mdi = mr * Di[n] + mi * Dr[n];
    nr = mdr * psi - psi1; ni = mdi * psi;
    dr = mdr * xir - mdi * xii - xi1r; di = mdr * xii + mdi * xir - xi1i;
    dd = dr * dr + di * di;
    const bnr = (nr * dr + ni * di) / dd, bni = (ni * dr - nr * di) / dd;
    qsca += (2 * n + 1) * (anr * anr + ani * ani + bnr * bnr + bni * bni);
    // asymmetry: Σ (2n+1)/(n(n+1)) Re(a_n b_n*) + n(n+2)/(n+1) Re(a_n a_{n+1}* + b_n b_{n+1}*) (shifted index)
    gsum += fn * (anr * bnr + ani * bni);
    if (n > 1) gsum += (((n - 1) * (n + 1)) / n) * (anPr * anr + anPi * ani + bnPr * bnr + bnPi * bni);
    // forward and backward sums
    s0r += (2 * n + 1) * (anr + bnr); s0i += (2 * n + 1) * (ani + bni);
    const sg = n % 2 ? -1 : 1; // (−1)^n
    sbr += (2 * n + 1) * sg * (anr - bnr); sbi += (2 * n + 1) * sg * (ani - bni);
    // angular functions π_n, τ_n and amplitude sums
    for (let j = 0; j < nang; j++) {
      const p = pi1[j], tau = n * mu[j] * p - (n + 1) * pi0[j];
      S1r[j] += fn * (anr * p + bnr * tau); S1i[j] += fn * (ani * p + bni * tau);
      S2r[j] += fn * (anr * tau + bnr * p); S2i[j] += fn * (ani * tau + bni * p);
      const pn = ((2 * n + 1) * mu[j] * p - (n + 1) * pi0[j]) / n;
      pi0[j] = p; pi1[j] = pn;
    }
    anPr = anr; anPi = ani; bnPr = bnr; bnPi = bni;
    psi0 = psi1; psi1 = psi; chi0 = chi1; chi1 = chi;
    xi1r = psi1; xi1i = -chi1;
  }
  qsca *= 2 / (x * x);
  const qext = (2 / (x * x)) * s0r; // = (4/x²) Re S(0), S(0) = ½ Σ(2n+1)(a_n + b_n)
  const qback = (sbr * sbr + sbi * sbi) / (x * x);
  const g = qsca > 0 ? (4 / (x * x * qsca)) * gsum : 0;
  const S1 = [], S2 = [];
  for (let j = 0; j < nang; j++) { S1.push({ re: S1r[j], im: S1i[j] }); S2.push({ re: S2r[j], im: S2i[j] }); }
  return { qext, qsca, qabs: qext - qsca, qback, g, S1, S2, nstop, S0: { re: s0r / 2, im: s0i / 2 } };
}

/** Size parameter x = π d n_med / λ (d, λ in the same unit). */
export const sizeParameter = (d, lambda, nMed = 1) => (Math.PI * d * nMed) / lambda;
