// Procedural patterned dies for the virtual inspector (spec §4.1, decisions D4, D5). Pure functions.
//
// Geometry is built once per die (independent of wavelength) as area-coverage maps on the
// simulation grid; the thin-mask complex reflectance map is then formed per wavelength from the
// transfer-matrix reflectance of the film stack under each material (D4: flat, topography ignored).
//
// Coordinates: x across the die window, y along it, both in nm, origin at the window corner.
// Grid: N × N samples of spacing Δ = L/N, row-major index j·N + i. Lines run along y.
// The left half (x < L/2) is the "array" care area, the right half the "logic" care area.
import { rng, gauss } from './noise.js';
import { reflect } from './tmm.js';
import { effectiveMedium, epsFromN } from './jones.js';

/** Damascene layer thickness [nm] (Cu lines / W contacts in SiO₂, flat after CMP). Illustrative. */
export const DAMASCENE = 60;
/** Depth removed by a scratch from the top of the damascene layer [nm]. Illustrative. */
export const SCRATCH_DEPTH = 20;
/** Line-edge roughness correlation length [nm] (spec §4.1, illustrative). */
export const LER_XI = 25;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Simulation grid for a die window.
 * Δ_max = λ_min / [4 (NA_c + NA_ill)] samples the image intensity (band limit (NA_c + NA_ill)/λ)
 * at twice the Nyquist rate and keeps every object frequency that can reach the pupil far from the
 * grid's Nyquist frequency. L is the largest whole number of pattern periods with L/N ≤ Δ_max, so
 * the pattern is exactly periodic in the window.
 * @returns {{N, L, delta, pitch, m, ss}} ss = supersampling factor used for curved shapes.
 */
export function layout(pitch, lambdaMin, NAc, NAill, N = 128) {
  const dmax = lambdaMin / (4 * (NAc + NAill));
  const m = Math.max(4, Math.floor((N * dmax) / pitch));
  const L = m * pitch, delta = L / N;
  const ss = clamp(Math.ceil((8 * delta) / pitch), 2, 12);
  return { N, L, delta, pitch, m, ss };
}

/** Exact area of overlap of an axis-aligned rectangle with each grid cell, added (× sign) to cov. */
function addRect(cov, g, x0, x1, y0, y1, sign = 1, xMax = Infinity) {
  const { N, delta: d } = g;
  x1 = Math.min(x1, xMax);
  if (x1 <= x0 || y1 <= y0) return;
  const i0 = Math.max(0, Math.floor(x0 / d)), i1 = Math.min(N - 1, Math.floor((x1 - 1e-9) / d));
  const j0 = Math.max(0, Math.floor(y0 / d)), j1 = Math.min(N - 1, Math.floor((y1 - 1e-9) / d));
  for (let j = j0; j <= j1; j++) {
    const oy = Math.min(y1, (j + 1) * d) - Math.max(y0, j * d);
    if (oy <= 0) continue;
    for (let i = i0; i <= i1; i++) {
      const ox = Math.min(x1, (i + 1) * d) - Math.max(x0, i * d);
      if (ox > 0) cov[j * N + i] += (sign * ox * oy) / (d * d);
    }
  }
}

/** Periodic Gaussian-correlated random sequence of length n, rms σ, correlation length ξ (in samples). */
function correlated(n, sigma, xi, rand) {
  const out = new Float64Array(n);
  if (sigma <= 0) return out;
  const s = Math.max(0.5, xi / Math.SQRT2); // kernel width giving correlation length xi
  const h = Math.ceil(3 * s), ker = [];
  let k2 = 0;
  for (let k = -h; k <= h; k++) { const v = Math.exp(-(k * k) / (2 * s * s)); ker.push(v); k2 += v * v; }
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = gauss(rand);
  const scale = sigma / Math.sqrt(k2);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -h; k <= h; k++) acc += ker[k + h] * w[(i + k + n * 8) % n];
    out[i] = acc * scale;
  }
  return out;
}

/** Deterministic pseudo-random logic layout in the right half: rectangles of Cu on a pitch grid. */
function logicRects(g) {
  const { L, pitch } = g, rand = rng(7), rects = [], w = pitch / 2;
  const cols = Math.floor(L / 2 / pitch), rows = Math.floor(L / pitch);
  const used = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (used[r * cols + c] || rand() < 0.35) continue;
    const horiz = rand() < 0.55, len = 1 + Math.floor(rand() * 4);
    const x0 = L / 2 + c * pitch + pitch / 4, y0 = r * pitch + pitch / 4;
    if (horiz) {
      let n = 0; while (n < len && c + n < cols && !used[r * cols + c + n]) { used[r * cols + c + n] = 1; n++; }
      rects.push([x0, x0 + (n - 1) * pitch + w, y0, y0 + w]);
    } else {
      let n = 0; while (n < len && r + n < rows && !used[(r + n) * cols + c]) { used[(r + n) * cols + c] = 1; n++; }
      rects.push([x0, x0 + w, y0, y0 + (n - 1) * pitch + w]);
    }
  }
  return rects;
}

/**
 * Defect placement (nm) for the current layout. Returns { x, y, shapes } where shapes describe the
 * footprint used for capture classification: {circle: [x, y, r]} or {rect: [x0, x1, y0, y1]}.
 */
export function defectSite(g, p) {
  const { L, pitch } = g, d = p.defect;
  if (!d || d.type === 'none') return null;
  const inLogic = d.area === 'logic' && (d.type === 'particle' || d.type === 'scratch') && p.pattern !== 'none';
  if (d.type === 'particle') {
    // array: centre of a space (lines) or between contacts; logic: fixed spot; bare film: centre
    const x = p.pattern === 'none' ? L / 2 : inLogic ? 0.75 * L : Math.round(L / 4 / pitch) * pitch;
    const y = Math.round(L / 2 / pitch) * pitch + (p.pattern === 'contacts' ? 0 : 0);
    return { type: 'particle', x, y, area: inLogic ? 1 : 0, shapes: [{ circle: [x, y, d.size / 2] }] };
  }
  if (d.type === 'scratch') {
    const w = clamp(d.size, 20, 300), y = L / 2, x0 = inLogic ? 0.55 * L : 0.05 * L, x1 = inLogic ? 0.95 * L : 0.45 * L;
    return { type: 'scratch', x: (x0 + x1) / 2, y, area: inLogic ? 1 : 0, rect: [x0, x1, y - w / 2, y + w / 2], shapes: [{ rect: [x0, x1, y - w / 2, y + w / 2] }] };
  }
  // bridge / missing contact (open line) always in the array area
  const k = Math.round(L / 4 / pitch), y = Math.round(L / 2 / pitch) * pitch;
  if (d.type === 'bridge') {
    const w = clamp(d.size, 10, 500);
    if (p.pattern === 'contacts') { // W bridge joining contact k−1 and contact k along x
      const xa = (k - 0.5) * pitch, xb = (k + 0.5) * pitch, yc = (Math.round(L / 2 / pitch) + 0.5) * pitch;
      const r = [xa, xb, yc - w / 2, yc + w / 2];
      return { type: 'bridge', x: k * pitch, y: yc, area: 0, rect: r, mat: 'W', shapes: [{ rect: r }] };
    }
    // Cu bridge across the space centred at x = k·pitch, overlapping both neighbouring lines
    const r = [k * pitch - pitch / 4 - 2, k * pitch + pitch / 4 + 2, y - w / 2, y + w / 2];
    return { type: 'bridge', x: k * pitch, y, area: 0, rect: r, mat: 'Cu', shapes: [{ rect: r }] };
  }
  if (d.type === 'missing') {
    if (p.pattern === 'contacts') {
      const ci = k, cj = Math.round(L / 2 / pitch);
      const x = (ci + 0.5) * pitch, yc = (cj + 0.5) * pitch;
      return { type: 'missing', x, y: yc, area: 0, contact: [ci, cj], shapes: [{ circle: [x, yc, pitch / 4] }] };
    }
    // lines: an open (gap) of length = size in the line centred at x = (k + 0.5)·pitch
    const len = clamp(d.size, 10, 500), x = (k + 0.5) * pitch;
    const r = [x - pitch / 4 - 2, x + pitch / 4 + 2, y - len / 2, y + len / 2];
    return { type: 'missing', x, y, area: 0, rect: r, shapes: [{ rect: r }] };
  }
  return null;
}

/**
 * Geometry of one die (wavelength independent).
 * p: { pattern: 'lines'|'contacts'|'none', pitch, ler [nm rms], film [nm], filmSigma [nm], seed }
 * dieIndex selects the independent film-thickness and LER realisations; site is the defect to
 * insert in this die (or null).
 * @returns {{ covCu, covW, scr, t, site, hasParticle }}
 */
export function buildDie(g, p, dieIndex, site) {
  const { N, L, delta: d, pitch, ss } = g, n2 = N * N;
  const covCu = new Float64Array(n2), covW = new Float64Array(n2), scr = new Float64Array(n2);
  const rand = rng((p.seed || 1) * 1000 + dieIndex * 17 + 3);
  const t = Math.max(0, p.film + (p.filmSigma || 0) * gauss(rand)); // per-die film thickness δ ~ N(0, σ_t)
  const ler = p.ler || 0, half = L / 2;
  if (p.pattern === 'lines') {
    // Exact x-coverage of each line, sampled in y at ss rows per grid row; edges carry independent
    // Gaussian-correlated LER (rms σ, correlation length LER_XI).
    const rows = N * ss, dy = d / ss, nLines = Math.floor(half / pitch);
    const edges = [];
    for (let k = 0; k < nLines; k++) edges.push([correlated(rows, ler, LER_XI / dy, rand), correlated(rows, ler, LER_XI / dy, rand)]);
    for (let r = 0; r < rows; r++) {
      const j = Math.floor(r / ss);
      for (let k = 0; k < nLines; k++) {
        const xl = (k + 0.25) * pitch + edges[k][0][r], xr = (k + 0.75) * pitch + edges[k][1][r];
        const a = Math.max(0, xl), b = Math.min(half, xr);
        if (b <= a) continue;
        const i0 = Math.floor(a / d), i1 = Math.min(N - 1, Math.floor((b - 1e-9) / d));
        for (let i = i0; i <= i1; i++) {
          const o = Math.min(b, (i + 1) * d) - Math.max(a, i * d);
          if (o > 0) covCu[j * N + i] += o / d / ss;
        }
      }
    }
  } else if (p.pattern === 'contacts') {
    // W contacts on a square lattice, diameter pitch/2, radius jittered per contact by N(0, σ_LER)
    const nc = Math.floor(half / pitch), nr = Math.floor(L / pitch), rad = new Float64Array(nc * nr);
    for (let q = 0; q < rad.length; q++) rad[q] = Math.max(0, pitch / 4 + ler * gauss(rand));
    if (site && site.type === 'missing' && site.contact) rad[site.contact[1] * nc + site.contact[0]] = 0;
    const iMax = Math.min(N, Math.ceil(half / d));
    for (let j = 0; j < N; j++) for (let i = 0; i < iMax; i++) {
      let hit = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const x = (i + (sx + 0.5) / ss) * d, y = (j + (sy + 0.5) / ss) * d;
        if (x >= half) continue;
        const ci = Math.floor(x / pitch), cj = Math.floor(y / pitch);
        if (ci >= nc || cj >= nr) continue;
        const dx = x - (ci + 0.5) * pitch, dyy = y - (cj + 0.5) * pitch, rr = rad[cj * nc + ci];
        if (dx * dx + dyy * dyy <= rr * rr) hit++;
      }
      covW[j * N + i] = hit / (ss * ss);
    }
  }
  if (p.pattern !== 'none') {
    // logic half: same layout in every die, each rectangle edge jittered by N(0, σ_LER) per die
    for (const [x0, x1, y0, y1] of logicRects(g)) {
      addRect(covCu, g, x0 + ler * gauss(rand), x1 + ler * gauss(rand), y0 + ler * gauss(rand), y1 + ler * gauss(rand));
    }
  }
  // defects that change the pattern
  if (site && site.type === 'bridge') addRect(site.mat === 'W' ? covW : covCu, g, ...site.rect);
  if (site && site.type === 'missing' && site.rect) addRect(covCu, g, ...site.rect, -1);
  if (site && site.type === 'scratch') addRect(scr, g, ...site.rect);
  for (let q = 0; q < n2; q++) {
    covCu[q] = clamp(covCu[q], 0, 1); covW[q] = clamp(covW[q], 0, 1 - covCu[q]); scr[q] = clamp(scr[q], 0, 1);
  }
  return { covCu, covW, scr, t, site, hasParticle: !!(site && site.type === 'particle') };
}

/**
 * Local Cu fill fraction averaged over one pitch along x (array half only), used by the
 * zero-order effective-medium model of sub-wavelength lines (spec §5.6).
 */
export function localFill(g, covCu) {
  const { N, delta: d, pitch, L } = g, w = pitch / d, out = new Float64Array(N * N);
  const iMax = Math.min(N, Math.ceil(L / 2 / d));
  const cum = new Float64Array(N + 1);
  const F = (u) => { // integral of the row from 0 to u (in samples), periodic in the array half
    const uu = clamp(u, 0, iMax), k = Math.floor(uu);
    return cum[Math.min(k, iMax)] + (k < iMax ? (uu - k) * cum._row[k] : 0);
  };
  for (let j = 0; j < N; j++) {
    const row = covCu.subarray(j * N, j * N + N);
    cum._row = row;
    cum[0] = 0;
    for (let i = 0; i < iMax; i++) cum[i + 1] = cum[i] + row[i];
    for (let i = 0; i < iMax; i++) {
      const a = Math.max(0, i + 0.5 - w / 2), b = Math.min(iMax, i + 0.5 + w / 2);
      out[j * N + i] = b > a ? (F(b) - F(a)) / (b - a) : row[i];
    }
  }
  return out;
}

/** Normal-incidence reflection coefficient of a stack (complex {re, im}). */
const rN = (stack, lambda) => reflect(stack, lambda, 0, 's').r;

/**
 * Reflection coefficients of every material stack at wavelength λ for film thickness t.
 * n: { Si, SiO2, Cu, W } complex indices at λ. Returns stacks and coefficients, including the
 * scratched variants (damascene thinned by SCRATCH_DEPTH).
 */
export function stacks(n, t) {
  const mk = (top, dam) => (top ? { layers: [{ n: top, d: dam }, { n: n.SiO2, d: t }], substrate: n.Si } : { layers: [{ n: n.SiO2, d: dam + t }], substrate: n.Si });
  const dam = DAMASCENE, dams = DAMASCENE - SCRATCH_DEPTH;
  return { space: mk(null, dam), cu: mk(n.Cu, dam), w: mk(n.W, dam), spaceS: mk(null, dams), cuS: mk(n.Cu, dams), wS: mk(n.W, dams) };
}
export function stackSet(n, t, lambda) {
  const S = stacks(n, t);
  const r = {}; for (const k in S) r[k] = rN(S[k], lambda);
  return { S, r };
}

/**
 * Effective-medium reflection tables r_TE(f), r_TM(f) for the damascene line layer at fill f
 * (E parallel to the lines = TE = y; E perpendicular = TM = x), sampled at 33 fill values.
 */
export function effectiveTables(n, t, lambda, dam = DAMASCENE) {
  const e1 = epsFromN(n.Cu), e2 = epsFromN(n.SiO2), F = 33, te = [], tm = [];
  for (let q = 0; q < F; q++) {
    const f = q / (F - 1), em = effectiveMedium(e1, e2, f);
    const st = (nn) => ({ layers: [{ n: nn, d: dam }, { n: n.SiO2, d: t }], substrate: n.Si });
    te.push(rN(st(em.nTE), lambda)); tm.push(rN(st(em.nTM), lambda));
  }
  const at = (tab, f) => { const u = clamp(f, 0, 1) * (F - 1), k = Math.min(F - 2, Math.floor(u)), s = u - k; return { re: tab[k].re + s * (tab[k + 1].re - tab[k].re), im: tab[k].im + s * (tab[k + 1].im - tab[k].im) }; };
  return { te: (f) => at(te, f), tm: (f) => at(tm, f) };
}

/**
 * Thin-mask complex reflectance maps of a die at wavelength λ (decision D4).
 * Resolved regime: o = c_Cu r_Cu + c_W r_W + (1 − c_Cu − c_W) r_space, isotropic (o_x = o_y),
 * blended towards the scratched stacks by the scratch coverage.
 * Sub-wavelength lines (pitch < λ/(1 + NA_ill), no propagating diffraction orders, spec §5.6):
 * in the array half o_x = r_TM(f_loc), o_y = r_TE(f_loc) from the form-birefringent effective layer.
 * @returns {{ ox: Float64Array (re,im interleaved), oy: Float64Array|null, iso: boolean }}
 */
export function objectMaps(g, die, n, lambda, subLambda, fLoc) {
  const { N, L, delta: d } = g, n2 = N * N;
  const { r } = stackSet(n, die.t, lambda);
  const ox = new Float64Array(2 * n2);
  const oy = subLambda ? new Float64Array(2 * n2) : null;
  const eff = subLambda ? effectiveTables(n, die.t, lambda) : null;
  const effS = subLambda && die.site && die.site.type === 'scratch' ? effectiveTables(n, die.t, lambda, DAMASCENE - SCRATCH_DEPTH) : null;
  const iHalf = L / 2 / d;
  for (let q = 0; q < n2; q++) {
    const cu = die.covCu[q], w = die.covW[q], sp = 1 - cu - w, s = die.scr[q];
    let re = cu * r.cu.re + w * r.w.re + sp * r.space.re, im = cu * r.cu.im + w * r.w.im + sp * r.space.im;
    if (s > 0) {
      const re2 = cu * r.cuS.re + w * r.wS.re + sp * r.spaceS.re, im2 = cu * r.cuS.im + w * r.wS.im + sp * r.spaceS.im;
      re = (1 - s) * re + s * re2; im = (1 - s) * im + s * im2;
    }
    ox[2 * q] = re; ox[2 * q + 1] = im;
    if (oy) {
      const i = q % N;
      if (i + 0.5 < iHalf) {
        const f = fLoc[q];
        let a = eff.tm(f), b = eff.te(f);
        if (s > 0 && effS) { const a2 = effS.tm(f), b2 = effS.te(f); a = { re: (1 - s) * a.re + s * a2.re, im: (1 - s) * a.im + s * a2.im }; b = { re: (1 - s) * b.re + s * b2.re, im: (1 - s) * b.im + s * b2.im }; }
        ox[2 * q] = a.re; ox[2 * q + 1] = a.im; oy[2 * q] = b.re; oy[2 * q + 1] = b.im;
      } else { oy[2 * q] = re; oy[2 * q + 1] = im; }
    }
  }
  return { ox, oy, iso: !oy };
}

/** The stack directly under a point (used for the particle's substrate correction). */
export function stackAt(g, die, n, x, y) {
  const { N, delta: d } = g, q = Math.min(N - 1, Math.floor(y / d)) * N + Math.min(N - 1, Math.floor(x / d));
  const S = stacks(n, die.t);
  if (die.covCu[q] > 0.5) return S.cu;
  if (die.covW[q] > 0.5) return S.w;
  return S.space;
}
