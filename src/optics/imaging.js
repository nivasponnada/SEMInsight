// E12 Scalar, partially coherent Abbe imaging in reflection (spec §5.2, decision D1). Pure functions.
//
//   I(x) = Σ_λ w_λ Σ_s w_s Σ_states w Σ_outputs | F⁻¹{ P_λ(f) · [ c_x O_x(f − s/λ) + c_y O_y(f − s/λ) + A_p(f; s) ] } |²
//
// O_x, O_y: FFTs of the thin-mask reflectance maps for x- and y-polarised fields (equal unless the
// lines are sub-wavelength, §5.6); s: illumination direction (NA units) snapped to the FFT grid so
// the shift is an exact index shift; P_λ: collection pupil circ(λ|f| ≤ NA_c) with the exact scalar
// defocus phase exp[i k Δz (cos θ − 1)]; c_x, c_y: input Jones vector times analyser projection;
// A_p: the particle's scattered angular spectrum (Mie S₁, S₂, four first-order substrate paths,
// §5.3, decision D3). Wavelengths add incoherently with Gauss–Legendre weights (D7).
// Units: lengths nm; intensities relative to a perfect mirror under unpolarised illumination.
import { fft2 } from '../core/fft.js';
import { mie } from './mie.js';
import { reflect } from './tmm.js';
import { index } from './materials.js';
import { bandSamples, fringeCycles } from './physics.js';
import { layout, buildDie, defectSite, localFill, objectMaps, stackAt, stacks, DAMASCENE } from './specimen.js';
import { retarder, apply, linear } from './jones.js';

/** Brightfield partial-coherence factor σ = NA_ill/NA_obj (illustrative, fixed). */
export const SIGMA_BF = 0.8;
/** Source points per mode (full, preview). */
export const N_SRC = { BF: [13, 9], DF: [16, 8], OS: [7, 5] };

/**
 * Illumination and collection geometry (NA units).
 *  BF: disc of radius σ·NA, collection NA.
 *  DF (D6): through-the-lens annulus [NA − 0.10, NA], collection capped at NA − 0.15 so the
 *      specular reflection of every illumination direction misses the collection pupil.
 *  OS (off-specular, concept): small disc centred at 0.85 NA, radius 0.15 NA; collection 0.85 NA,
 *      so roughly half the specular light is blocked.
 */
export function illumination(mode, NA) {
  if (mode === 'DF') return { mode, NA, NAc: NA - 0.15, NAill: NA, inner: NA - 0.10, outer: NA };
  if (mode === 'OS') return { mode, NA, NAc: 0.85 * NA, NAill: NA, cx: 0.85 * NA, r: 0.15 * NA };
  return { mode: 'BF', NA, NAc: NA, NAill: SIGMA_BF * NA, r: SIGMA_BF * NA };
}

/** Source directions (NA units) with equal weights summing to 1: sunflower in a disc, rings in an annulus. */
export function sourceDirections(ill, n) {
  const golden = Math.PI * (3 - Math.sqrt(5)), pts = [];
  if (ill.mode === 'DF') {
    const half = Math.max(1, Math.floor(n / 2));
    for (const [ring, frac] of [[0, 0.3], [1, 0.75]]) {
      const rad = ill.inner + frac * (ill.outer - ill.inner);
      for (let i = 0; i < half; i++) { const a = ((i + 0.5 * ring) / half) * 2 * Math.PI; pts.push([rad * Math.cos(a), rad * Math.sin(a)]); }
    }
  } else {
    const cx = ill.mode === 'OS' ? ill.cx : 0;
    for (let i = 0; i < n; i++) {
      const rad = ill.r * Math.sqrt((i + 0.5) / n), a = i * golden;
      const x = cx + rad * Math.cos(a), y = rad * Math.sin(a);
      if (Math.hypot(x, y) <= ill.NA + 1e-12) pts.push([x, y]);
    }
  }
  return pts.map(([sx, sy]) => ({ sx, sy, w: 1 / pts.length }));
}

/** Snap directions to the FFT grid for wavelength λ (integer shifts), merging coincident points. */
export function snapSources(dirs, lambda, L, NAc, mode) {
  const map = new Map();
  for (const d of dirs) {
    const kx = Math.round((d.sx * L) / lambda), ky = Math.round((d.sy * L) / lambda);
    const sx = (kx * lambda) / L, sy = (ky * lambda) / L;
    if (mode === 'DF' && Math.hypot(sx, sy) <= NAc + 1e-9) continue; // never let DF specular into the pupil
    if (Math.hypot(sx, sy) >= 1) continue;
    const key = kx + ',' + ky, e = map.get(key);
    if (e) e.w += d.w; else map.set(key, { kx, ky, sx, sy, w: d.w });
  }
  const out = [...map.values()], tot = out.reduce((a, b) => a + b.w, 0);
  for (const o of out) o.w /= tot;
  return out;
}

/**
 * Wavelength samples. Laser: one line. Broadband: preview uses the band centre only; full uses
 * adaptive Gauss–Legendre nodes (§5.2 "Band sampling") with the fringe count of the thickest SiO₂
 * path (damascene + film + 3σ).
 */
export const BAND_MIN = 190, BAND_MAX = 700;
export function wavelengths(p, full = true) {
  if (p.source === 'laser') return { lambdas: [p.lambda], weights: [1], N: 1, approximate: false, lo: p.lambda, hi: p.lambda };
  // keep the band inside the tabulated optical-constant range (190–700 nm, materials.js)
  const lo = Math.max(BAND_MIN, p.lambdaC - p.dLambda / 2), hi = Math.min(BAND_MAX, p.lambdaC + p.dLambda / 2);
  const clamped = lo > p.lambdaC - p.dLambda / 2 + 1e-9 || hi < p.lambdaC + p.dLambda / 2 - 1e-9;
  const c = (lo + hi) / 2, w = hi - lo;
  if (!full) return { lambdas: [c], weights: [1], N: 1, approximate: false, lo, hi, clamped, preview: true };
  const nOx = index('SiO2', c).re, tOx = DAMASCENE + p.film + 3 * (p.filmSigma || 0);
  const b = bandSamples(c, w, { nfr: fringeCycles(nOx, tOx, w, c) });
  return { ...b, lo, hi, clamped };
}

/** Input polarisation states (Jones vectors, complex) with weights; total illumination intensity 1. */
export function polStates(p) {
  const C = (re, im = 0) => ({ re, im });
  if (p.polariser == null) return [{ E: [C(1), C(0)], w: 0.5 }, { E: [C(0), C(1)], w: 0.5 }]; // unpolarised
  let E = linear((p.polariser * Math.PI) / 180);
  if (p.waveplate && p.waveplate.type !== 'none') E = apply(retarder(p.waveplate.type === 'quarter' ? Math.PI / 2 : Math.PI, (p.waveplate.angle * Math.PI) / 180), E);
  // a polariser passes half of an unpolarised source: amplitude 1/√2
  return [{ E: E.map((c) => C(c.re / Math.SQRT2, c.im / Math.SQRT2)), w: 1 }];
}
/** Output channels: analyser projection, or both x and y summed when the analyser is out. */
export function outputs(p) {
  if (p.analyser == null) return [[1, 0], [0, 1]];
  const a = (p.analyser * Math.PI) / 180;
  return [[Math.cos(a), Math.sin(a)]];
}

/** Collection-pupil sample points on the FFT grid for wavelength λ. */
export function pupil(lambda, L, N, NAc, dz) {
  const k = (2 * Math.PI) / lambda, kmax = Math.ceil((NAc * L) / lambda);
  const idx = [], qx = [], qy = [], co = [], phr = [], phi = [];
  for (let ky = -kmax; ky <= kmax; ky++) for (let kx = -kmax; kx <= kmax; kx++) {
    const x = (kx * lambda) / L, y = (ky * lambda) / L, r2 = x * x + y * y;
    if (r2 > NAc * NAc) continue;
    const c = Math.sqrt(1 - r2), ph = k * dz * (c - 1);
    idx.push(((ky + N) % N) * N + ((kx + N) % N)); qx.push(x); qy.push(y); co.push(c);
    phr.push(Math.cos(ph)); phi.push(Math.sin(ph));
  }
  return { idx, qx, qy, co, phr, phi, kx: idx.map((q) => { const i = q % N; return i < N / 2 ? i : i - N; }), ky: idx.map((q) => { const j = Math.floor(q / N); return j < N / 2 ? j : j - N; }) };
}

// ------------------------------------------------------------------------------------------------
// Particle (spec §5.3): free-space Mie amplitudes with a first-order substrate correction.

const NTH = 1441;
/** Mie amplitude functions tabulated on θ ∈ [0, π] for linear interpolation. */
export function mieTable(m, x) {
  const th = new Float64Array(NTH); for (let i = 0; i < NTH; i++) th[i] = (Math.PI * i) / (NTH - 1);
  const r = mie(m, x, Array.from(th));
  const s1r = new Float64Array(NTH), s1i = new Float64Array(NTH), s2r = new Float64Array(NTH), s2i = new Float64Array(NTH);
  for (let i = 0; i < NTH; i++) { s1r[i] = r.S1[i].re; s1i[i] = r.S1[i].im; s2r[i] = r.S2[i].re; s2i[i] = r.S2[i].im; }
  return { s1r, s1i, s2r, s2i, qsca: r.qsca, qext: r.qext };
}
function fresnelTable(stack, lambda) {
  const n = 101, rs = [], rp = [];
  for (let i = 0; i < n; i++) { const rho = Math.min(0.999, i / (n - 1)), th = Math.asin(rho); rs.push(reflect(stack, lambda, th, 's').r); rp.push(reflect(stack, lambda, th, 'p').r); }
  const at = (tab, rho) => { const u = Math.min(0.999, rho) * (n - 1), k = Math.min(n - 2, Math.floor(u)), t = u - k; return [tab[k].re + t * (tab[k + 1].re - tab[k].re), tab[k].im + t * (tab[k + 1].im - tab[k].im)]; };
  return { s: (rho) => at(rs, rho), p: (rho) => at(rp, rho) };
}

/** Prepare a particle of diameter d [nm], material `mat`, at (xp, yp) on stack `stack` for wavelength λ. */
export function particlePrep({ d, mat, xp, yp, stack, lambda }) {
  const m = index(mat, lambda);
  return { tab: mieTable({ re: m.re, im: m.im }, (Math.PI * d) / lambda), fr: fresnelTable(stack, lambda), a: d / 2, xp, yp, lambda, k: (2 * Math.PI) / lambda };
}

// complex 3-vectors as [xr, xi, yr, yi, zr, zi]
function fresnelVec(E, sx, sy, cosT, fr, out) {
  // reflect a field travelling towards the substrate with transverse direction (sx, sy): r_s on the
  // s component, r_p on the p component, tangential-field (admittance) convention (§5.3)
  const st = Math.hypot(sx, sy);
  let tx = 1, ty = 0; if (st > 1e-9) { tx = sx / st; ty = sy / st; }
  const es = [-ty, tx, 0], pin = [cosT * tx, cosT * ty, st], pout = [cosT * tx, cosT * ty, -st];
  const [rsr, rsi] = fr.s(st), [rpr, rpi] = fr.p(st);
  const Esr = E[0] * es[0] + E[2] * es[1], Esi = E[1] * es[0] + E[3] * es[1];
  const Epr = E[0] * pin[0] + E[2] * pin[1] + E[4] * pin[2], Epi = E[1] * pin[0] + E[3] * pin[1] + E[5] * pin[2];
  const ar = rsr * Esr - rsi * Esi, ai = rsr * Esi + rsi * Esr, br = rpr * Epr - rpi * Epi, bi = rpr * Epi + rpi * Epr;
  out[0] = ar * es[0] + br * pout[0]; out[1] = ai * es[0] + bi * pout[0];
  out[2] = ar * es[1] + br * pout[1]; out[3] = ai * es[1] + bi * pout[1];
  out[4] = br * pout[2]; out[5] = bi * pout[2];
  return out;
}
function scatter(E, ki, ks, tab, out) {
  // Bohren–Huffman basis: e⊥ = ki × ks / |·|, e∥ = e⊥ × k; E_s = S₂ E∥ e∥s + S₁ E⊥ e⊥
  let cx = ki[1] * ks[2] - ki[2] * ks[1], cy = ki[2] * ks[0] - ki[0] * ks[2], cz = ki[0] * ks[1] - ki[1] * ks[0];
  let nn = Math.hypot(cx, cy, cz);
  if (nn < 1e-9) { // forward/backward: any direction perpendicular to ki
    cx = 0; cy = -ki[2]; cz = ki[1]; nn = Math.hypot(cx, cy, cz);
    if (nn < 1e-9) { cx = ki[2]; cy = 0; cz = -ki[0]; nn = Math.hypot(cx, cy, cz); }
  }
  cx /= nn; cy /= nn; cz /= nn;
  const pi = [cy * ki[2] - cz * ki[1], cz * ki[0] - cx * ki[2], cx * ki[1] - cy * ki[0]];
  const ps = [cy * ks[2] - cz * ks[1], cz * ks[0] - cx * ks[2], cx * ks[1] - cy * ks[0]];
  const cosT = Math.max(-1, Math.min(1, ki[0] * ks[0] + ki[1] * ks[1] + ki[2] * ks[2]));
  const u = (Math.acos(cosT) / Math.PI) * (NTH - 1), j = Math.min(NTH - 2, Math.floor(u)), t = u - j;
  const s1r = tab.s1r[j] + t * (tab.s1r[j + 1] - tab.s1r[j]), s1i = tab.s1i[j] + t * (tab.s1i[j + 1] - tab.s1i[j]);
  const s2r = tab.s2r[j] + t * (tab.s2r[j + 1] - tab.s2r[j]), s2i = tab.s2i[j] + t * (tab.s2i[j + 1] - tab.s2i[j]);
  const Epr = E[0] * pi[0] + E[2] * pi[1] + E[4] * pi[2], Epi = E[1] * pi[0] + E[3] * pi[1] + E[5] * pi[2];
  const Eor = E[0] * cx + E[2] * cy + E[4] * cz, Eoi = E[1] * cx + E[3] * cy + E[5] * cz;
  const ar = s2r * Epr - s2i * Epi, ai = s2r * Epi + s2i * Epr, br = s1r * Eor - s1i * Eoi, bi = s1r * Eoi + s1i * Eor;
  out[0] = ar * ps[0] + br * cx; out[1] = ai * ps[0] + bi * cx;
  out[2] = ar * ps[1] + br * cy; out[3] = ai * ps[1] + bi * cy;
  out[4] = ar * ps[2] + br * cz; out[5] = ai * ps[2] + bi * cz;
  return out;
}

/**
 * Upward scattered far-field amplitude (Jones x, y components) of the particle for illumination
 * direction (sx, sy) and collection direction (qx, qy), for unit x and y input fields.
 * Paths (first order, §5.3): A direct → particle → up; B substrate → particle → up;
 * C particle → substrate → up; D substrate → particle → substrate → up.
 * Returns [xx, yx, xy, yy] complex as 8 numbers: output component (first) for input (second).
 */
const _t = { E: new Float64Array(6), Er: new Float64Array(6), s1: new Float64Array(6), s2: new Float64Array(6), acc: new Float64Array(6) };
export function particleAmplitude(pp, sx, sy, qx, qy, out) {
  const ci = Math.sqrt(Math.max(0, 1 - sx * sx - sy * sy)), co = Math.sqrt(Math.max(0, 1 - qx * qx - qy * qy));
  const kiD = [sx, sy, -ci], kiU = [sx, sy, ci], ksU = [qx, qy, co], ksD = [qx, qy, -co];
  const ka = pp.k * pp.a;
  const ph = [[-ka * (ci + co)], [ka * (ci - co)], [ka * (co - ci)], [ka * (ci + co)]];
  for (let inp = 0; inp < 2; inp++) {
    const E = _t.E; E.fill(0);
    if (inp === 0) { E[0] = 1; E[4] = ci > 1e-9 ? sx / ci : 0; } else { E[2] = 1; E[4] = ci > 1e-9 ? sy / ci : 0; }
    const Er = fresnelVec(E, sx, sy, ci, pp.fr, _t.Er);
    const acc = _t.acc; acc.fill(0);
    const add = (v, phase) => { const c = Math.cos(phase), s = Math.sin(phase); for (let q = 0; q < 6; q += 2) { acc[q] += v[q] * c - v[q + 1] * s; acc[q + 1] += v[q] * s + v[q + 1] * c; } };
    add(scatter(E, kiD, ksU, pp.tab, _t.s1), ph[0][0]);
    add(scatter(Er, kiU, ksU, pp.tab, _t.s1), ph[1][0]);
    add(fresnelVec(scatter(E, kiD, ksD, pp.tab, _t.s1), qx, qy, co, pp.fr, _t.s2), ph[2][0]);
    add(fresnelVec(scatter(Er, kiU, ksD, pp.tab, _t.s1), qx, qy, co, pp.fr, _t.s2), ph[3][0]);
    out[inp * 4] = acc[0]; out[inp * 4 + 1] = acc[1]; out[inp * 4 + 2] = acc[2]; out[inp * 4 + 3] = acc[3];
  }
  return out; // [x←x re, im, y←x re, im, x←y re, im, y←y re, im]
}

/** Materials at λ needed by the stacks. */
export function stackIndices(lambda) {
  const g = (m) => { const v = index(m, lambda); return { re: v.re, im: v.im }; };
  return { Si: g('Si'), SiO2: g('SiO2'), Cu: g('Cu'), W: g('W') };
}

// ------------------------------------------------------------------------------------------------

/**
 * Simulate the noiseless images of all dies.
 * p: { source:'broadband'|'laser', lambdaC, dLambda, lambda, NA, mode:'BF'|'DF'|'OS', polariser
 *      (deg|null), waveplate {type:'none'|'quarter'|'half', angle}, analyser (deg|null), focus [nm],
 *      pattern:'lines'|'contacts'|'none', pitch, film, filmSigma, ler, reference:'single'|'double'|
 *      'median', nRef, defect {type, size, material, area, die:'test'|'ref'}, seed }
 * opts: { N (grid, default 128), full (band + source counts) }
 * @returns { g, ill, band, nSrc, dies: Float64Array[] (intensity on the grid), clean: the defect die
 *   imaged without its defect (or null), site, filmT[], subLambda[] }
 */
export function simulate(p, { N = 128, full = true } = {}) {
  const ill = illumination(p.mode, p.NA);
  const band = wavelengths(p, full);
  const g = layout(p.pitch, band.lo, ill.NAc, ill.NAill, N);
  const site = defectSite(g, p);
  const nDies = p.reference === 'median' ? 1 + p.nRef : 3;
  const defDie = p.defect && p.defect.die === 'ref' ? 0 : 1;
  const dies = [];
  for (let k = 0; k < nDies; k++) dies.push(buildDie(g, p, k, k === defDie ? site : null));
  // Defect-free copy of the defect die (same film and LER realisation): the noiseless defect
  // signal ΔS of E16 is the difference between the two, free of die-to-die wafer noise.
  if (site) dies.push(buildDie(g, p, defDie, null));
  const fLoc = p.pattern === 'lines' ? dies.map((d) => localFill(g, d.covCu)) : dies.map(() => null);
  const dirs = sourceDirections(ill, N_SRC[ill.mode][full ? 0 : 1]);
  const states = polStates(p), outs = outputs(p);
  const n2 = N * N, I = dies.map(() => new Float64Array(n2));
  const Gr = new Float64Array(n2), Gi = new Float64Array(n2);
  const subFlags = [];
  let nSrcUsed = 0;
  // weight of the isotropic fast path: Σ_states w Σ_outputs |u·E|²
  let isoW = 0;
  for (const st of states) for (const [ux, uy] of outs) {
    const re = ux * st.E[0].re + uy * st.E[1].re, im = ux * st.E[0].im + uy * st.E[1].im;
    isoW += st.w * (re * re + im * im);
  }
  band.lambdas.forEach((lambda, li) => {
    const wl = band.weights[li], n = stackIndices(lambda);
    const sub = p.pattern === 'lines' && p.pitch < lambda / (1 + ill.NAill);
    subFlags.push(sub);
    const pup = pupil(lambda, g.L, N, ill.NAc, p.focus || 0);
    const src = snapSources(dirs, lambda, g.L, ill.NAc, ill.mode);
    nSrcUsed = Math.max(nSrcUsed, src.length);
    dies.forEach((die, k) => {
      const maps = objectMaps(g, die, n, lambda, sub, fLoc[k]);
      const sep = (arr) => { const re = new Float64Array(n2), im = new Float64Array(n2); for (let q = 0; q < n2; q++) { re[q] = arr[2 * q]; im[q] = arr[2 * q + 1]; } fft2(re, im, N); return [re, im]; };
      const [Oxr, Oxi] = sep(maps.ox), [Oyr, Oyi] = maps.iso ? [Oxr, Oxi] : sep(maps.oy);
      let pp = null;
      if (die.hasParticle) {
        const s = die.site;
        pp = particlePrep({ d: s.d ?? p.defect.size, mat: p.defect.material, xp: s.x, yp: s.y, stack: stackAt(g, die, n, s.x, s.y), lambda });
      }
      const pre = (lambda * lambda) / (2 * Math.PI) / (g.delta * g.delta); // −λ²/(2π cos θ)/Δ², sign applied below
      const amp = new Float64Array(8);
      for (const s of src) {
        const w = wl * s.w;
        // particle matrices for this source at every pupil point
        let PM = null;
        if (pp) {
          PM = new Float64Array(pup.idx.length * 8);
          for (let t = 0; t < pup.idx.length; t++) {
            particleAmplitude(pp, s.sx, s.sy, pup.qx[t], pup.qy[t], amp);
            const c = -pre / pup.co[t];
            const arg = (-2 * Math.PI * ((pup.qx[t] - s.sx) * pp.xp + (pup.qy[t] - s.sy) * pp.yp)) / lambda;
            const tr = Math.cos(arg), ti = Math.sin(arg);
            for (let q = 0; q < 8; q += 2) { PM[t * 8 + q] = c * (amp[q] * tr - amp[q + 1] * ti); PM[t * 8 + q + 1] = c * (amp[q] * ti + amp[q + 1] * tr); }
          }
        }
        const fill = (cxr, cxi, cyr, cyi, Ex, Ey, ux, uy) => {
          Gr.fill(0); Gi.fill(0);
          for (let t = 0; t < pup.idx.length; t++) {
            const kx = (((pup.kx[t] - s.kx) % N) + N) % N, ky = (((pup.ky[t] - s.ky) % N) + N) % N, o = ky * N + kx;
            let vr = cxr * Oxr[o] - cxi * Oxi[o] + cyr * Oyr[o] - cyi * Oyi[o];
            let vi = cxr * Oxi[o] + cxi * Oxr[o] + cyr * Oyi[o] + cyi * Oyr[o];
            if (PM) {
              // output = u · (M · E): M columns are the responses to x and y inputs
              const b = t * 8;
              const mxr = Ex.re * PM[b] - Ex.im * PM[b + 1] + Ey.re * PM[b + 4] - Ey.im * PM[b + 5];
              const mxi = Ex.re * PM[b + 1] + Ex.im * PM[b] + Ey.re * PM[b + 5] + Ey.im * PM[b + 4];
              const myr = Ex.re * PM[b + 2] - Ex.im * PM[b + 3] + Ey.re * PM[b + 6] - Ey.im * PM[b + 7];
              const myi = Ex.re * PM[b + 3] + Ex.im * PM[b + 2] + Ey.re * PM[b + 7] + Ey.im * PM[b + 6];
              vr += ux * mxr + uy * myr; vi += ux * mxi + uy * myi;
            }
            const q = pup.idx[t], pr = pup.phr[t], pi = pup.phi[t];
            Gr[q] = vr * pr - vi * pi; Gi[q] = vr * pi + vi * pr;
          }
          fft2(Gr, Gi, N, true);
        };
        if (!pp && maps.iso) {
          fill(1, 0, 0, 0);
          const Ik = I[k], ww = w * isoW;
          for (let q = 0; q < n2; q++) Ik[q] += ww * (Gr[q] * Gr[q] + Gi[q] * Gi[q]);
          continue;
        }
        for (const st of states) for (const [ux, uy] of outs) {
          const cxr = ux * st.E[0].re, cxi = ux * st.E[0].im, cyr = uy * st.E[1].re, cyi = uy * st.E[1].im;
          if (!pp && cxr === 0 && cxi === 0 && cyr === 0 && cyi === 0) continue;
          fill(cxr, cxi, cyr, cyi, st.E[0], st.E[1], ux, uy);
          const Ik = I[k], ww = w * st.w;
          for (let q = 0; q < n2; q++) Ik[q] += ww * (Gr[q] * Gr[q] + Gi[q] * Gi[q]);
        }
      }
    });
  });
  const clean = site ? I.pop() : null;
  return { g, ill, band, nSrc: nSrcUsed, dies: I, clean, site, filmT: dies.slice(0, nDies).map((d) => d.t), subLambda: subFlags, defDie, nDies };
}

// ------------------------------------------------------------------------------------------------

/**
 * Detector sampling: apply the pixel box transfer function sinc(π f_x p) sinc(π f_y p) to the
 * band-limited grid intensity, then sample at pixel centres by bilinear interpolation (the grid
 * samples the intensity at twice its Nyquist rate). At most maxPx pixels per side; larger fields are
 * cropped around (cx, cy). Returns { img: Float64Array, W, p, x0, y0 } (x0, y0: nm of the first pixel edge).
 */
export function toPixels(Ig, g, p, { maxPx = 128, cx = g.L / 2, cy = g.L / 2 } = {}) {
  const { N, L, delta } = g, n2 = N * N;
  const re = Float64Array.from(Ig), im = new Float64Array(n2);
  fft2(re, im, N);
  const sinc = (u) => (Math.abs(u) < 1e-12 ? 1 : Math.sin(u) / u);
  for (let j = 0; j < N; j++) {
    const fy = (j < N / 2 ? j : j - N) / L, sy = sinc(Math.PI * fy * p);
    for (let i = 0; i < N; i++) {
      const fx = (i < N / 2 ? i : i - N) / L, s = sinc(Math.PI * fx * p) * sy, q = j * N + i;
      re[q] *= s; im[q] *= s;
    }
  }
  fft2(re, im, N, true);
  let W = Math.floor(L / p), x0 = 0, y0 = 0;
  const cropped = W > maxPx;
  if (cropped) {
    W = maxPx;
    x0 = Math.min(L - W * p, Math.max(0, cx - (W * p) / 2));
    y0 = Math.min(L - W * p, Math.max(0, cy - (W * p) / 2));
  } else { x0 = (L - W * p) / 2; y0 = x0; }
  const img = new Float64Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const x = (x0 + (i + 0.5) * p) / delta - 0.5, y = (y0 + (j + 0.5) * p) / delta - 0.5;
    const ix = Math.floor(x), iy = Math.floor(y), tx = x - ix, ty = y - iy;
    const a = (u, v) => re[(((v % N) + N) % N) * N + (((u % N) + N) % N)];
    img[j * W + i] = (1 - ty) * ((1 - tx) * a(ix, iy) + tx * a(ix + 1, iy)) + ty * ((1 - tx) * a(ix, iy + 1) + tx * a(ix + 1, iy + 1));
  }
  return { img, W, p, x0, y0, cropped };
}

/** Care-area id of the guard band excluded from detection. */
export const GUARD = 2;
/**
 * Pixel masks: care areas (0 array, 1 logic, GUARD = 2 excluded) and the defect footprint dilated
 * by `dil` [nm]. The guard band (one dilation radius) covers the array/logic boundary, where
 * mixed-area pixels differ die to die, and the seam of the periodic simulation window at x = 0, L,
 * which is a numerical artefact.
 */
export function pixelMasks(pix, g, site, dil, pattern) {
  const { W, p, x0, y0 } = pix, areas = new Uint8Array(W * W), fp = new Uint8Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) * p, y = y0 + (j + 0.5) * p, q = j * W + i;
    areas[q] = pattern !== 'none' && x >= g.L / 2 ? 1 : 0;
    if (pattern !== 'none' && (Math.abs(x - g.L / 2) < dil || x < dil || x > g.L - dil)) areas[q] = GUARD;
    if (!site) continue;
    for (const sh of site.shapes) {
      if (sh.circle) { const [cx, cy, r] = sh.circle; if (Math.hypot(x - cx, y - cy) <= r + dil) fp[q] = 1; }
      if (sh.rect) { const [a, b, c, d] = sh.rect; if (x >= a - dil && x <= b + dil && y >= c - dil && y <= d + dil) fp[q] = 1; }
    }
  }
  return { areas, footprint: fp };
}

// ------------------------------------------------------------------------------------------------

/**
 * Peak signal of an isolated particle on a uniform stack (no pattern), evaluated directly at the
 * particle position: the image field there is
 *   u = P(s)·(u·E)·r_bg + ∫ P(f) A_p(f; s) d²f   (the translation phases cancel),
 * integrated on a polar pupil grid, independent of the FFT window (used by plots P1, P2 and as a
 * cross-check of the full image). Returns { withP, without, signal: withP − without, relative }.
 */
export function particleSignal(p, { d, lambda, NA, mode, material, focus = 0, nr = 20, nphi = 40, nSrc } = {}) {
  const ill = illumination(mode ?? p.mode, NA ?? p.NA), lam = lambda ?? (p.source === 'laser' ? p.lambda : p.lambdaC);
  const n = stackIndices(lam), stack = stacks(n, Math.max(0, p.film)).space;
  const rbg = reflect(stack, lam, 0, 's').r;
  const pp = particlePrep({ d, mat: material ?? p.defect.material, xp: 0, yp: 0, stack, lambda: lam });
  const k = (2 * Math.PI) / lam, states = polStates(p), outs = outputs(p);
  const dirs = sourceDirections(ill, nSrc ?? N_SRC[ill.mode][0]);
  const amp = new Float64Array(8);
  let Iw = 0, I0 = 0;
  for (const s of dirs) {
    const sr = Math.hypot(s.sx, s.sy), inP = sr <= ill.NAc;
    const csp = Math.sqrt(1 - sr * sr), php = k * focus * (csp - 1);
    // ∫ P A d²f for x and y inputs: d²f = ρ dρ dφ / λ²
    const M = new Float64Array(8);
    for (let a = 0; a < nr; a++) {
      const rho = ((a + 0.5) / nr) * ill.NAc, drho = ill.NAc / nr;
      const co = Math.sqrt(1 - rho * rho), ph = k * focus * (co - 1);
      for (let b = 0; b < nphi; b++) {
        const phi = ((b + 0.5) / nphi) * 2 * Math.PI, qx = rho * Math.cos(phi), qy = rho * Math.sin(phi);
        particleAmplitude(pp, s.sx, s.sy, qx, qy, amp);
        const c = (-(lam * lam) / (2 * Math.PI * co)) * (rho * drho * ((2 * Math.PI) / nphi)) / (lam * lam);
        const cr = c * Math.cos(ph), ci = c * Math.sin(ph);
        for (let q = 0; q < 8; q += 2) { M[q] += amp[q] * cr - amp[q + 1] * ci; M[q + 1] += amp[q] * ci + amp[q + 1] * cr; }
      }
    }
    for (const st of states) for (const [ux, uy] of outs) {
      const E = st.E;
      const bgr = inP ? (ux * E[0].re + uy * E[1].re) * rbg.re - (ux * E[0].im + uy * E[1].im) * rbg.im : 0;
      const bgi = inP ? (ux * E[0].re + uy * E[1].re) * rbg.im + (ux * E[0].im + uy * E[1].im) * rbg.re : 0;
      const pc = Math.cos(php), ps = Math.sin(php);
      const br = bgr * pc - bgi * ps, bi = bgr * ps + bgi * pc;
      const mxr = E[0].re * M[0] - E[0].im * M[1] + E[1].re * M[4] - E[1].im * M[5];
      const mxi = E[0].re * M[1] + E[0].im * M[0] + E[1].re * M[5] + E[1].im * M[4];
      const myr = E[0].re * M[2] - E[0].im * M[3] + E[1].re * M[6] - E[1].im * M[7];
      const myi = E[0].re * M[3] + E[0].im * M[2] + E[1].re * M[7] + E[1].im * M[6];
      const pr = ux * mxr + uy * myr, pi = ux * mxi + uy * myi;
      Iw += s.w * st.w * ((br + pr) ** 2 + (bi + pi) ** 2);
      I0 += s.w * st.w * (br * br + bi * bi);
    }
  }
  return { withP: Iw, without: I0, signal: Iw - I0, relative: I0 > 0 ? (Iw - I0) / I0 : Infinity, qsca: pp.tab.qsca };
}
