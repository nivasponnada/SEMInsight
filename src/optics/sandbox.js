// Virtual inspector (spec §4): three dies, difference image, defect map, readouts, plots P1–P4,
// status notes and guided experiments. Imaging runs in Web Workers (preview + full); noise,
// detection and plots P3–P4 run on the main thread from cached noiseless images.
import { buildPanel, statusHTML } from '../core/panel.js';
import { drawFnPlot, prepCanvas } from '../plots.js';
import { toPixels, pixelMasks, illumination, wavelengths, stackIndices, SIGMA_BF } from './imaging.js';
import { analyse, rocDraw } from './inspect.js';
import { dofExact, dofParaxial, nyquistPixel, throughput } from './physics.js';
import { availability, index, MEASURED_FLOOR } from './materials.js';
import { reflect } from './tmm.js';
import { stacks } from './specimen.js';

const LINES = [193, 266, 355, 532];
const DEFAULT = {
  source: 'laser', lambda: 266, lambdaC: 350, dLambda: 100, NA: 0.9, mode: 'BF', pixel: 50,
  pol: 'out', polAngle: 0, ana: 'out', anaAngle: 0, wp: 'none', wpAngle: 45, focus: 0,
  pattern: 'lines', pitch: 160, film: 100, filmSigma: 1, ler: 1,
  level: 20000, read: 5, frames: 4, kArray: 5, kLogic: 7, care: 'on', norm: 'on', reference: 'double', nRef: 5,
  defect: 'particle', size: 80, material: 'SiO2', area: 'array', die: 'test',
};
const EXPERIMENTS = [
  ['Shrink a particle from 200 to 20 nm', { pattern: 'none', defect: 'particle', size: 200, material: 'SiO2', mode: 'BF', source: 'laser', lambda: 266, NA: 0.9 },
    'Drag Defect size from 200 nm down to 20 nm and watch P1. Well below the wavelength the darkfield signal falls as d⁶ but the brightfield signal only as d³, because brightfield measures the interference of the weak scattered field with the strong specular reflection. Above roughly λ/5 both curves bend as Mie scattering takes over.'],
  ['Brightfield vs darkfield on the same defect', { defect: 'particle', size: 60, material: 'SiO2', mode: 'BF', level: 100000, frames: 4 },
    'Switch Mode to DF. Darkfield blocks the specular reflection, so the bright background, its shot noise and most of the pattern noise disappear; the particle still scatters into the pupil. At this light level the SNR rises from about 4 (BF, not captured) to about 7 (DF, captured). Lower the light level to 20 000 and darkfield, which collects very few photons, loses its advantage.'],
  ['Polarisation to recover a hidden bridge', { pattern: 'lines', pitch: 100, ler: 2.5, defect: 'bridge', size: 50, mode: 'BF', source: 'laser', lambda: 355, NA: 0.9, level: 100000, frames: 16, pol: 'out', ana: 'out' },
    'The 100 nm lines are below λ/(1 + NA_ill), so the array reflects like a form-birefringent layer and its edge roughness dominates the noise; unpolarised, the bridge is missed. Set Polariser in at 45° and Analyser in at 135° (crossed): most of the array\'s specular reflection is blocked, the roughness noise falls about fourfold and the bridge, which locally turns the grating into solid Cu, is captured. The best setting depends on wavelength and stack (at 266 nm unpolarised light does better here), which is why polarisation is chosen per layer.'],
  ['Film-thickness variation: laser line vs broadband', { pattern: 'lines', film: 100, filmSigma: 3, source: 'laser', lambda: 355, defect: 'particle', size: 80, material: 'SiO2', level: 100000, frames: 16 },
    'Each die has its own oxide thickness (σ = 3 nm). With one laser line the reflectance changes steeply with thickness, so the die-to-die wafer noise σ_w is about 130 e⁻. Switch Source to broadband (centre 355 nm, width 160 nm): the thin-film fringes average over the band (P3), σ_w falls by more than half. The SNR gain is smaller (about 15 % here) because the defect signal also changes with wavelength and shot noise remains. The threshold adapts to the noise (t = kσ̂), so extra wafer noise shows up as lost sensitivity rather than as extra nuisance; gain/offset normalisation already removes the uniform part of the colour change.'],
  ['Double the NA', { NA: 0.45, defect: 'particle', size: 80, mode: 'BF' },
    'Move NA from 0.45 to 0.9. The Rayleigh resolution halves, but depth of focus falls 5.3× with the exact quarter-wave formula (the paraxial λ/NA² would say 4×). Try a focus offset of 300 nm at both settings.'],
  ['Pixel size: sensitivity vs throughput', { pixel: 50, defect: 'particle', size: 80, material: 'SiO2' },
    'Change Pixel size from 50 to 150 nm. Throughput rises about 7.7× with the illustrative 60 s overhead (9× if scanning time alone, ∝ 1/p²), but the pixel now exceeds the Nyquist limit λ/(4NA), the defect signal is averaged over a larger area and SNR falls.'],
  ['A defect in a reference die', { reference: 'single', defect: 'particle', size: 100, material: 'Cu', die: 'ref' },
    'The particle sits in the left reference die. Single-neighbour subtraction T − L flags a "ghost" in the test die. Switch Reference to double arbitration or median of N: the ghost disappears because the test die agrees with the other references.'],
];

const fmt = (v, d = 1) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(d));
const sci = (v) => { if (!isFinite(v) || v === 0) return '0'; const e = Math.floor(Math.log10(Math.abs(v))); return `${(v / 10 ** e).toFixed(2)}×10${String(e).replace('-', '⁻').replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c])}`; };

/** Simple x–y plot in the site's plot style (axes, ticks, series of points). */
function drawXY(canvas, { x, y, lx, ly, xl, yl, series, notes = [] }) {
  const { ctx, w, h } = prepCanvas(canvas);
  const cs = getComputedStyle(canvas), dim = cs.getPropertyValue('--dim').trim() || '#a09a93', line = cs.getPropertyValue('--line').trim() || '#45423f';
  const m = { l: 66, r: 10, t: 10, b: 26 }, pw = w - m.l - m.r, ph = h - m.t - m.b;
  const tx = (v) => (lx ? Math.log10(v) : v), ty = (v) => (ly ? Math.log10(v) : v);
  const X = (v) => m.l + ((tx(v) - tx(x[0])) / (tx(x[1]) - tx(x[0]))) * pw;
  const Y = (v) => m.t + ph - ((ty(v) - ty(y[0])) / (ty(y[1]) - ty(y[0]))) * ph;
  ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.strokeRect(m.l + 0.5, m.t + 0.5, pw, ph);
  ctx.font = '10px "JetBrains Mono", monospace'; ctx.fillStyle = dim; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  const lab = (v, log) => (log ? sci(v) : fmt(v, Math.abs(v) < 10 ? 2 : 0));
  ctx.fillText(lab(x[0], lx), m.l, m.t + ph + 5); ctx.textAlign = 'right'; ctx.fillText(lab(x[1], lx), m.l + pw, m.t + ph + 5);
  ctx.textAlign = 'center'; ctx.fillText(xl, m.l + pw / 2, m.t + ph + 5);
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(lab(y[1], ly), m.l - 4, m.t + 6); ctx.fillText(lab(y[0], ly), m.l - 4, m.t + ph - 4);
  ctx.save(); ctx.translate(9, m.t + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText(yl, 0, 0); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(m.l, m.t, pw, ph); ctx.clip();
  for (const s of series) {
    ctx.strokeStyle = s.c; ctx.fillStyle = s.c; ctx.lineWidth = s.w || 1.5; ctx.setLineDash(s.dash || []);
    ctx.beginPath(); let pen = false;
    for (const [a, b] of s.pts) { if (!isFinite(a) || !isFinite(b) || (lx && a <= 0) || (ly && b <= 0)) { pen = false; continue; } pen ? ctx.lineTo(X(a), Y(b)) : ctx.moveTo(X(a), Y(b)); pen = true; }
    if (s.line !== false) ctx.stroke();
    ctx.setLineDash([]);
    if (s.dots) for (const [a, b] of s.pts) if (isFinite(a) && isFinite(b) && (!ly || b > 0) && (!lx || a > 0)) { ctx.beginPath(); ctx.arc(X(a), Y(b), 2.6, 0, 7); ctx.fill(); }
    if (s.name && s.pts.length) { const [a, b] = s.pts[s.labelAt ?? s.pts.length - 1]; if (isFinite(b) && (!ly || b > 0)) { ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(s.name, Math.min(m.l + pw - 2, X(a)), Math.max(m.t + 11, Y(b) - 3)); } }
  }
  for (const n of notes) { ctx.fillStyle = dim; ctx.textAlign = n.align || 'left'; ctx.textBaseline = 'top'; ctx.fillText(n.text, m.l + 6, m.t + 4 + (n.row || 0) * 12); }
  if (series.mark) for (const [a] of series.mark) { ctx.strokeStyle = dim; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(X(a), m.t); ctx.lineTo(X(a), m.t + ph); ctx.stroke(); ctx.setLineDash([]); }
  ctx.restore();
  return { X, Y };
}

export class VirtualInspector {
  constructor(root) {
    this.root = root;
    this.st = { ...DEFAULT };
    this.res = null; this.resKey = ''; this.isPreview = false; this.plots = null; this.plotsKey = '';
    this.seq = 0; this.timings = (window.__optTimings = window.__optTimings || []);
    this._dom();
    this._workers();
    this._sync();
    this.schedule();
  }

  // ---------------------------------------------------------------- DOM
  _dom() {
    this.root.innerHTML = `
      <div class="vs-main">
        <div class="vs-screen">
          <div class="oi-dies">
            ${['Left reference', 'Test', 'Right reference'].map((t, i) => `<figure><canvas class="oi-die" data-i="${i}" aria-label="${t} die image"></canvas><figcaption>${t}</figcaption></figure>`).join('')}
          </div>
          <div class="vs-two oi-pair">
            <figure><canvas class="oi-diff" aria-label="Difference image"></canvas><figcaption class="oi-diff-cap">Difference</figcaption></figure>
            <figure><canvas class="oi-map" aria-label="Defect map"></canvas><figcaption>Defect map · <span class="oi-k-cap"></span></figcaption></figure>
          </div>
          <p class="vs-cap oi-busy" aria-live="polite"></p>
          <div class="vs-status"></div>
        </div>
        <div class="vs-controls"><div class="oi-panel" style="display:grid;gap:18px"></div></div>
      </div>
      <div class="vs-wide">
        <h3>Plots</h3>
        <p>P1 and P2 are computed for an isolated particle on the unpatterned film stack (direct pupil integral, same physics as the images). P3 uses the transfer-matrix model; P4 redraws shot and read noise 50 times on the current images.</p>
        <div class="oi-plots">
          <figure><canvas class="vs-plot oi-p1"></canvas><figcaption>P1 · particle signal vs diameter (BF and DF)</figcaption></figure>
          <figure><canvas class="vs-plot oi-p2a"></canvas><figcaption>P2 · defect SNR vs NA (current mode)</figcaption></figure>
          <figure><canvas class="vs-plot oi-p2b"></canvas><figcaption>P2 · defect SNR vs wavelength (laser lines)</figcaption></figure>
          <figure><canvas class="vs-plot oi-p3"></canvas><figcaption>P3 · reflectance of the SiO₂-on-Si film vs thickness</figcaption></figure>
          <figure><canvas class="vs-plot oi-p4"></canvas><figcaption>P4 · capture probability vs nuisance as the threshold k sweeps</figcaption></figure>
        </div>
      </div>
      <div class="vs-wide">
        <h3>Guided experiments</h3>
        <p>Each button loads a preset; the text says what to change and what to look for.</p>
        <ol class="oi-exp">${EXPERIMENTS.map(([t, , d], i) => `<li><button type="button" class="btn" data-exp="${i}">${i + 1}. ${t}</button><p>${d}</p></li>`).join('')}</ol>
      </div>
      <div class="vs-wide">
        <h3>Model &amp; limitations</h3>
        <p>Scalar, partially coherent Abbe imaging (no vector focusing, no rigorous electromagnetics such as RCWA or FDTD). Patterns are flat thin masks: each region reflects like the film stack beneath it and topography is ignored. Sub-wavelength lines use a zero-order effective-medium (form birefringence) model, valid only when no diffraction order propagates. Particles are homogeneous spheres (Mie) with a first-order substrate correction and no shadowing of the pattern below. Optics are ideal and aberration-free; polarisers and waveplates are ideal and achromatic. Brightfield σ = ${SIGMA_BF}, the broadband spectrum (flat), light level, read noise, damascene thickness (60 nm) and throughput parameters are illustrative. Specimens are procedural. This is a teaching model, not a model of any commercial inspection tool.</p>
      </div>`;
    const q = (s) => this.root.querySelector(s);
    this.cDies = [...this.root.querySelectorAll('.oi-die')];
    this.cDiff = q('.oi-diff'); this.cMap = q('.oi-map'); this.status = q('.vs-status'); this.busy = q('.oi-busy');
    this.kCap = q('.oi-k-cap'); this.diffCap = q('.oi-diff-cap');
    this.cP = { p1: q('.oi-p1'), p2a: q('.oi-p2a'), p2b: q('.oi-p2b'), p3: q('.oi-p3'), p4: q('.oi-p4') };
    for (const c of Object.values(this.cP)) c.style.height = '190px';
    q('.oi-exp').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-exp]'); if (!b) return;
      Object.assign(this.st, DEFAULT, EXPERIMENTS[+b.dataset.exp][1]);
      this._sync(); this.schedule();
      q('.vs-main').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    const st = this.st, nmFmt = (v) => `${Math.round(v)} nm`;
    this.panel = buildPanel(q('.oi-panel'), {
      segs: [
        { key: 'source', label: 'Source', opts: [['laser', 'Laser line'], ['broadband', 'Broadband band']] },
        { key: 'lambda', label: 'Laser line (generic)', num: true, opts: LINES.map((l) => [l, `${l} nm`]) },
        { key: 'mode', label: 'Mode', opts: [['BF', 'Brightfield'], ['DF', 'Darkfield'], ['OS', 'Off-specular']] },
        { key: 'pattern', label: 'Pattern (array half)', opts: [['lines', 'Cu lines'], ['contacts', 'W contacts'], ['none', 'Bare film']] },
        { key: 'defect', label: 'Defect', opts: [['particle', 'Particle'], ['bridge', 'Bridge'], ['missing', 'Missing / open'], ['scratch', 'Scratch'], ['none', 'None']] },
        { key: 'material', label: 'Particle material', opts: [['Si', 'Si'], ['SiO2', 'SiO₂'], ['Cu', 'Cu'], ['PMMA', 'Organic (PMMA)']], desc: () => '' },
        { key: 'area', label: 'Defect location', opts: [['array', 'Array'], ['logic', 'Logic']] },
        { key: 'die', label: 'Defect in', opts: [['test', 'Test die'], ['ref', 'Left reference']] },
        { key: 'reference', label: 'Reference', opts: [['single', 'Single neighbour'], ['double', 'Double arbitration'], ['median', 'Median of N']] },
        { key: 'care', label: 'Care areas', opts: [['on', 'Array + logic'], ['off', 'One global threshold']] },
        { key: 'norm', label: 'Die-to-die intensity normalisation', opts: [['on', 'Gain + offset per area'], ['off', 'Off (raw subtraction)']] },
        { key: 'pol', label: 'Polariser', opts: [['out', 'Out (unpolarised)'], ['in', 'In']] },
        { key: 'ana', label: 'Analyser', opts: [['out', 'Out'], ['in', 'In']] },
        { key: 'wp', label: 'Waveplate (after polariser)', opts: [['none', 'None'], ['quarter', 'λ/4'], ['half', 'λ/2']] },
      ],
      sliders: [
        { key: 'lambdaC', label: 'Band centre', min: 200, max: 600, fmt: nmFmt },
        { key: 'dLambda', label: 'Band width', min: 20, max: 200, fmt: nmFmt },
        { key: 'NA', label: 'Objective NA', min: 0.3, max: 0.95, fmt: (v) => v.toFixed(2) },
        { key: 'pixel', label: 'Pixel size (at wafer)', min: 20, max: 400, log: true, fmt: nmFmt },
        { key: 'focus', label: 'Focus offset', min: -2000, max: 2000, fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v)} nm` },
        { key: 'size', label: 'Defect size', min: 10, max: 500, log: true, fmt: nmFmt },
        { key: 'pitch', label: 'Pattern pitch', min: 80, max: 400, round: (v) => Math.round(v / 10) * 10, fmt: nmFmt },
        { key: 'film', label: 'SiO₂ film thickness', min: 0, max: 500, fmt: nmFmt },
        { key: 'filmSigma', label: 'Die-to-die film σ', min: 0, max: 5, fmt: (v) => `${v.toFixed(2)} nm` },
        { key: 'ler', label: 'Line-edge roughness σ', min: 0, max: 3, fmt: (v) => `${v.toFixed(2)} nm` },
        { key: 'polAngle', label: 'Polariser angle', min: 0, max: 180, fmt: (v) => `${Math.round(v)}°` },
        { key: 'anaAngle', label: 'Analyser angle', min: 0, max: 180, fmt: (v) => `${Math.round(v)}°` },
        { key: 'wpAngle', label: 'Waveplate axis', min: 0, max: 180, fmt: (v) => `${Math.round(v)}°` },
        { key: 'level', label: 'Light level (e⁻ at R = 1, illustrative)', min: 100, max: 100000, log: true, fmt: (v) => fmt(v, 0) },
        { key: 'read', label: 'Read noise', min: 0, max: 30, fmt: (v) => `${v.toFixed(1)} e⁻` },
        { key: 'frames', label: 'Frames averaged', min: 1, max: 64, log: true, round: (v) => Math.round(v), fmt: (v) => `${v}` },
        { key: 'kArray', label: 'Threshold k (array)', min: 2, max: 12, fmt: (v) => v.toFixed(1) },
        { key: 'kLogic', label: 'Threshold k (logic)', min: 2, max: 12, fmt: (v) => v.toFixed(1) },
        { key: 'nRef', label: 'N references (median)', min: 3, max: 7, round: (v) => Math.round(v), fmt: (v) => `${v}` },
      ],
      actions: [['reset', 'Reset']],
    }, st, (k) => { this._sync(k); this.schedule(); }, (a) => { if (a === 'reset') Object.assign(st, DEFAULT); });
    this.matDesc = q('[data-desc=material]');
  }

  _workers() {
    const mk = () => { const w = new Worker(new URL('./imaging.worker.js', import.meta.url), { type: 'module' }); w.onmessage = (e) => this._onResult(e.data); return w; };
    this.wPrev = mk(); this.wFull = mk(); this._mkFull = mk;
  }

  /** Imaging parameters (everything that requires re-imaging). */
  params() {
    const s = this.st;
    return {
      source: s.source, lambda: s.lambda, lambdaC: s.lambdaC, dLambda: s.dLambda, NA: s.NA, mode: s.mode,
      polariser: s.pol === 'in' ? s.polAngle : null, waveplate: { type: s.pol === 'in' ? s.wp : 'none', angle: s.wpAngle },
      analyser: s.ana === 'in' ? s.anaAngle : null, focus: s.focus, pattern: s.pattern, pitch: s.pitch,
      film: s.film, filmSigma: s.filmSigma, ler: s.ler,
      // only the number of dies to image depends on the reference strategy
      reference: s.reference === 'median' ? 'median' : 'pair', nRef: s.reference === 'median' ? s.nRef : 3,
      defect: { type: s.defect, size: s.size, material: s.material, area: s.area, die: s.die }, seed: 1,
    };
  }
  lambdas() { const s = this.st; return s.source === 'laser' ? [s.lambda] : [s.lambdaC - s.dLambda / 2, s.lambdaC + s.dLambda / 2]; }

  /** Enforce the PMMA rule (D13) and other dependent options in the UI. */
  _sync() {
    const s = this.st, av = availability('PMMA', this.lambdas());
    const btn = this.root.querySelector('.seg[data-key=material] button[data-v=PMMA]');
    btn.disabled = !av.ok; btn.title = av.ok ? '' : av.reason;
    this.pmmaNote = '';
    if (!av.ok && s.material === 'PMMA') { s.material = 'SiO2'; this.pmmaNote = `Organic particle switched to SiO₂: ${av.reason}.`; }
    this.panel.sync();
    btn.disabled = !av.ok;
    this.matDesc.textContent = av.ok ? 'Organic is modelled with PMMA optical constants (measured ≥ 400 nm).' : `Organic (PMMA) unavailable: ${av.reason}.`;
  }

  // ---------------------------------------------------------------- scheduling
  schedule() {
    const p = this.params(), key = JSON.stringify(p);
    if (key === this.resKey && !this.isPreview) { this.render(); return; }
    if (key === this.resKey && this.isPreview) { this.render(); }
    const id = ++this.seq;
    this.want = { id, key };
    this.t0Prev = performance.now();
    this.wPrev.postMessage({ id, params: p, full: false, plots: false });
    clearTimeout(this.fullTimer);
    this.fullTimer = setTimeout(() => {
      if (this.want.id !== id) return;
      if (this.fullBusy) { this.wFull.terminate(); this.wFull = this._mkFull(); }
      this.fullBusy = true; this.t0Full = performance.now();
      this.wFull.postMessage({ id, params: p, full: true, plots: key !== this.plotsKey });
    }, 300);
    this.busy.textContent = 'Imaging…';
  }

  _onResult(m) {
    const now = performance.now();
    if (m.full) this.fullBusy = false;
    if (!m.ok) { this.busy.textContent = ''; this.error = m.error; this.renderStatus(); return; }
    this.timings.push({ full: m.full, ms: now - (m.full ? this.t0Full : this.t0Prev), msImage: m.msImage, msPlots: m.msPlots, key: m.id });
    if (m.id !== this.want.id) return;
    if (!m.full && this.res && !this.isPreview && this.resKey === this.want.key) return;
    this.error = null;
    this.res = m.res; this.resKey = this.want.key; this.isPreview = !m.full;
    if (m.full && m.plots !== null) { this.plots = m.plots; this.plotsKey = this.want.key; }
    this.busy.textContent = m.full ? `Full model: ${Math.round(m.msImage)} ms imaging${m.msPlots > 1 ? `, ${Math.round(m.msPlots)} ms plots` : ''} (${m.res.band.N} λ × ${m.res.nSrc} source points × ${m.res.nDies} dies, ${m.res.g.N}² grid).` : 'Preview (1 wavelength, fewer source points); full model running…';
    this.render();
  }

  tick() {}

  // ---------------------------------------------------------------- analysis + drawing
  render() {
    if (!this.res) return;
    const s = this.st, r = this.res, g = r.g;
    const site = r.site;
    const pix = r.dies.map((d) => toPixels(d, g, s.pixel, { cx: site ? site.x : g.L / 2, cy: site ? site.y : g.L / 2 }));
    const W = pix[0].W, lamC = s.source === 'laser' ? s.lambda : s.lambdaC;
    const dil = (0.61 * lamC) / r.ill.NAc;
    const masks = pixelMasks(pix[0], g, site, dil, s.pattern);
    const means = pix.map((x) => x.img.map((v) => v * s.level));
    const clean = r.clean ? toPixels(r.clean, g, s.pixel, { cx: site ? site.x : g.L / 2, cy: site ? site.y : g.L / 2 }).img.map((v) => v * s.level) : null;
    const opts = { clean, defDie: r.defDie, norm: s.norm === 'on', refType: s.reference, kArray: s.kArray, kLogic: s.kLogic, care: s.care === 'on', areas: masks.areas, footprint: site ? masks.footprint : null, W, read: s.read, frames: s.frames, seed: 11, defectArea: site ? site.area : 0, defectInRef: !!site && s.die === 'ref' };
    const A = analyse(means, opts);
    this.last = { pix, W, masks, means, opts, A, dil, site };
    this.drawImages();
    this.readouts();
    this.renderStatus();
    this.drawPlots();
    this.startRoc();
  }

  drawImages() {
    const { W, A, masks, site, pix } = this.last, r = this.res, s = this.st;
    const shown = [A.noisy[0], A.noisy[1], A.noisy[2]];
    let lo = Infinity, hi = -Infinity;
    for (const im of shown) for (const v of im) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const put = (c, im, f) => { c.width = W; c.height = W; const ctx = c.getContext('2d'), id = ctx.createImageData(W, W); for (let q = 0; q < W * W; q++) { const [R, G, B] = f(im[q]); id.data[4 * q] = R; id.data[4 * q + 1] = G; id.data[4 * q + 2] = B; id.data[4 * q + 3] = 255; } ctx.putImageData(id, 0, 0); };
    const grey = (v) => { const u = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1))) * 255; return [u, u, u]; };
    this.cDies.forEach((c, i) => put(c, shown[i], grey));
    // signed difference, diverging map scaled to max(|peak|, 6σ)
    const sc = Math.max(Math.abs(A.signal), 6 * (A.sigma[0] || 1), 1e-9);
    put(this.cDiff, A.D, (v) => { const u = Math.max(-1, Math.min(1, v / sc)); return u >= 0 ? [40 + 215 * u, 38 + 37 * u, 36 + 39 * u] : [40 - 30 * u, 38 + 162 * -u, 36 + 219 * -u]; });
    this.diffCap.textContent = `Difference (${s.reference === 'median' ? `T − median of ${s.nRef}` : s.reference === 'double' ? 'double arbitration' : 'T − L'}), ±${fmt(sc, 0)} e⁻`;
    // defect map: test die dimmed, care-area boundary, detections and footprint
    const Z = 4, c = this.cMap; c.width = W * Z; c.height = W * Z;
    const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
    const tmp = document.createElement('canvas'); put(tmp, shown[1], (v) => { const u = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1))) * 90; return [u, u, u]; });
    ctx.drawImage(tmp, 0, 0, W * Z, W * Z);
    const lab = A.labels, capIds = new Set();
    const cm = A.capMask || masks.footprint;
    if (cm && site) for (let q = 0; q < W * W; q++) if (cm[q] && lab[q]) capIds.add(lab[q]);
    for (let q = 0; q < W * W; q++) if (lab[q]) { const cap = capIds.has(lab[q]) && s.die !== 'ref'; ctx.fillStyle = cap ? '#18ff92' : '#ff8f42'; ctx.fillRect((q % W) * Z, Math.floor(q / W) * Z, Z, Z); }
    ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5;
    if (s.pattern !== 'none') {
      // guard band (not inspected): hatched; array/logic boundary dashed
      ctx.fillStyle = 'rgba(143, 233, 255, 0.10)';
      for (let i = 0; i < W; i++) if (masks.areas[i] === 2) ctx.fillRect(i * Z, 0, Z, W * Z);
      let bx = -1; for (let i = 0; i < W; i++) if (masks.areas[i] === 1) { bx = i; break; }
      let ax = -1; for (let i = 0; i < W; i++) if (masks.areas[i] === 0) { ax = i; break; }
      if (bx > 0) { ctx.strokeStyle = '#8fe9ff'; ctx.beginPath(); ctx.moveTo(bx * Z, 0); ctx.lineTo(bx * Z, W * Z); ctx.stroke(); }
      ctx.font = '600 11px "JetBrains Mono", monospace'; ctx.fillStyle = '#8fe9ff';
      if (ax >= 0 && (bx < 0 || ax < bx)) ctx.fillText('ARRAY', ax * Z + 6, 14);
      if (bx >= 0) ctx.fillText('LOGIC', bx * Z + 6, 14);
    }
    if (site) {
      const P = pix[0], toPx = (x, y) => [((x - P.x0) / P.p) * Z, ((y - P.y0) / P.p) * Z];
      ctx.strokeStyle = '#fff';
      for (const sh of site.shapes) {
        if (sh.circle) { const [x, y] = toPx(sh.circle[0], sh.circle[1]); ctx.beginPath(); ctx.arc(x, y, ((sh.circle[2] + this.last.dil) / P.p) * Z, 0, 7); ctx.stroke(); }
        if (sh.rect) { const [x0, y0] = toPx(sh.rect[0] - this.last.dil, sh.rect[2] - this.last.dil), [x1, y1] = toPx(sh.rect[1] + this.last.dil, sh.rect[3] + this.last.dil); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); }
      }
    }
    ctx.setLineDash([]);
    this.kCap.textContent = `green capture, orange nuisance, dashed: defect footprint and area boundary; tinted: guard band, not inspected`;
    for (const cv of [...this.cDies, this.cDiff]) cv.style.imageRendering = 'pixelated';
  }

  readouts() {
    const s = this.st, r = this.res, A = this.last.A, ill = r.ill;
    const lam = this.lambdas(), lamC = s.source === 'laser' ? s.lambda : s.lambdaC, lamMin = Math.min(...lam);
    const R = (0.61 * lamC) / ill.NAc, dof = dofExact(lamC, ill.NAc), dofP = dofParaxial(lamC, ill.NAc), nyq = nyquistPixel(lamMin, ill.NAc);
    const tp = throughput({ pixel: s.pixel }), rel = (100 / s.pixel) ** 2;
    const sig = A.signal, bg = A.background;
    this.panel.readouts([
      ['Resolution 0.61λ/NA', fmt(R, 0), 'nm'],
      ['Depth of focus (exact · paraxial)', `${fmt(dof, 0)} · ${fmt(dofP, 0)}`, 'nm'],
      ['Pixel · Nyquist λ/(4NA)', `${fmt(s.pixel, 0)} · ${fmt(nyq, 0)}`, 'nm'],
      ['Collection NA · illumination', `${ill.NAc.toFixed(2)} · ${ill.mode === 'BF' ? `σ ${SIGMA_BF}` : ill.mode === 'DF' ? `annulus ${ill.inner.toFixed(2)}–${ill.outer.toFixed(2)}` : 'offset disc'}`, ''],
      ['Defect signal', this.last.site ? `${fmt(Math.abs(sig), 0)} (${bg > 0 ? fmt((100 * Math.abs(sig)) / bg, 2) : '–'} %)` : '–', 'e⁻'],
      ['Noise σ: total · wafer', `${fmt(A.sigmaTotal, 1)} · ${fmt(A.sigmaWafer, 1)}`, 'e⁻'],
      ['SNR (k at defect)', this.last.site ? `${fmt(A.snr, 1)} (k ${A.kDefect.toFixed(1)})` : '–', ''],
      ['Capture', !this.last.site ? '–' : s.die === 'ref' ? (A.ghost ? 'ghost flagged' : 'no ghost') : A.captured ? 'yes' : 'no', ''],
      ['Nuisance detections', `${A.nuisance}`, 'per die'],
      ['Throughput (rel. to 100 nm)', `${rel.toFixed(2)}× · ${tp.wph.toFixed(2)}`, 'WPH*'],
      ['Wavelengths · source points', `${r.band.N}${r.band.preview ? ' (preview)' : ''} · ${r.nSrc}`, ''],
      ['Grid Δ · window', `${fmt(r.g.delta, 1)} · ${fmt(r.g.L / 1000, 2)}`, 'nm · µm'],
    ]);
  }

  renderStatus() {
    const s = this.st, notes = [];
    if (this.error) notes.push(['warn', this.error]);
    if (this.pmmaNote) notes.push(['warn', this.pmmaNote]);
    if (this.res && this.last) {
      const r = this.res, A = this.last.A, ill = r.ill, lam = this.lambdas(), lamC = s.source === 'laser' ? s.lambda : s.lambdaC, lamMin = Math.min(...lam);
      if (this.last.site && s.die === 'test' && A.snr < A.kDefect) notes.push(['warn', `Below detection: signal lost in wafer noise (SNR ${A.snr.toFixed(1)} < k ${A.kDefect.toFixed(1)}).`]);
      if (Math.abs(s.focus) > dofExact(lamC, ill.NAc) / 2) notes.push(['warn', `Out of focus: |Δz| = ${Math.abs(s.focus)} nm exceeds DoF/2 = ${fmt(dofExact(lamC, ill.NAc) / 2, 0)} nm.`]);
      if (A.nuisance > 20) notes.push(['warn', `Nuisance flood: ${A.nuisance} false detections. Raise the threshold k or enable care areas.`]);
      if (s.pixel > nyquistPixel(lamMin, ill.NAc)) notes.push(['warn', `Undersampled: pixel ${s.pixel} nm > λ/(4NA) = ${fmt(nyquistPixel(lamMin, ill.NAc), 0)} nm.`]);
      if (s.die === 'ref' && this.last.site) notes.push(A.ghost ? ['warn', 'Ghost: the defect is in the reference die, but this reference strategy flags it in the test die.'] : ['ok', 'The defect in the reference die is not reported: the test die agrees with the other references.']);
      if (ill.mode === 'DF') notes.push(['info', `Darkfield: illumination annulus NA ${ill.inner.toFixed(2)}–${ill.outer.toFixed(2)}; collection NA limited to ${ill.NAc.toFixed(2)} so no specular light is collected.`]);
      if (ill.mode === 'OS') notes.push(['info', 'Off-specular (greyfield, concept): part of the specular reflection is cut by the collection aperture.']);
      if (r.subLambda.some(Boolean)) notes.push(['info', `Pitch ${s.pitch} nm < λ/(1 + NA_ill): the line array is modelled as a form-birefringent effective layer (zero-order regime).`]);
      if (r.band.clamped) notes.push(['info', `Band limited to ${Math.round(r.band.lo)}–${Math.round(r.band.hi)} nm: optical constants are tabulated only from 190 to 700 nm.`]);
      if (r.band.approximate) notes.push(['warn', 'Band average approximate: more than 0.25 thin-film fringe cycles per wavelength sample even at 15 samples (error in the film-noise term above ~2 %).']);
      if (lamMin < 210) notes.push(['info', 'Below 210 nm the Si and SiO₂ constants come from a secondary tabulation or extrapolation (flagged in the materials table).']);
      if (this.last.pix[0].cropped) notes.push(['info', `Field cropped to ${this.last.W} × ${this.last.W} pixels around the defect.`]);
      if (s.defect === 'bridge' || s.defect === 'missing') { if (s.area === 'logic') notes.push(['info', 'Bridges and missing contacts are placed in the array area.']); }
      if (!notes.some((n) => n[0] === 'warn') && this.last.site && s.die === 'test' && A.captured) notes.push(['ok', `Captured with SNR ${A.snr.toFixed(1)}.`]);
    }
    this.status.innerHTML = statusHTML(notes);
  }

  drawPlots() {
    const s = this.st, A = this.last.A, accent = '#8fe9ff';
    // P1
    const pd = this.plots && this.plotsKey === this.resKey ? this.plots : this.plots;
    if (pd && pd.p1) {
      const { d, bf, df } = pd.p1, absBF = bf.map(Math.abs), absDF = df.map(Math.abs);
      const all = [...absBF, ...absDF].filter((v) => v > 0), ymin = Math.max(1e-14, Math.min(...all) / 2), ymax = Math.max(...all) * 2;
      const g3 = d.map((x) => [x, absBF[0] * (x / d[0]) ** 3]), g6 = d.map((x) => [x, absDF[0] * (x / d[0]) ** 6]);
      const series = [
        { pts: d.map((x, i) => [x, absBF[i]]), c: accent, name: 'BF |ΔI|', dots: true, labelAt: 8 },
        { pts: d.map((x, i) => [x, absDF[i]]), c: '#ffc730', name: 'DF ΔI', dots: true, labelAt: 8 },
        { pts: g3, c: '#a09a93', dash: [4, 4], name: '∝ d³', labelAt: 6 },
        { pts: g6, c: '#a09a93', dash: [2, 3], name: '∝ d⁶', labelAt: 4 },
      ];
      series.mark = s.defect === 'particle' ? [[s.size]] : [];
      drawXY(this.cP.p1, { x: [10, 500], y: [ymin, ymax], lx: true, ly: true, xl: 'diameter [nm]', yl: 'ΔI (mirror = 1)', series, notes: [{ text: `${pd.p1.material} on film, λ ${pd.p1.lambda} nm, NA ${s.NA}` }] });
    }
    // P2
    const noise = (sig, bg) => Math.abs(sig) * s.level / Math.sqrt((2 * bg * s.level) / s.frames + (2 * s.read * s.read) / s.frames + A.sigmaWafer ** 2);
    if (pd && pd.p2) {
      const p2 = pd.p2, na = p2.na.map((x, i) => [x, noise(p2.naSig[i], p2.naBg[i])]), ln = p2.lines.map((x, i) => [x, noise(p2.lSig[i], p2.lBg[i])]);
      const ys = [...na, ...ln].map((v) => v[1]).filter((v) => v > 0);
      const ymax = Math.max(1, ...ys) * 1.5, ymin = Math.max(1e-3, Math.min(...ys, 1) / 2);
      drawXY(this.cP.p2a, { x: [0.3, 0.95], y: [ymin, ymax], ly: true, xl: 'NA', yl: 'SNR', series: Object.assign([{ pts: na, c: accent, dots: true, name: p2.mode }, { pts: [[0.3, s.kArray], [0.95, s.kArray]], c: '#ff4b4b', dash: [4, 3], name: `k ${s.kArray.toFixed(1)}` }], { mark: [[s.NA]] }), notes: [{ text: 'wafer noise held at the current value' }] });
      drawXY(this.cP.p2b, { x: [180, 550], y: [ymin, ymax], ly: true, xl: 'λ [nm]', yl: 'SNR', series: [{ pts: ln, c: accent, dots: true, name: p2.mode }, { pts: [[180, s.kArray], [550, s.kArray]], c: '#ff4b4b', dash: [4, 3] }], notes: [{ text: 'generic laser lines; material limits apply' }] });
    } else {
      for (const c of [this.cP.p2a, this.cP.p2b]) { const { ctx, w, h } = prepCanvas(c); ctx.fillStyle = '#a09a93'; ctx.font = '11px "JetBrains Mono", monospace'; ctx.textAlign = 'center'; ctx.fillText(s.defect === 'particle' ? 'computing…' : 'P2 is computed for particle defects', w / 2, h / 2); }
    }
    // P3: film reflectance vs thickness, single wavelength and band average
    const lamC = s.source === 'laser' ? s.lambda : s.lambdaC;
    const band = s.source === 'broadband' ? wavelengths(this.params(), true) : null;
    const Rof = (t, l) => { const n = stackIndices(l); return reflect(stacks(n, t).space, l, 0, 's').R; };
    const ts = Array.from({ length: 101 }, (_, i) => i * 5);
    const single = ts.map((t) => [t, Rof(t, lamC)]);
    const ser = [{ pts: single, c: s.source === 'laser' ? accent : '#a09a93', name: `${lamC} nm`, labelAt: 12, dash: s.source === 'laser' ? [] : [4, 3] }];
    if (band) ser.push({ pts: ts.map((t) => [t, band.lambdas.reduce((a, l, i) => a + band.weights[i] * Rof(t, l), 0)]), c: accent, name: `band ${band.N} λ`, labelAt: 60 });
    ser.mark = [[s.film], [Math.max(0, s.film - 3 * s.filmSigma)], [s.film + 3 * s.filmSigma]];
    drawXY(this.cP.p3, { x: [0, 500], y: [0, 0.7], xl: 'SiO₂ film [nm] (+ 60 nm damascene)', yl: 'R', series: ser, notes: [{ text: `marks: t and t ± 3σ` }] });
  }

  startRoc() {
    const token = (this.rocToken = {}), L = this.last;
    const ks = Array.from({ length: 21 }, (_, i) => 2 + i * 0.5), acc = ks.map(() => ({ c: 0, n: 0 }));
    let draws = 0;
    const step = () => {
      if (token !== this.rocToken) return;
      for (let b = 0; b < 1 && draws < 50; b++, draws++) {
        const out = rocDraw(L.means, L.opts, ks, 1000 + draws);
        out.forEach((o, i) => { acc[i].c += o.captured; acc[i].n += o.nuisance; });
      }
      const pts = ks.map((k, i) => [acc[i].n / draws, acc[i].c / draws, k]);
      const xmax = Math.max(4, ...pts.map((p) => p[0])) * 1.1;
      const series = [{ pts: pts.map(([x, y]) => [x, y]), c: '#8fe9ff', dots: true, name: '' }];
      const cur = pts.reduce((a, p) => (Math.abs(p[2] - this.st.kArray) < Math.abs(a[2] - this.st.kArray) ? p : a), pts[0]);
      series.push({ pts: [[cur[0], cur[1]]], c: '#ff4b4b', dots: true, line: false, name: `k ${cur[2].toFixed(1)}` });
      drawXY(this.cP.p4, { x: [0, xmax], y: [0, 1.05], xl: 'nuisance detections per die', yl: 'P(capture)', series, notes: [{ text: `${draws}/50 noise draws; k = 2 … 12 (both areas)` }, ...(L.opts.defectInRef || !L.site ? [{ text: 'no defect in the test die', row: 1 }] : [])] });
      if (draws < 50) setTimeout(step, 16);
    };
    setTimeout(step, 120);
  }
}
