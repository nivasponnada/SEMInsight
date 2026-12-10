// Twelve stages of the OptiInsight journey (spec §3). Every readout and plot calls the tested
// functions in src/optics/*; numbers that are not traceable to a spec equation are labelled
// illustrative. Vendor-neutral: no specification of any commercial inspector is stated.
import { fr, rt } from '../stages.js';
import { prepCanvas } from '../plots.js';
import {
  poissonYield, pupilRadius, coherenceFactor, rayleighR, dofExact, dofParaxial, strehl, chromaticShift,
  nyquistPixel, rayleighQsca, malus, noiseSigma, snr, throughput, purity, reviewsNeeded, bandSamples,
  fringeCycles, fringePeriod, WAFER_AREA_MM2, wienPeak } from './physics.js';
import { mie, sizeParameter } from './mie.js';
import { reflect } from './tmm.js';
import { polariser, linear, apply, intensity, effectiveMedium, epsFromN } from './jones.js';
import { index } from './materials.js';
import { madSigma, median } from './detect.js';
import { VIEW, LABELS, STATE } from './scene.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const g = (f) => clamp(f * 1.15);
const logf = (f, a, b) => 10 ** lerp(Math.log10(a), Math.log10(b), g(f));
const DEG = Math.PI / 180;
const fmt = (v, d = 0) => (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-2 && v !== 0) ? v.toExponential(d === 0 ? 1 : d) : v.toFixed(d));
const css = (c) => { const s = getComputedStyle(c); return { acc: s.getPropertyValue('--accent').trim() || '#8fe9ff', dim: s.getPropertyValue('--dim').trim() || '#a09a93', fg: s.getPropertyValue('--fg').trim() || '#f6f4f2', line: s.getPropertyValue('--line').trim() || '#45423f' }; };
const FONT = '10px "JetBrains Mono", monospace';
const view = (id) => ({ cam: VIEW?.[id], labels: LABELS?.[id] || [], s: STATE?.[id] || {} });

// Standard normal tail (Abramowitz & Stegun 7.1.26 for erfc), used for false-alarm rates.
function erfc(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x); return x >= 0 ? y : 2 - y; }
const tail2 = (k) => erfc(k / Math.SQRT2); // P(|z| > k)
const Phi = (x) => 0.5 * erfc(-x / Math.SQRT2);

// ---------------------------------------------------------------- shared physics helpers
const LAM = 266; // nm, default single line used in stage plots (generic laser line, spec §4.2)
/** SiO₂ film of thickness t [nm] on Si: normal-incidence reflectance (E11). */
const filmR = (t, lam) => reflect({ layers: [{ n: index('SiO2', lam), d: t }], substrate: index('Si', lam) }, lam, 0, 's').R;
/** Band-averaged film reflectance with the adaptive Gauss–Legendre rule (D7). */
function filmRBand(t, lc, dl, tMax = 300) {
  const { lambdas, weights } = bandSamples(lc, dl, { nfr: fringeCycles(1.5, tMax, dl, lc) });
  return lambdas.reduce((s, l, i) => s + weights[i] * filmR(t, l), 0);
}
/** Free-space Mie signals of a sphere (E9, E10): DF ∝ C_sca, BF ∝ |S(π)|/k (field amplitude). */
function particleSignals(d, lam, mat = 'SiO2') {
  const n = index(mat, lam), x = sizeParameter(d, lam);
  const r = mie(n, x, [Math.PI]);
  const k = (2 * Math.PI) / lam;
  return { x, qsca: r.qsca, csca: r.qsca * Math.PI * d * d / 4, bf: Math.hypot(r.S1[0].re, r.S1[0].im) / k };
}
const REF_D = 100;
const refSig = particleSignals(REF_D, LAM);

// Line/space grating TE/TM specular reflectance (Cu in SiO₂, f = 0.5), zero-order effective medium.
function gratingRs(lam) {
  const em = effectiveMedium(epsFromN(index('Cu', lam)), epsFromN(index('SiO2', lam)), 0.5);
  const R = (n) => reflect({ layers: [], substrate: n }, lam, 0, 's').R;
  return { te: R(em.nTE), tm: R(em.nTM) };
}

// ---------------------------------------------------------------- custom plots
function drawSource(canvas) {
  const { ctx, w, h } = prepCanvas(canvas); const c = css(canvas);
  const m = { l: 8, r: 8, t: 40, b: 30 }, X = (l) => m.l + ((l - 120) / (720 - 120)) * (w - m.l - m.r), H = h - m.b;
  ctx.font = FONT; ctx.textBaseline = 'alphabetic';
  // absorbing regions (cautious, approximate edges, spec §3), explained in a legend above the plot
  const zones = [[130, 'CaF₂ opaque below ~130 nm'], [170, 'fused silica opaque below ~160–180 nm'], [200, 'O₂ in air absorbs below ~200 nm']];
  zones.forEach(([b], i) => { ctx.fillStyle = c.line; ctx.globalAlpha = 0.3 + i * 0.15; ctx.fillRect(X(120), m.t, X(b) - X(120), H - m.t); });
  ctx.globalAlpha = 1; ctx.textAlign = 'left';
  zones.forEach(([, name], i) => { ctx.fillStyle = c.line; ctx.globalAlpha = 0.45 + i * 0.2; ctx.fillRect(m.l, 4 + i * 12, 9, 8); ctx.globalAlpha = 1; ctx.fillStyle = c.dim; ctx.fillText(name, m.l + 14, 11 + i * 12); });
  // illustrative broadband continuum (flat, D7)
  const bt = H - (H - m.t) * 0.42;
  ctx.fillStyle = c.acc; ctx.globalAlpha = 0.28; ctx.fillRect(X(200), bt, X(700) - X(200), H - bt); ctx.globalAlpha = 1;
  // generic laser lines, labelled at their tops
  ctx.strokeStyle = c.fg; ctx.lineWidth = 1.6; ctx.textAlign = 'center';
  for (const l of [193, 266, 355, 532]) { ctx.beginPath(); ctx.moveTo(X(l), H); ctx.lineTo(X(l), m.t + 14); ctx.stroke(); ctx.fillStyle = c.fg; ctx.fillText(String(l), X(l), m.t + 10); }
  const bl = 'broadband (illustrative, flat)', bw = ctx.measureText(bl).width;
  ctx.fillStyle = 'rgba(29,28,27,0.88)'; ctx.fillRect(X(470) - bw / 2 - 4, H - 17, bw + 8, 14);
  ctx.fillStyle = c.fg; ctx.fillText(bl, X(470), H - 6);
  // wavelength axis
  ctx.strokeStyle = c.dim; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(m.l, H + 0.5); ctx.lineTo(w - m.r, H + 0.5); ctx.stroke();
  ctx.fillStyle = c.dim;
  for (const l of [200, 300, 400, 500, 600, 700]) { ctx.beginPath(); ctx.moveTo(X(l), H); ctx.lineTo(X(l), H + 4); ctx.stroke(); ctx.fillText(String(l), X(l), H + 14); }
  ctx.fillText('wavelength [nm] · laser lines are generic', w / 2, h - 3);
}
function drawKohler(canvas, f) {
  const { ctx, w, h } = prepCanvas(canvas); const c = css(canvas);
  const y = h * 0.42, xs = [0.07, 0.23, 0.39, 0.56, 0.74, 0.92].map((v) => v * w);
  const names = ['source', 'collector', 'aperture stop', 'field stop', 'objective BFP', 'wafer'];
  const kind = ['A', '', 'A', 'F', 'A', 'F'];
  ctx.strokeStyle = c.line; ctx.beginPath(); ctx.moveTo(xs[0], y); ctx.lineTo(xs[5], y); ctx.stroke();
  const sig = lerp(0.2, 0.9, g(f));
  ctx.font = FONT; ctx.textAlign = 'center';
  xs.forEach((x, i) => {
    const hh = kind[i] === 'A' && i === 2 ? 28 * sig : 28;
    ctx.strokeStyle = kind[i] === 'A' ? c.acc : kind[i] === 'F' ? c.fg : c.dim; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y - hh); ctx.lineTo(x, y + hh); ctx.stroke();
    ctx.fillStyle = c.dim; ctx.fillText(names[i], x, i % 2 ? y + hh + 13 : y - 34 - 6);
  });
  ctx.textAlign = 'left'; ctx.fillStyle = c.acc; ctx.fillText('— aperture (pupil) planes', 6, h - 3);
  ctx.fillStyle = c.fg; ctx.textAlign = 'right'; ctx.fillText('field (image) planes —', w - 6, h - 3);
}
function drawModes(canvas, f) {
  const { ctx, w, h } = prepCanvas(canvas); const c = css(canvas);
  const R = Math.min(w / 8, h / 2 - 16), cy = h / 2 - 4;
  const modes = [['brightfield', (x) => { disc(x, R * 0.6, c.acc); }], ['darkfield', (x) => { ring(x, R * 0.92, R * 1.0, c.acc); }], ['off-specular', (x) => { disc(x, R * 0.25, c.acc, R * 0.6); }], ['crossed pol.', (x) => { disc(x, R * 0.6, c.acc); ctx.strokeStyle = c.fg; ctx.beginPath(); ctx.moveTo(x - R * 0.7, cy); ctx.lineTo(x + R * 0.7, cy); ctx.moveTo(x, cy - R * 0.7); ctx.lineTo(x, cy + R * 0.7); ctx.stroke(); }]];
  function circle(x) { ctx.strokeStyle = c.dim; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, cy, R * 0.86, 0, 7); ctx.stroke(); }
  function disc(x, r, col, dx = 0) { ctx.fillStyle = col; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(x + dx, cy, r, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
  function ring(x, r0, r1, col) { ctx.fillStyle = col; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(x, cy, r1, 0, 7); ctx.arc(x, cy, r0, 0, 7, true); ctx.fill(); ctx.globalAlpha = 1; }
  ctx.font = FONT; ctx.textAlign = 'center';
  modes.forEach(([name, fn], i) => { const x = (w * (i + 0.5)) / 4; circle(x); fn(x); ctx.fillStyle = c.dim; ctx.fillText(name, x, h - 4); });
}
function drawCompare(canvas, f) {
  const { ctx, w, h } = prepCanvas(canvas); const c = css(canvas);
  const N = 80, rows = ['left ref', 'test', 'right ref', 'test − median'], rh = (h - 8) / 4;
  const base = (i) => 0.5 + 0.35 * Math.sin((i / N) * Math.PI * 8);
  const amp = lerp(0.05, 0.45, g(f));
  const prof = [(i) => base(i) + 0.03 * Math.sin(i * 1.7), (i) => base(i) + amp * Math.exp(-(((i - 50) / 2.2) ** 2)), (i) => base(i) - 0.03 * Math.sin(i * 1.3)];
  ctx.font = FONT;
  rows.forEach((name, r) => {
    const y0 = 4 + rh * r + rh * 0.85;
    ctx.fillStyle = c.dim; ctx.textAlign = 'left'; ctx.fillText(name, 4, 4 + rh * r + 10);
    ctx.strokeStyle = r === 3 ? c.acc : c.fg; ctx.lineWidth = 1.3; ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const v = r < 3 ? prof[r](i) : prof[1](i) - median([prof[0](i), prof[1](i), prof[2](i)]) + 0.1;
      const x = 74 + ((w - 82) * i) / N, y = y0 - v * rh * 0.7; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
  });
}
function drawHist(canvas, f) {
  const { ctx, w, h } = prepCanvas(canvas); const c = css(canvas);
  const k = lerp(3, 8, g(f)), sA = 1, sL = 3, m = { l: 8, r: 8, t: 8, b: 18 }, pw = w - m.l - m.r, ph = h - m.t - m.b;
  const X = (v) => m.l + ((v + 30) / 60) * pw, gauss = (v, s) => Math.exp(-0.5 * (v / s) ** 2);
  for (const [s, col, name] of [[sA, c.acc, 'array σ̂'], [sL, c.fg, 'logic σ̂']]) {
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i <= 200; i++) { const v = -30 + (60 * i) / 200; const y = m.t + ph - gauss(v, s) * ph * (s === sA ? 1 : 0.6); i ? ctx.lineTo(X(v), y) : ctx.moveTo(X(v), y); }
    ctx.stroke();
    ctx.setLineDash([3, 3]); for (const sg of [-1, 1]) { ctx.beginPath(); ctx.moveTo(X(sg * k * s), m.t); ctx.lineTo(X(sg * k * s), m.t + ph); ctx.stroke(); } ctx.setLineDash([]);
  }
  ctx.font = FONT; ctx.fillStyle = c.dim; ctx.textAlign = 'center'; ctx.fillText(`difference value (σ̂ array = 1, logic = 3) · thresholds ±k·σ̂, k = ${k.toFixed(1)}`, w / 2, h - 4);
}
function drawROC(canvas, f) {
  const { ctx, w, h } = prepCanvas(canvas); const c = css(canvas);
  const m = { l: 34, r: 10, t: 8, b: 22 }, pw = w - m.l - m.r, ph = h - m.t - m.b, NPIX = 1e6;
  const X = (n) => m.l + ((Math.log10(Math.max(n, 1e-2)) + 2) / 8) * pw, Y = (p) => m.t + ph - p * ph;
  ctx.strokeStyle = c.line; ctx.strokeRect(m.l + 0.5, m.t + 0.5, pw, ph);
  for (const [S, col] of [[4, c.dim], [6, c.acc], [8, c.fg]]) {
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i <= 120; i++) { const k = 1 + (9 * i) / 120, nn = NPIX * tail2(k), p = Phi(S - k); const x = X(nn), y = Y(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke(); ctx.fillStyle = col; ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillText(`SNR ${S}`, X(NPIX * tail2(S)) + 4, Y(0.5));
  }
  const k = lerp(3, 7, g(f)); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(X(NPIX * tail2(k)), Y(Phi(6 - k)), 3.5, 0, 7); ctx.fill();
  ctx.fillStyle = c.dim; ctx.textAlign = 'center'; ctx.fillText('nuisance per 10⁶ px (log) → · capture ↑ · Gaussian noise, illustrative', w / 2, h - 5);
}

// ---------------------------------------------------------------- stages
const STAGE_LIST = [
  {
    id: 'why', accent: '#ff4b4b', nav: 'Why inspect',
    title: 'Find the one\nthat kills the die', kicker: 'Why inspection exists',
    copy: 'A modern die holds billions of features, and a single particle or bridge in the wrong place can make it fail. Yield falls exponentially with the density of such killer defects, so fabs scan wafers after critical steps to catch excursions while there is still time to act. Optical inspection finds where something changed; review identifies what it is; metrology measures how big.',
    points: [
      ['Killer vs nuisance', 'Most detected differences are harmless: grain, colour, roughness. Only some kill the device.'],
      ['Where, what, how big', 'Inspection localises candidates fast; SEM review classifies them; metrology quantifies them.'],
      ['Excursion control', 'Inspection after each critical layer turns a yield crash into a contained lot.'],
    ],
    readouts: (f) => { const D0 = logf(f, 0.02, 1), A = 1; return [['Killer density D₀', D0.toFixed(2), 'cm⁻²'], ['Die area', A.toFixed(1), 'cm²'], ['Yield e^{−D₀A}', (poissonYield(D0, A) * 100).toFixed(1), '%'], ['Killers per 300 mm wafer', fmt(D0 * WAFER_AREA_MM2 / 100, 0), '']]; },
    eq: `Y = e<sup>−D₀A</sup>`,
    eqNote: 'Poisson yield for randomly placed, independent killer defects (E1). Clustering raises real yield above this.',
    plot: { title: 'Yield vs killer density', xl: 'D₀ [cm⁻²]', yl: 'yield', x: [0, 1], y: [0, 1], series: [{ f: (D) => poissonYield(D, 0.5), c: 'dim', name: '0.5 cm²', lx: 0.6 }, { f: (D) => poissonYield(D, 1), c: 'accent', name: '1 cm²', lx: 0.45 }, { f: (D) => poissonYield(D, 2), c: 'fg', name: '2 cm²', lx: 0.25 }], mark: (f) => logf(f, 0.02, 1), markSeries: 1 },
    see: [['SEM · review imaging', 'sem.html#detectors']],
  },
  {
    id: 'source', accent: '#ff8f42', nav: 'Light source',
    title: 'Broadband,\nor one line', kicker: 'The light source',
    copy: 'A broadband plasma source and a laser both feed inspection optics, with opposite strengths. Laser-sustained plasma sources focus a laser into a xenon-filled bulb to sustain a small plasma at temperatures of order 10⁴ K, which radiates continuously from the deep UV into the visible. A laser line is far brighter per unit bandwidth, coherent and polarised, but it sees every thin film at a single wavelength.',
    points: [
      ['Broadband', 'Selectable bands per film stack; averages thin-film interference; no speckle.'],
      ['Laser', 'High brightness, polarisation control, coherence; single-wavelength film sensitivity.'],
      ['Deep-UV limits', 'Oxygen absorbs below about 200 nm, so DUV paths are purged with nitrogen. UV-grade fused silica becomes strongly absorbing below roughly 160–180 nm depending on grade; CaF₂ transmits to about 125–130 nm; at EUV no material is transparent, so optics are mirrors.'],
    ],
    readouts: (f) => { const T = lerp(8000, 20000, g(f)); return [['Plasma temperature (order of)', fmt(T, 0), 'K'], ['Wien peak b/T (intuition only)', wienPeak(T).toFixed(0), 'nm'], ['Photon energy at 266 nm', (1239.84 / 266).toFixed(2), 'eV'], ['Photon energy at 532 nm', (1239.84 / 532).toFixed(2), 'eV']]; },
    eq: `λ<sub>max</sub> = ${fr('b', 'T')} , &nbsp; b = 2.898 × 10⁻³ m·K`,
    eqNote: 'Wien displacement (E2), for intuition only: a plasma is not a blackbody. It shows why a ~10⁴ K emitter is rich in UV.',
    plot: { title: 'Transmission limits and sources (illustrative)', draw: (cv) => drawSource(cv) },
  },
  {
    id: 'illumination', accent: '#ffc730', nav: 'Köhler illumination',
    title: 'Light the field\nevenly', kicker: 'Illumination optics',
    copy: 'Köhler illumination images the source into the objective\'s back focal plane and the field stop onto the wafer, so every point of the field sees the same light. That uniformity is what lets a test die be subtracted from its neighbours without leaving a gradient. The back focal plane is the Fourier plane, where apertures, polarisers and filters choose which angles take part.',
    points: [
      ['Conjugate planes', 'Field planes (field stop, wafer, sensor) alternate with aperture planes (source, aperture stop, pupil).'],
      ['Uniform field', 'Die-to-die subtraction assumes equal illumination; a gradient becomes a false difference.'],
      ['Partial coherence', 'σ = NA_ill/NA_obj sets how coherent the imaging is: small σ sharpens contrast, large σ smooths it.'],
    ],
    readouts: (f) => { const NA = 0.9, sigma = lerp(0.2, 0.9, g(f)); return [['Objective NA', NA.toFixed(2), ''], ['Illumination NA', (sigma * NA).toFixed(2), ''], ['Coherence factor σ', coherenceFactor(sigma * NA, NA).toFixed(2), sigma < 0.3 ? 'near coherent' : 'partially coherent'], ['Pupil radius (f = 2 mm, illustrative)', pupilRadius(2, NA).toFixed(2), 'mm']]; },
    eq: `r<sub>pupil</sub> = f<sub>obj</sub> · NA , &nbsp; σ = ${fr('NA<sub>ill</sub>', 'NA<sub>obj</sub>')}`,
    eqNote: 'Abbe sine condition and the coherence factor (E3). A pupil position corresponds to one illumination angle.',
    plot: { title: 'Köhler planes', draw: (cv, f) => drawKohler(cv, f) },
  },
  {
    id: 'objective', accent: '#b7ff54', nav: 'Objective & NA',
    title: 'Angle buys\nresolution', kicker: 'Objective and numerical aperture',
    copy: 'The numerical aperture NA = n sin α sets how wide a cone of light the objective accepts. A larger cone resolves finer detail, but depth of field shrinks roughly as 1/NA², so the focus must track wafer bow and topography continuously. Dry objectives stop near NA 0.95, and high-NA deep-UV optics are large and difficult to correct.',
    points: [
      ['Resolution', 'R = 0.61 λ/NA: shorter wavelength and larger NA both help.'],
      ['Depth of field', 'Exact quarter-wave DoF falls faster than λ/NA² at high NA: autofocus tracking is essential.'],
      ['Brightness', 'In reflected light, image brightness scales as NA⁴/M² (Leng, Ch. 1; Murphy & Davidson).'],
    ],
    readouts: (f) => { const NA = lerp(0.3, 0.95, g(f)); return [['NA', NA.toFixed(2), ''], ['R at 266 nm', rayleighR(LAM, NA).toFixed(0), 'nm'], ['DoF exact · paraxial', `${dofExact(LAM, NA).toFixed(0)} · ${dofParaxial(LAM, NA).toFixed(0)}`, 'nm'], ['Nyquist pixel λ/4NA', nyquistPixel(LAM, NA).toFixed(0), 'nm'], ['Brightness vs NA 0.3 (same M)', ((NA / 0.3) ** 4).toFixed(1), '×']]; },
    eq: `R = ${fr('0.61 λ', 'NA')} , &nbsp; DoF = ${fr('λ', '2n(1 − cos α)')} ≈ ${fr('nλ', 'NA²')}`,
    eqNote: 'Rayleigh resolution (E4) and quarter-wave depth of field (E5): exact form used; the paraxial form overstates DoF by 39 % at NA 0.9.',
    plot: { title: 'Resolution and depth of field at 266 nm', xl: 'NA', yl: 'nm', x: [0.3, 0.95], y: [0, 1400], series: [{ f: (NA) => rayleighR(LAM, NA), c: 'accent', name: 'R', lx: 0.33 }, { f: (NA) => dofExact(LAM, NA), c: 'fg', name: 'DoF exact', lx: 0.42 }, { f: (NA) => dofParaxial(LAM, NA), c: 'dim', dash: [4, 3], name: 'DoF paraxial', lx: 0.6 }], mark: (f) => lerp(0.3, 0.95, g(f)) },
    see: [['SEM · probe formation', 'sem.html#objective']],
  },
  {
    id: 'aberrations', accent: '#18ff92', nav: 'Aberrations',
    title: 'Keep every\nray in step', kicker: 'Aberrations',
    copy: 'A lens brings light to a sharp focus only if every ray arrives in phase. Spherical aberration, astigmatism, field curvature and chromatic focus shift all add wavefront error, and the peak intensity of the spot falls rapidly once that error exceeds about a fourteenth of a wavelength. Broadband light makes this harder, because the optics must be corrected across the whole band at once.',
    points: [
      ['Monochromatic', 'Spherical, coma, astigmatism, field curvature: corrected by design and alignment.'],
      ['Chromatic', 'Focus moves with wavelength; plan-apochromatic or reflective designs hold it within the depth of field.'],
      ['Parallel with SEM', 'Electron lenses suffer the same spherical and chromatic limits; there the energy spread plays the role of bandwidth.'],
    ],
    readouts: (f) => { const W = lerp(0, LAM / 5, g(f)); const dfc = chromaticShift(2e6, 67.8); return [['Wavefront error W_rms', W.toFixed(1), 'nm'], ['W_rms / λ', (W / LAM).toFixed(3), ''], ['Strehl ratio', strehl(W, LAM).toFixed(2), strehl(W, LAM) >= 0.8 ? '≥ 0.8 ✓' : '< 0.8'], ['Singlet chromatic shift f/V', (dfc / 1000).toFixed(1), 'µm'], ['vs DoF at NA 0.9', dofExact(LAM, 0.9).toFixed(0), 'nm']]; },
    eq: `S ≈ exp<span class="big">[</span>−(2π W<sub>rms</sub>/λ)²<span class="big">]</span> , &nbsp; Δf ≈ ${fr('f', 'V')}`,
    eqNote: 'Maréchal approximation (E6) and the singlet longitudinal chromatic shift (E7), illustrative f = 2 mm, fused silica V = 67.8 (visible F–C). Corrected objectives do far better.',
    plot: { title: 'Strehl ratio vs RMS wavefront error', xl: 'W_rms / λ', yl: 'Strehl', x: [0, 0.2], y: [0, 1.05], series: [{ f: (r) => strehl(r * LAM, LAM), c: 'accent' }], hl: [{ y: 0.8, name: 'Maréchal 0.8' }], vl: [{ x: 1 / 14, name: 'λ/14' }], mark: (f) => lerp(0, 0.2, g(f)) },
    see: [['SEM · aberrations', 'sem.html#objective']],
  },
  {
    id: 'modes', accent: '#17f1d1', nav: 'Imaging modes',
    title: 'Choose which\nlight counts', kicker: 'Imaging modes',
    copy: 'What reaches the sensor is decided in the pupil. Brightfield keeps the specular reflection and sees defects through interference with it; darkfield lights the wafer at angles outside the collection cone, so only scattered light arrives; off-specular modes sit in between. Polarisers and waveplates add a second filter: crossing them suppresses light whose polarisation the pattern leaves unchanged.',
    points: [
      ['Brightfield and darkfield', 'Brightfield sees phase and material; darkfield sees scattering against a dark background.'],
      ['Polarisation', 'Polariser plus analyser; waveplates; wire-grid and crystal polarisers in the DUV; achromatic retarders for broadband.'],
      ['Other contrasts (concept)', 'Differential interference contrast for slopes; confocal pinholes for optical sectioning.'],
    ],
    readouts: (f) => { const th = lerp(0, 90, g(f)); const out = intensity(apply(polariser(th * DEG), linear(0))); const gr = gratingRs(LAM); return [['Analyser angle', th.toFixed(0), '°'], ['Transmitted (Jones)', out.toFixed(3), `Malus ${malus(th * DEG).toFixed(3)}`], ['Line grating R_TE · R_TM (266 nm)', `${gr.te.toFixed(2)} · ${gr.tm.toFixed(2)}`, 'Cu/SiO₂, f 0.5']]; },
    eq: `I = I₀ cos² θ , &nbsp; E<sub>out</sub> = A(θ) · J<sub>wafer</sub> · P · E<sub>in</sub>`,
    eqNote: 'Malus\'s law and the Jones chain (E14). The grating values use a zero-order effective medium, valid only for pitch ≪ λ.',
    plot: { title: 'Pupil fill: brightfield, darkfield, off-specular, crossed polarisers', draw: (cv, f) => drawModes(cv, f) },
  },
  {
    id: 'detection', accent: '#5ac8ff', nav: 'Detection',
    title: 'See what you\ncannot resolve', kicker: 'Detection, not resolution',
    copy: 'A 20 nm particle is ten times smaller than the resolution limit, yet it still disturbs the light over one blur spot, and that disturbance is what the inspector detects. In darkfield the signal is the scattered intensity, which collapses as d⁶/λ⁴; in brightfield it is the interference of the scattered field with the specular reflection, which falls only as d³/λ². Above about a tenth of a wavelength, full Mie scattering replaces these Rayleigh laws.',
    points: [
      ['Darkfield ∝ d⁶/λ⁴', 'Scattered intensity |E_s|²: halving the particle size costs a factor of 64.'],
      ['Brightfield ∝ d³/λ²', 'Cross term 2Re(E_r* E_s): halving the size costs only a factor of 8, and contrast can change sign with focus.'],
      ['Mie transition', 'Once d approaches λ/10, the Rayleigh laws give way to resonant Mie scattering.'],
    ],
    readouts: (f) => { const d = logf(1 - f, 10, 500); const s = particleSignals(d, LAM); return [['Particle diameter (SiO₂)', d.toFixed(0), 'nm'], ['Size parameter x', s.x.toFixed(3), ''], ['Q_sca (Mie) · Rayleigh', `${fmt(s.qsca, 2)} · ${fmt(rayleighQsca(d, LAM, index('SiO2', LAM).re), 2)}`, ''], ['Darkfield signal vs 100 nm', fmt(s.csca / refSig.csca, 2), '×'], ['Brightfield signal vs 100 nm', fmt(s.bf / refSig.bf, 2), '×']]; },
    eq: `Q<sub>sca</sub> = ${fr('8', '3')} x⁴ <span class="big">|</span>${fr('m² − 1', 'm² + 2')}<span class="big">|</span>² , &nbsp; x = ${fr('πd', 'λ')}`,
    eqNote: 'Rayleigh scattering (E9) and its use in E10: darkfield ∝ C_sca ∝ d⁶/λ⁴, brightfield ∝ |S|/k ∝ d³/λ². Curves: free-space Mie for SiO₂ at 266 nm; the sandbox adds the substrate.',
    plot: { title: 'Signal vs diameter, SiO₂ at 266 nm (normalised to 100 nm)', xl: 'd [nm]', yl: 'relative signal', lx: true, ly: true, x: [10, 500], y: [1e-8, 1e3], n: 160, series: [{ f: (d) => particleSignals(d, LAM).csca / refSig.csca, c: 'accent', name: 'darkfield (Mie)', lx: 12 }, { f: (d) => particleSignals(d, LAM).bf / refSig.bf, c: 'fg', name: 'brightfield (Mie)', lx: 60 }, { f: (d) => (d / REF_D) ** 6, c: 'dim', dash: [3, 3], name: 'd⁶', lx: 200 }, { f: (d) => (d / REF_D) ** 3, c: 'dim', dash: [6, 3] }], vl: [{ x: LAM / 10, name: 'λ/10' }], mark: (f) => logf(1 - f, 10, 500) },
    see: [['SEM · interaction volume', 'sem.html#interaction']],
  },
  {
    id: 'comparison', accent: '#5a9cff', nav: 'Die-to-die',
    title: 'Compare with\nthe neighbours', kicker: 'Die-to-die comparison',
    copy: 'Every die on a wafer carries the same layout, so the inspector does not need to know what the pattern should look like: it compares each die with its neighbours. A real defect differs from both; noise and pattern cancel. Where no repeating neighbour exists, a golden image or a rendering of the design database serves as the reference.',
    points: [
      ['Double arbitration', 'Flag only where the test die differs from both neighbours, with the same sign.'],
      ['Median of N', 'A median reference ignores a defect that happens to sit in one reference die.'],
      ['Alignment first', 'Dies are registered to a fraction of a pixel before subtraction; residual shift prints the pattern into the difference.'],
    ],
    readouts: (f) => { const a = lerp(0.05, 0.45, g(f)); const L = 0.5, T = 0.5 + a, R = 0.5, Rd = 0.5 + a; return [['Defect contrast in test die', a.toFixed(2), ''], ['T − L · T − R', `${(T - L).toFixed(2)} · ${(T - R).toFixed(2)}`, 'both flagged'], ['Defect in right ref: T − median', (T - median([L, Rd, 0.5])).toFixed(2), 'still found'], ['Same case, single neighbour R', (T - Rd).toFixed(2), 'missed']]; },
    eq: `D = T − median(R₁, …, R<sub>N</sub>)`,
    eqNote: 'Median-of-N reference and double arbitration (E17). The diagram shows two references, the test die and the median difference.',
    plot: { title: 'Test die against its neighbours', draw: (cv, f) => drawCompare(cv, f) },
  },
  {
    id: 'noise', accent: '#8e9bff', nav: 'Noise & SNR',
    title: 'The wafer is\nthe noise', kicker: 'Noise and signal-to-noise',
    copy: 'Photon shot noise and sensor read noise are only part of the story. The dominant noise usually comes from the wafer itself: film thickness that varies slightly from die to die changes the thin-film interference colour, and line-edge roughness and grain differ in every die. Averaging frames reduces shot noise as √N but leaves wafer noise untouched, while broadband light averages the thin-film fringes.',
    points: [
      ['Shot and read noise', 'Poisson √S and a fixed read noise; frame averaging divides both by √N.'],
      ['Wafer noise', 'Film-thickness colour, line-edge roughness and grain: real differences between dies.'],
      ['Broadband helps', 'A band spans several fringe periods, so a small thickness change moves the averaged reflectance less.'],
    ],
    readouts: (f) => { const S = logf(f, 1e2, 1e5), sr = 10, sw = 30; const sig = noiseSigma(S, sr, sw); return [['Defect signal ΔS (illustrative)', fmt(S, 0), 'e⁻'], ['Shot noise √S', Math.sqrt(S).toFixed(0), 'e⁻'], ['Read · wafer σ (illustrative)', `${sr} · ${sw}`, 'e⁻'], ['SNR', snr(S * 0.1, sig).toFixed(1), 'for ΔS = 10 % of S'], ['Fringe period, SiO₂ at 266 nm', fringePeriod(LAM, index('SiO2', LAM).re).toFixed(1), 'nm']]; },
    eq: `SNR = ${fr('ΔS', rt('σ²<sub>shot</sub> + σ²<sub>read</sub> + σ²<sub>wafer</sub>'))}`,
    eqNote: 'Signal-to-noise of a defect (E16). Reflectance curves: SiO₂ on Si from the transfer-matrix model (E11), single line vs a 200 nm band.',
    plot: { title: 'SiO₂-on-Si reflectance: one line vs a band', xl: 'SiO₂ thickness [nm]', yl: 'R', x: [0, 300], y: [0, 0.8], n: 150, series: [{ f: (t) => filmR(t, LAM), c: 'dim', name: '266 nm line', lx: 20 }, { f: (t) => filmRBand(t, 350, 200), c: 'accent', w: 2, name: '250–450 nm band', lx: 160 }] },
    see: [['Semiconductor · ellipsometry', 'semiconductor.html#ellipsometry']],
  },
  {
    id: 'careareas', accent: '#c58bff', nav: 'Care areas',
    title: 'Set the threshold\nwhere it matters', kicker: 'Care areas and sensitivity',
    copy: 'A single threshold across the die is either too tight for noisy logic or too loose for quiet memory arrays. Inspection recipes split the die into care areas, often drawn from the design layout, and give each its own noise-adaptive threshold. Known weak spots in the design, hot spots, can be inspected at maximum sensitivity while harmless regions are ignored.',
    points: [
      ['Noise-adaptive', 'Threshold = k × the robust noise estimate of each region, so quiet areas get tight limits.'],
      ['Design-based', 'Care areas derived from layout (GDSII/OASIS) at recipe setup; hot spots flagged by design.'],
      ['Array vs logic', 'Regular arrays subtract cleanly; random logic leaves more residue in the difference.'],
    ],
    readouts: (f) => { const k = lerp(3, 8, g(f)); const sA = madSigma([-1, -0.5, 0, 0.4, 1, 0.2, -0.3].map((v) => v * 1)), sL = 3 * sA; return [['k', k.toFixed(1), ''], ['σ̂ array (MAD, sample)', sA.toFixed(2), 'a.u.'], ['σ̂ logic (illustrative 3×)', sL.toFixed(2), 'a.u.'], ['Thresholds array · logic', `${(k * sA).toFixed(2)} · ${(k * sL).toFixed(2)}`, 'a.u.'], ['False alarms / 10⁶ px (Gaussian)', fmt(1e6 * tail2(k), 1), '']]; },
    eq: `t = k σ̂ , &nbsp; σ̂ = 1.4826 · median|D − median D|`,
    eqNote: 'Noise-adaptive threshold with a robust (median absolute deviation) noise estimate (E18), applied separately per care area.',
    plot: { title: 'Difference-value distributions per region', draw: (cv, f) => drawHist(cv, f) },
  },
  {
    id: 'throughput', accent: '#ff6b9d', nav: 'Throughput',
    title: 'Sensitivity\ncosts time', kicker: 'Throughput',
    copy: 'A 300 mm wafer has 70 700 mm² of surface, and every square millimetre must pass under the sensor. Halving the pixel size improves sampling of small defects but quadruples the number of pixels, so scan time rises fourfold. Each layer gets its own compromise between how small a defect it must catch and how many wafers per hour the line can afford.',
    points: [
      ['Pixels per wafer', 'Area / p²: 2.8 × 10¹³ pixels at 50 nm for a full wafer.'],
      ['Pixel rate', 'Sensor line rate × pixels per line sets scan time; the value used here is illustrative.'],
      ['Per-layer choice', 'Critical layers get small pixels and full coverage; others get sampling and larger pixels.'],
    ],
    readouts: (f) => { const p = lerp(30, 200, g(f)); const t = throughput({ pixel: p }); const t50 = throughput({ pixel: 50 }); return [['Pixel size', p.toFixed(0), 'nm'], ['Pixels per wafer', fmt(WAFER_AREA_MM2 * 1e12 / (p * p), 1), ''], ['Scan time (illustrative 10¹⁰ px/s)', (t.scanSeconds / 60).toFixed(0), 'min'], ['Wafers per hour (60 s overhead)', t.wph.toFixed(2), ''], ['Relative to 50 nm pixel', (t.wph / t50.wph).toFixed(2), '×']]; },
    eq: `WPH = ${fr('3600', 'A / (p² R<sub>pix</sub>) + t<sub>oh</sub>')}`,
    eqNote: 'Scan-limited throughput (E20). Pixel rate 10¹⁰ s⁻¹ and overhead 60 s are illustrative, not those of any tool.',
    plot: { title: 'Wafers per hour vs pixel size (illustrative)', xl: 'pixel [nm]', yl: 'WPH', lx: true, ly: true, x: [20, 400], y: [0.05, 60], series: [{ f: (p) => throughput({ pixel: p }).wph, c: 'accent', name: 'full wafer', lx: 25 }, { f: (p) => throughput({ pixel: p, fraction: 0.1 }).wph, c: 'fg', name: '10 % sampled', lx: 25 }], mark: (f) => lerp(30, 200, g(f)) },
  },
  {
    id: 'answers', accent: '#d93a3a', nav: 'Candidates to answers', light: true,
    title: 'From candidates\nto answers', kicker: 'Classification and review',
    copy: 'An inspection run returns thousands of candidates, most of them nuisance. Rule-based and machine-learning classifiers sort them by size, signal and context, and a sample goes to SEM review to confirm what the killers are. Some defects stay invisible to light, buried under opaque films or purely electrical, and those need e-beam inspection or electrical test.',
    points: [
      ['Capture vs nuisance', 'Lowering the threshold catches more defects of interest and floods review with nuisance.'],
      ['Review sampling', 'Purity sets how many review images it takes to see the defects that matter.'],
      ['Limits of light', 'Buried and electrical defects, and signals falling as d⁶ in darkfield: where e-beam inspection takes over.'],
    ],
    readouts: (f) => { const k = lerp(3, 7, g(f)), S = 6, NPIX = 1e6; const cap = Phi(S - k), nuis = NPIX * tail2(k), p = purity(cap * 50, nuis); return [['Threshold k (SNR 6)', k.toFixed(1), ''], ['Capture rate', (cap * 100).toFixed(0), '%'], ['Nuisance per 10⁶ px', fmt(nuis, 1), ''], ['Purity (50 DOI)', (p * 100).toFixed(1), '%'], ['Reviews to see 10 DOI', fmt(reviewsNeeded(10, p), 0), '']]; },
    eq: `purity = ${fr('DOI', 'DOI + nuisance')} , &nbsp; N<sub>review</sub> = ${fr('k', 'purity')}`,
    eqNote: 'Purity and the expected number of random review images to see k defects of interest (E21). Curves assume Gaussian noise and are illustrative.',
    plot: { title: 'Capture vs nuisance as the threshold sweeps', draw: (cv, f) => drawROC(cv, f) },
    see: [['SEM · review imaging', 'sem.html#detectors'], ['TEM · cross-section of a defect', 'tem.html#hrtem']],
  },
];

export const STAGES = STAGE_LIST.map((s) => ({ ...s, ...view(s.id) }));

export const REFS = [
  'D. Sam Leng, <i>Materials Characterization: Introduction to Microscopic and Spectroscopic Methods</i>, 2nd ed., Wiley-VCH, 2013, Ch. 1.',
  'M. Born and E. Wolf, <i>Principles of Optics</i>, 7th ed., Cambridge University Press, 1999.',
  'J. W. Goodman, <i>Introduction to Fourier Optics</i>, 4th ed., W. H. Freeman, 2017.',
  'C. F. Bohren and D. R. Huffman, <i>Absorption and Scattering of Light by Small Particles</i>, Wiley, 1983.',
  'H. A. Macleod, <i>Thin-Film Optical Filters</i>, 5th ed., CRC Press, 2018.',
  'E. Hecht, <i>Optics</i>, 5th ed., Pearson, 2017.',
  'D. B. Murphy and M. W. Davidson, <i>Fundamentals of Light Microscopy and Electronic Imaging</i>, 2nd ed., Wiley-Blackwell, 2013.',
  'C. H. Stapper, “Modeling of integrated circuit defect sensitivities”, <i>IBM J. Res. Dev.</i> 27, 549 (1983).',
  'M. N. Polyanskiy, refractiveindex.info database (CC0): Aspnes &amp; Studna (Si), Malitson (SiO₂), Johnson &amp; Christy (Cu), Weaver (W), Zhang et al. (PMMA).',
];

export const LIMITATIONS = 'Scalar imaging (no vector focusing or rigorous electromagnetic solvers such as RCWA or FDTD); flat thin-mask pattern model without topography; effective-medium polarisation model valid only for sub-wavelength pitch; spherical particles with a first-order substrate correction; ideal, aberration-free optics in the sandbox; illustrative source spectrum, sensor and throughput parameters; procedural specimens. Not a model of any commercial tool.';
