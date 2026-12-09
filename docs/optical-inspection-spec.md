# Optical patterned-wafer inspection module — specification

Status: **approved 2026-12-09** (decisions recorded in §0) · Author: Claude, for Srinivas Ponnada · Date: 2026-12-09

This document defines the physics, content, software structure and quality checks for a new
SEMInsight sister module on optical brightfield/darkfield patterned-wafer inspection. No
implementation code is written until this spec is approved. Section 0 lists the decisions I need
from you; everything else is my proposal.

Citations: every reference will be checked against the source before the page is released. Chapter
and section numbers from Born & Wolf and Goodman are given from memory and will be verified;
journal references marked "to be checked" are not yet verified.

Vendor neutrality: the page refers only to "a broadband-plasma brightfield inspector" or "an
optical inspector". No wavelength, NA, pixel size, throughput, sensor or algorithm of any named
commercial tool is stated anywhere. Where a number is a design choice of this simulator it is
labelled **illustrative**.

---

## 0. Decisions (approved 2026-12-09)

| # | Topic | Decision |
|---|---|---|
| D1 | Imaging model | Partially coherent Abbe source-point summation, scalar (§5.2). |
| D2 | Small-defect scaling | Darkfield ∝ d⁶/λ⁴; brightfield ∝ d³/λ² while the defect field is small (E10). Stage 7 and experiment 1 show both. |
| D3 | Particle on substrate | Free-space Mie with a labelled first-order substrate correction (§5.3). |
| D4 | Pattern model | Flat thin-mask reflectance map from the film stack under each region; topography ignored and stated. |
| D5 | Default die | Cu lines and W contacts in SiO₂ (flat, after CMP), on a SiO₂ film on Si. |
| D6 | Darkfield | Through-the-lens annular illumination just outside the collection NA; collection NA capped below it and shown in the UI. |
| D7 | Broadband sampling | Gauss–Legendre quadrature over the band, adaptive 7–15 wavelengths (§5.2, "Band sampling"); flat illustrative spectral weight. |
| D8 | Page format | Full journey with a generic, sectioned 3D reflected-light inspector. |
| D9 | Name and placement | OptiInsight, `optics.html`, fifth card in the hub registry, comparison table and question matrix. |
| D10 | Branch | All work on `claude/optical-inspection`, pushed; nothing merged into the default (deploying) branch without approval. |
| D11 | Tests | Node's built-in test runner (`npm test` → `node --test`). |
| D12 | Reference data | Mie fixtures from miepython 3.4 generated offline (script committed); optical constants from refractiveindex.info traced to primary papers. |
| D13 | Organic particle | PMMA optical constants, offered only when every wavelength in the band is ≥ 400 nm (the measured range); below that the option is disabled with the reason shown and no extrapolated values are ever used (decision revised 2026-12-09). |
| D14 | Citations | Cited as given, plus a second independent source; a list of every book equation/section reference is provided for Srinivas to verify before sharing. |

---

## 1. Repository summary (what the new module must fit into)

**Build.** Vite 8 multi-page app (`vite.config.js` lists each HTML page in `rollupOptions.input`;
`base: './'` so it works under the GitHub Pages sub-path). Dependencies: three.js 0.187, anime.js
4.5, @fontsource Barlow and JetBrains Mono. No test framework yet. CI: `.github/workflows/deploy.yml`
builds and deploys `dist/` to Pages on every push to the default branch.

**Pages and registration.** Each page is a 10-line HTML shell (`sem.html`, `tem.html`, …) that
loads `src/pages/<key>.js`. That entry calls `boot(cfg)` from `src/core/engine.js`. A new technique
is registered by (1) adding the HTML file to `vite.config.js`, (2) adding an entry to `MODULES` in
`src/core/modules.js` (brand, accent, blurb; used by the hub cards and every module's
"Other techniques" list), (3) adding its row to `FACTS` and `MATRIX` in `src/pages/hub.js`, and
(4) adding it to `public/sitemap.xml`.

**Engine contract** (`boot(cfg)`): `key`, `stages`, `Scene` (a `Scene3D` subclass), `heroCam`,
`heroState`, `endCam`, `endState`, `front(t)`, `env`, `hero {title, lede, chips}`,
`lab {title, intro, foot, mount(el)}`, `controls` (per-stage HUD controls), `setup()` (per-frame
hook), `refs`, `footNote`, plus optional `orbit`, `passport`, `standalone`, `me`.
Each stage object: `id, accent, nav, title, kicker, copy, points[3], readouts(f, env), eq, eqNote,
plot (function-plot spec or {draw}), cam, labels, s` and optionally `cam2/s2/labels2`, `table`,
`see` (cross-links), `watch`, `light`.

**SEM structure the new module mirrors.**

| SEM file | Role | Optics counterpart |
|---|---|---|
| `src/physics.js` | constants + closed-form models, pure | `src/optics/physics.js` (+ `mie.js`, `tmm.js`, `jones.js`, `materials.js`) |
| `src/montecarlo.js` | heavy numerical model, pure | `src/optics/imaging.js` (Abbe imaging, pure) + `imaging.worker.js` |
| `src/sem-image.js` | specimen + signal + noise → image | `src/optics/specimen.js`, `src/optics/detect.js` |
| `src/sandbox.js` | virtual instrument UI | `src/optics/sandbox.js` |
| `src/stages.js` | stage content | `src/optics/stages.js` |
| `src/column.js` | 3D instrument | `src/optics/scene.js` |
| `src/plots.js` | canvas plots (`drawFnPlot`) | reused as is |
| `src/pages/sem.js` | page config | `src/pages/optics.js` |

I propose a folder `src/optics/` rather than flat `src/optics-*.js` files, matching the newer
modules (`src/tem/`, `src/xrd/`, `src/semi/`, `src/fab/`).

**Design system (reused unchanged).** Colour tokens in `src/style.css`: `--bg #252423`,
`--fg #f6f4f2`, `--dim #a09a93`, `--line #45423f`, `--panel #1d1c1b`, per-stage `--accent`; a light
palette (`:root.light`) for one inverted stage. Type: Barlow (400/500/600) for text and headings,
JetBrains Mono 11 px uppercase with 0.07em tracking for labels, kickers, readouts and buttons. Layout:
`--gut` side gutter, sticky 100 vh text column (`.stage-text`, max 410 px) over a fixed WebGL
canvas, HUD panel bottom-right (`.hud-*`, readout rows `.ro`, equation `.hud-eq`, plot canvas
`.hud-plot`), segmented scrubber. Lab components: `.vs-screen`, `.vs-controls`, `.seg` button
groups, `.vs-slider` range inputs, `.btn`, `.vs-readouts`, `.bars`, `.vs-status` with
`.ok/.info/.warn` notes, `.vs-two` figure pairs, `.vs-wide` full-width blocks, and the
`buildPanel()` helper (`src/core/panel.js`). Equations are rendered with the site's own HTML
helpers `fr()` (fraction) and `rt()` (root) plus sub/sup tags; **the site does not use KaTeX**, and
I propose to keep it that way for consistency.

**Note on "experiments list".** The SEM sandbox currently has action buttons (Auto focus, Detune,
Reset) but no guided-experiments list. Guided experiments (§4.5) are therefore a new component:
a numbered list of buttons, each setting a preset and showing what to look for, built from existing
`.btn`/`.vs-status` styles.

---

## 2. Physical conventions

- SI units internally; lengths in nm at the UI. Wavelength λ in vacuum (air n ≈ 1 assumed;
  the 0.03 % air correction is ignored and stated).
- Time-harmonic fields with e^{−iωt}; complex refractive index **ñ = n + iκ** (κ ≥ 0 absorbing),
  the Bohren–Huffman convention. Where a reference library uses n − iκ, the fixture records the
  conversion.
- Spatial frequency f = sin θ / λ (cycles per unit length). Pupil coordinate in NA units:
  ρ = λ f, |ρ| ≤ NA.
- Wafer plane z = 0, objective above, illumination and collection from +z (reflection geometry).
- Defocus Δz > 0 means the wafer is below best focus.

---

## 3. Journey stages (content outline)

Each stage follows the SEM format: kicker, title, three-sentence explanation, three key points,
one governing equation with an explanatory note, 4–5 live readouts animated by scroll position
f ∈ [0,1], and one mini plot or diagram. Equation numbers refer to §5.

| # | Stage | Key points | Governing equation | Live readouts (animated) | Plot / diagram |
|---|---|---|---|---|---|
| 1 | Why inspection exists | killer vs nuisance; inspection finds *where*, review finds *what*, metrology measures *how big*; defect density drives yield | Poisson yield Y = e^{−D₀A} (E1) | D₀ (animated), die area, yield, killers per wafer | yield vs D₀ for three die areas |
| 2 | The light source | broadband plasma vs laser trade-offs; DUV transmission limits; purge | blackbody-like broadband vs line spectra (qualitative); Wien λ_max = b/T for intuition only, labelled (E2) | band centre, bandwidth, photon energy, air O₂ absorption flag, transmitting materials | illustrative source spectra + transmission edges (labelled illustrative) |
| 3 | Illumination optics (Köhler) | conjugate field/aperture planes; uniform field; back focal plane = Fourier plane | Abbe sine condition ρ = f_obj n sin θ; coherence factor σ = NA_ill/NA_obj (E3) | σ, field uniformity, NA_ill, pupil radius | ray diagram of Köhler planes (2D) |
| 4 | Objective and NA | NA = n sin α; R = 0.61λ/NA; DoF; brightness ∝ NA⁴/M²; costs of high NA | R = 0.61 λ/NA (E4), DoF (E5) | NA (animated 0.3→0.95), R, DoF (exact and paraxial), Nyquist pixel, relative brightness | R and DoF vs NA |
| 5 | Aberrations | chromatic, spherical, astigmatism, field curvature; broadband needs better correction; SEM parallel | Maréchal: S ≈ exp[−(2π W_rms/λ)²] (E6); longitudinal chromatic shift Δf ≈ f/V (E7) | W_rms, Strehl, chromatic focal spread across the band vs DoF | PSF profile at increasing W_rms |
| 6 | Imaging modes | BF, DF, greyfield (concept), polarisation (polariser, analyser, waveplates; DUV polarisers), DIC and confocal (concept) | Malus I = I₀cos²θ and Jones form (E14) | analyser angle, transmitted fraction, line-pattern suppression | pupil diagrams for BF/DF/greyfield + Malus curve |
| 7 | Detection, not resolution | defect ≪ R still perturbs light over one PSF; DF ∝ d⁶/λ⁴, BF ∝ d³/λ² (D2); Mie transition | Rayleigh Q_sca = (8/3)x⁴\|(m²−1)/(m²+2)\|² (E9) | d (animated 500→10 nm), x, Q_sca (Mie), DF and BF relative signal | signal vs d, Mie and Rayleigh, BF and DF |
| 8 | Die-to-die comparison | defect differs from both neighbours; median-of-N; golden/design reference; sub-pixel alignment | D = T − median(R₁…R_N), arbitration rule (E17) | alignment error, residual, defect contrast | difference-signal schematic |
| 9 | Noise and SNR | shot, read, wafer noise (film thickness, LER, grain); averaging √N; broadband averages thin-film fringes | SNR (E16) | signal e⁻, shot, read, wafer σ, SNR | film reflectance vs thickness, single λ vs band (from E11) |
| 10 | Care areas and sensitivity | region thresholds; design-based care areas (GDSII/OASIS) at setup; hot spots; quiet array vs noisy logic | adaptive threshold t = k σ̂, σ̂ = 1.4826 MAD (E18) | k, σ̂ array, σ̂ logic, thresholds | difference-value histograms per region |
| 11 | Throughput | pixel size, swath, scan speed, inspected fraction → WPH; per-layer trade-off | WPH (E20) | pixel size, pixel rate (illustrative), scan time, WPH | WPH vs pixel size |
| 12 | From candidates to answers | classification (rules, ML), review sampling, limits of optics, when e-beam inspection is used | purity = DOI/(DOI + nuisance); review images needed ∝ k/purity (E21) | capture rate, nuisance count, purity, reviews needed | capture vs nuisance (ROC) |

Stage copy will be written in the SEM page's voice and checked against the "no vendor facts" rule.
Cautious industry statements I intend to use (all generic):

- "Laser-sustained plasma sources focus a laser into a xenon-filled bulb to sustain a small plasma
  at temperatures of order 10⁴ K, which radiates continuously from the deep UV into the visible."
- "Oxygen absorbs strongly below about 200 nm, so DUV beam paths are purged with nitrogen."
- "UV-grade fused silica becomes strongly absorbing below roughly 160–180 nm depending on grade;
  CaF₂ transmits to about 125–130 nm; at EUV no material is transparent, so optics are mirrors."

---

## 4. Virtual inspector (sandbox)

### 4.1 Specimen (procedural)
Three adjacent dies shown side by side: left reference, test, right reference (plus N−3 more
reference dies computed but not shown for median-of-N). Each die is a periodic window of the same
layout, either:
- **Lines/spaces**: pitch 80–400 nm, duty 0.5, along y.
- **Contact array**: square lattice, pitch 100–400 nm, contact diameter = pitch/2.
- **Care areas**: the die window is split into an "array" half (regular pattern) and a "logic"
  half (pseudo-random rectilinear pattern with the same materials, deterministic seed).

Film stack under the pattern: SiO₂ thickness t (default 100 nm) on Si. Each die gets
t_die = t + δ_die with δ_die ~ N(0, σ_t) (seeded). Line-edge roughness: each edge displaced by a
Gaussian random process with rms σ_LER and correlation length ξ = 25 nm (fixed, illustrative),
independent per die.

Defects (inserted into the test die only, or into a reference die for experiment 7):
- **Particle**: sphere, diameter 10–500 nm, material Si / SiO₂ / Cu / organic (D13), resting on the
  surface.
- **Bridge**: a rectangle of line material spanning one space.
- **Missing contact**: one contact replaced by space material.
- **Scratch**: a long thin trench region (scalar phase + reflectance change), length ~ several µm.

### 4.2 Controls
| Control | Range | Notes |
|---|---|---|
| Source | broadband band (centre 200–600 nm, width 20–200 nm) or laser line 193, 266, 355, 532 nm | generic lines; not tool-specific |
| Objective NA | 0.30–0.95 | |
| Pixel size | 20–400 nm at the wafer | magnification expressed as pixel size |
| Mode | brightfield / darkfield / off-specular (greyfield) | §5.2 |
| Polariser angle, analyser angle | 0–180° | analyser can be "out" |
| Waveplate | none / λ/4 / λ/2, angle | ideal achromatic retarder (stated) |
| Focus offset | −2 to +2 µm | pupil phase, §5.2 |
| Film thickness t, die-to-die σ_t | 0–500 nm, 0–5 nm | |
| LER σ | 0–3 nm | |
| Light level, read noise, frames averaged | electrons per pixel at full reflectance 10²–10⁵; 0–30 e⁻; 1–64 | illustrative |
| Threshold multiplier k | 2–12 | per care area (array, logic) |
| Care areas | on/off | off = one global threshold |
| Reference | single neighbour / double arbitration / median of N (N = 3–7) | |
| Defect | type, size, material, position | |

### 4.3 Outputs
- Canvases: three die images, difference image (signed, diverging colour map), thresholded defect
  map with care-area outlines and detections marked capture or nuisance.
- Readouts: R, DoF, pixel size, Nyquist pixel, defect signal (e⁻ and as fraction of local
  background), noise σ (by region), SNR, capture yes/no, nuisance count, relative throughput.
- Plots: (P1) defect signal vs size, BF and DF, Mie and Rayleigh; (P2) SNR vs NA and vs λ for the
  current defect; (P3) film reflectance vs thickness for the current band and for a single line;
  (P4) capture vs nuisance as k sweeps (ROC-style).
- Status notes, generated from explicit conditions:
  - *Below detection — signal lost in wafer noise*: defect SNR < k.
  - *Out of focus — DoF exceeded*: |Δz| > DoF/2 (E5).
  - *Nuisance flood — threshold too low*: nuisance count > 20 per die.
  - *Undersampled — pixel larger than the Nyquist limit*: p > λ_min/(4 NA) (E8). Your brief says
    "pixel larger than half the PSF"; the precise criterion is Nyquist sampling of the incoherent
    cut-off 2NA/λ, which gives p ≤ λ/(4NA) ≈ R/2.44. I propose to use and display this form.
  - *Darkfield: collection NA limited to …* when darkfield caps the collection NA (D6).

### 4.4 Interaction and performance
Sliders update a fast preview (1 wavelength, reduced source points, 128² grid) within ~100 ms, then
the worker refines to the full model (§5.11). Noise is re-drawn without re-imaging. All heavy work
runs in a Web Worker; the UI never blocks.

### 4.5 Guided experiments
The seven experiments from your brief, each a button that loads a preset and a two-line "what to
look for". Wording of experiment 1 depends on D2; with (b) it reads: "Shrink a particle from 200 to
20 nm: darkfield signal falls as d⁶, brightfield as d³ until the defect is very small."
Experiment 5 notes that "DoF quarters" is the paraxial result; the exact value falls faster at
high NA (E5, table §7).

---

## 5. Physics model

Equation ids E13, E15 and E19 are not used (they were merged into E12, E14 and E18 while drafting).

Every equation below lists: definition, units, validity range, source, and the test that checks it.

### 5.1 Closed-form relations

**E1 Poisson yield.** Y = exp(−D₀ A). D₀ defects/cm², A die area cm², Y dimensionless.
Valid for randomly distributed, independent killer defects; ignores clustering (negative binomial
models fix this). Source: Stapper (1983); May & Spierings textbook treatment.

**E2 Wien displacement (intuition only).** λ_max = b/T, b = 2.898 × 10⁻³ m·K. A plasma is not a
blackbody; used only to explain why a ~10⁴ K emitter peaks in the UV. Labelled qualitative.

**E3 Abbe sine condition and coherence factor.** Pupil radius r = f_obj · NA; σ = NA_ill/NA_obj.
Valid for aplanatic objectives. Source: Born & Wolf §4.5; Goodman, *Introduction to Fourier
Optics* (4th ed.) Ch. 7.

**E4 Rayleigh resolution.** R = 0.61 λ/NA, from the first zero of the Airy pattern
I(v) = [2J₁(v)/v]², v = 2π NA r/λ, first zero v = 3.8317 → r = 0.6098 λ/NA.
Units nm. Valid: incoherent, aberration-free, circular pupil, scalar. Source: Born & Wolf §8.5.2,
§8.6.2. Test: numerical root of J₁ gives 0.6098 within 1e-4.

**E5 Depth of field (stated form).** Rayleigh quarter-wave criterion on the defocus wavefront:
the optical path difference between pupil edge and centre for defocus Δz is
W = Δz · n(1 − cos α). Setting W = λ/4 gives |Δz| = λ / [4n(1 − cos α)], total range
**DoF = λ / [2n(1 − cos α)]** (non-paraxial, used by the simulator).
Paraxial limit (1 − cos α ≈ NA²/2n²): **DoF ≈ nλ/NA²**. Both are shown; the page states that the
paraxial form overestimates DoF at high NA (by 39 % at NA 0.9).
Units nm. Valid: scalar, aberration-free, Strehl ≥ 0.8 criterion. Source: Born & Wolf §8.8;
derivation above. Note: Leng and microscope-maker references often add a detector term
(n·e/(M·NA)) for visual or camera depth of field; I omit it because the simulator's focus effect
comes from the pupil phase itself (E12), and say so in the note.
Test: DoF(NA)·NA² → λ as NA → 0; exact/paraxial ratio at NA 0.9 = 0.718.

**E6 Maréchal approximation.** S ≈ exp[−(2π W_rms/λ)²]; W_rms ≤ λ/14 gives S ≥ 0.8.
Valid for S ≳ 0.3. Source: Born & Wolf, Ch. 9 (tolerance on aberrations); V. N. Mahajan, *Optical Imaging and Aberrations*, Part II (SPIE).

**E7 Longitudinal chromatic aberration (singlet, intuition).** Δf ≈ f/V, V = (n_d − 1)/(n_F − n_C)
the Abbe number. Used to compare chromatic focal spread with DoF across a band. Labelled as a
singlet estimate; corrected objectives are much better. Source: Hecht, *Optics* (5th ed.), Ch. 6.

**E8 Nyquist pixel.** Incoherent imaging passes frequencies up to f_c = 2NA/λ; sampling requires
p ≤ 1/(2f_c) = λ/(4NA). Source: Goodman Ch. 6 (OTF cut-off) + sampling theorem.

**E9 Rayleigh scattering.** Q_sca = (8/3) x⁴ |(m² − 1)/(m² + 2)|², x = π d/λ_medium, m = ñ_p/n_med.
Scattered power ∝ σ_sca = Q_sca π d²/4 ∝ d⁶/λ⁴. Polarisability α = 4π a³ (m² − 1)/(m² + 2).
Valid: x ≪ 1 and |m| x ≪ 1. Checked against Mie: for m = 1.5 the Rayleigh Q_sca is about 1 % low
at x = 0.5 and 7.2 % high at x = 1.0 (computed with miepython 3.4 and the project's Mie code).
For high-index or metallic particles the departure starts at smaller x; the test
`tests/optics/review.test.js` reports the 10 % crossover at 266 nm per material: SiO₂ x ≈ 1.06
(d ≈ 89 nm), Cu x ≈ 0.73 (62 nm), W x ≈ 0.32 (27 nm), Si x ≈ 0.29 (25 nm).
Source: Bohren & Huffman (1983) Eq. 5.8; Jackson §10.1.

**E10 Brightfield vs darkfield scaling (D2).** For a sub-resolution scatterer with field E_s
(∝ k²α) on a specular background E_r: I = |E_r + E_s|² = |E_r|² + 2Re(E_r* E_s) + |E_s|².
Darkfield (E_r blocked): ΔI = |E_s|² ∝ k⁴|α|² ∝ d⁶/λ⁴. Brightfield: ΔI ≈ 2|E_r||E_s|cos φ ∝ d³/λ²
while |E_s| ≪ |E_r|; φ depends on focus and material, so brightfield contrast can change sign.
Source: Goodman (interference); standard treatment of interferometric scattering detection
(e.g. Lindfors et al., Phys. Rev. Lett. 93, 037401 (2004); to be checked before release). The simulator does not use E10 directly: it falls
out of the imaging model (§5.2); E10 is the check.

### 5.2 Imaging (D1)

**Model.** Scalar, partially coherent Abbe imaging in reflection:

I(x) = Σ_s w_s · Σ_λ w_λ · | F⁻¹{ P_λ(f) · O_λ(f − s/λ) } |²   (E12)

- O_λ(f): Fourier transform of the wafer's complex reflectance map o_λ(x) (thin-mask model,
  D4), plus the particle term (§5.3).
- s: illumination direction in NA units (source point); w_s source weights (uniform disc of radius
  σ·NA for brightfield; annulus for darkfield; offset disc for off-specular). Source points lie on
  the FFT frequency grid so the shift is an index shift (exact, no interpolation).
- P_λ(f) = circ(λ|f|/NA) · exp[−i k Δz (1 − cos θ)] · A(f) (sign fixed by §2: e^{−iωt}, inverse
  transform kernel e^{+i2πf·x}, Δz > 0 = wafer below focus; pinned by a test), with cos θ = √(1 − λ²|f|²)
  (non-paraxial defocus, exact for scalar fields) and A the aperture or polarisation filter.
  Darkfield: the specular order falls outside the collection pupil by construction.
- Broadband: incoherent sum over wavelength samples λ (D7). Each λ has its own reflectance map
  (thin films change with λ), pupil cut-off and defocus phase.

**Band sampling (D7).** The band integral is evaluated by Gauss–Legendre quadrature over
[λ_c − Δλ/2, λ_c + Δλ/2] with flat weight. The number of nodes N is chosen from the number of
thin-film fringe cycles inside the band for the thickest film present,
n_fr = 2 n t Δλ/λ_c² (from the fringe condition, §5.5): N = clamp(7, 15, ⌈4 n_fr⌉ + 3). The
sandbox displays N. Rationale (measured, SiO₂ 0–500 nm on Si, error in dR/dt relative to a
2001-point average): equally spaced nodes with end points, N = 7: 5.6 % (300 ± 10 nm),
16 % (300 ± 50 nm), 41 % (300 ± 100 nm); Gauss–Legendre N = 7: 0.0 %, 1.3 %, 16 %;
Gauss–Legendre N = 11: 0.0 %, 0.1 %, 10 %. These numbers come from
`tools/optics/band_sampling_check.py` under its stated assumptions: SiO₂ n = 1.47 and Si
ñ = 4.0 + 0.05i held constant across the band, normal incidence, film 0–500 nm in 1 nm steps, flat
weight, reference = 2001 equally spaced wavelengths, metric = max over t of the error in dR̄/dt
divided by max |dR̄_ref/dt|. With the adaptive rule the error is ≤ 1.4 % up to 0.22 fringe cycles
per node and 8.9 % at 0.31 (250 ± 100 nm). The sandbox therefore warns when the fringe cycles per
node exceed 0.25. The band is also clamped to the tabulated optical-constant range 190–700 nm,
with a note when this happens.

**Why not Hopkins/TCC.** The Hopkins transmission cross-coefficient with SOCS decomposition is
faster for many masks under one source, but our object changes with every control (film, LER,
defect, λ); Abbe summation is simpler to verify and exact for the same assumptions.

**Grid (as implemented, step 4).** N = 128 samples per die window for both preview and full
model. The spacing is derived from the optics, Δ ≤ λ_min / [4 (NA_c + NA_ill)], which samples the
image intensity (band limit (NA_c + NA_ill)/λ) at twice its Nyquist rate and keeps every object
frequency that can reach the pupil far from the grid's Nyquist frequency; L = N·Δ is then rounded
down to a whole number of pattern periods so the pattern is exactly periodic. This gives
L ≈ 5 µm at 266 nm, NA 0.9 and about 11–18 grid points across the pupil radius (measured: 17.3
for brightfield at NA 0.9). Feature geometry finer than
Δ enters through exact area coverage (lines, rectangles) or supersampling (contacts), i.e. the
thin-mask zero-order average. Detector pixels: the pixel box transfer function
sinc(πf_x p)·sinc(πf_y p) is applied to the band-limited intensity, which is then sampled at pixel
centres (bilinear); fields larger than 128 pixels are cropped around the defect. The original
plan (N = 256) was dropped because a 256² FFT costs ~5 ms against ~1 ms at 128², which would
have put broadband + polarisation + median-of-7 well above the 4 s budget.

**Validity.** Scalar (no vector focusing effects, which matter above NA ≈ 0.7: stated);
thin-mask (no topography, no rigorous grating diffraction: stated); weak multiple scattering
between pattern and particle ignored; ideal, aberration-free optics unless E6 aberration is applied
as a pupil phase (Zernike defocus, spherical, astigmatism) in stage 5's diagram only.

**Tests.** Single point object, NA 0.9, λ 266 nm: first zero of the computed PSF at
0.61λ/NA within one grid sample; energy conservation (Parseval) between object and pupil plane;
defocus symmetric in ±Δz for a real object at σ → 0; darkfield of a uniform mirror → zero signal.

### 5.3 Particle scattering (Mie, D3)

**Algorithm.** Bohren–Huffman BHMIE (Appendix A of Bohren & Huffman, 1983): Riccati–Bessel
functions with downward recurrence for the logarithmic derivative D_n. Terms: n_max = x + 4.05x^{1/3} + 2
(Wiscombe 1980; Bohren–Huffman use 4x^{1/3}); D_n recurrence started at max(n_max, |mx|) + 15 + |mx|/2
(the book's +15 is not converged for |mx| ≳ 50; see test report).
Outputs Q_ext, Q_sca, Q_back, g and the amplitude functions S₁(θ), S₂(θ). Implemented in
`mie.js` (pure, complex arithmetic inline), ported from the published algorithm, not from any
copyrighted code listing.

**Use in imaging.** For source point s and pupil direction f, the particle contributes to the pupil
field the scattered amplitude for scattering angle θ_sc between incident direction (−s) and
collection direction (f), split into S₁ (perpendicular) and S₂ (parallel) for the current
polarisation, times the phase e^{+i2π s·x_p/λ} e^{−i2π f·x_p} for particle position x_p
(illumination arriving with transverse direction +s). This reproduces E10 without
fitting.

**Substrate correction (D3, labelled first-order).** Particle centre at height a above the surface.
Driving field = incident + Fresnel-reflected incident (r_s, r_p of the local stack at the
illumination angle); collected field = direct scattered + scattered-then-reflected (same Fresnel
coefficients at the collection angle, path phase 2a cos θ). No particle–surface multiple
scattering, no near-field coupling. This is the first-order "double interaction" picture used in the surface-scattering literature; a
specific reference will be added only after I have checked it against the paper.
Stated limitation: errors grow for metallic particles and for d ≳ λ.

**Validity.** Homogeneous spheres; tested against miepython for x ≤ 20 (fixtures) and for |m x| up to ≈ 78 in the
starting-index check; the algorithm itself has no upper limit; medium air.

**Tests.** (1) Mie → Rayleigh for x = 0.01, 0.05 (Q_sca relative error < 1e-3 where |m|x ≤ 0.1; error falls as x²). (2) Bohren–Huffman
example m = 1.55, x = 5.213: Q_sca = 3.105 (4 s.f.); at the book's exact x = 2π·0.525/0.6328 = 5.21282:
Q_sca = 3.10543, Q_back = 2.92534 (corrected 2026-12-09; the draft mixed the two). (3) A grid of
fixtures from miepython 3.4 (m ∈ {1.5, 1.5+0.1i, 3.9+0.02i, 0.2+3.0i}, x ∈ {0.1, 1, 5, 20}) for Q_ext,
Q_sca, Q_back and S₁, S₂ at 5 angles, relative tolerance 1e-6. (4) Optical theorem consistency:
Q_ext = (4/x²) Re S(0).

### 5.4 Optical constants (materials.js)

Tabulated n, κ from the refractiveindex.info database (CC0), each entry traced to its primary
source, interpolated linearly in wavelength on a 5 nm grid from 190 to 700 nm. Proposed primary
sources (final choice recorded in a data table with ranges):

| Material | Source used (as implemented) | Covers | Gap and fallback |
|---|---|---|---|
| Si (crystalline) | Aspnes & Studna, PRB 27, 985 (1983) | 206.6–826.6 nm | 190–205 nm from Franta et al. (25 °C tabulation, same database); flagged |
| SiO₂ (fused silica) | Malitson, JOSA 55, 1205 (1965) Sellmeier | 210–6700 nm | 190–205 nm Sellmeier extrapolated (Sellmeier gives 1.5608 at 193 nm; the 5 nm grid interpolates to 1.5609); κ = 0; flagged |
| Cu | Johnson & Christy, PRB 6, 4370 (1972) | 187.9–1937 nm | none (sparse: 49 points) |
| W | Weaver, Olson & Lynch, PRB 12, 1293 (1975) | 44–4110 nm | none (Rakić 1998 starts at 248 nm, so not used) |
| PMMA (organic, D13) | Zhang et al. tabulation (400–19 942 nm) | 400–700 nm of the grid | none used: below 400 nm `index()` refuses PMMA and the sandbox disables it (D13). Extrapolated grid values remain in the generated data file but are never returned. |

(Updated 2026-12-09 to the entries actually used; generator: `tools/optics/build_materials.py`.)

Tests: interpolation reproduces table nodes exactly; Si at 633 nm gives R ≈ 0.35 at normal
incidence (E11).

### 5.5 Thin films: transfer-matrix method (tmm.js)

Characteristic-matrix formulation for a stack of homogeneous, isotropic layers (Born & Wolf §1.6;
Macleod, *Thin-Film Optical Filters*, Ch. 2). For layer j with index ñ_j and thickness d_j:
δ_j = (2π/λ) ñ_j d_j cos θ_j, admittances η_j = ñ_j cos θ_j (s) or ñ_j / cos θ_j (p),
M_j = [[cos δ_j, −i sin δ_j/η_j], [−i η_j sin δ_j, cos δ_j]],
[B; C] = (Π M_j) [1; η_sub], r = (η₀B − C)/(η₀B + C), R = |r|²,
T = 4η₀ Re(η_sub)/|η₀B + C|² (non-magnetic media).   (E11)
Snell's law in complex form gives cos θ_j with the branch Im(ñ_j cos θ_j) ≥ 0.

Units: thickness nm, angle rad. Valid: planar, laterally homogeneous, coherent within each film
(films ≪ coherence length; true for nm films even with broadband light).

**Tests.** (1) Lossless stacks: R + T = 1 within 1e-12 for random stacks, s and p, 0–80°.
(2) Quarter-wave single layer at normal incidence: R = [(n₀n_s − n₁²)/(n₀n_s + n₁²)]²;
MgF₂ (1.38) on glass (1.52): R = 0.0126. (3) Half-wave layer is absent (R equals bare substrate).
(4) Bare Si at 633 nm (ñ = 3.882 + 0.019i): R = 0.3485. (5) Brewster angle on glass: R_p = 0.

**Fringe period.** For a film of index n on a substrate at normal incidence, reflectance repeats
every Δt = λ/(2n): SiO₂ at 532 nm → 182 nm; at 266 nm → 88.7 nm. This is why die-to-die thickness
variation produces colour noise, and why a band averages it out (stage 9, experiment 4).

### 5.6 Polarisation (jones.js)

Jones vectors and matrices (Hecht, Ch. 8). Linear polariser at θ:
P(θ) = [[cos²θ, sinθcosθ], [sinθcosθ, sin²θ]]; retarder of phase Γ with fast axis at θ:
R(θ)·diag(1, e^{iΓ})·R(−θ). Ideal, achromatic elements (stated).

**Pattern polarisation model (labelled approximation).** A sub-resolution line/space grating is
represented, for its *zero-order (specular) reflectance*, by an anisotropic effective layer
(form birefringence: Rytov's effective-medium result, treated in Born & Wolf's chapter on the optics
of crystals):
ε_TE = f ε₁ + (1 − f) ε₂ (E parallel to lines), 1/ε_TM = f/ε₁ + (1 − f)/ε₂ (E perpendicular),
used in E11 to get r_TE and r_TM. Valid only for pitch ≪ λ (zero-order regime, pitch < λ/(1 + NA)
for no propagating diffraction orders): stated. For pitches where diffraction orders enter the
pupil, the scalar thin-mask model (§5.2) applies per polarisation channel, with r_TE and r_TM of the
line and space stacks; edge effects of metal lines (wire-grid behaviour) are only captured through
the effective medium in the sub-λ regime. This is the most approximate part of the model and the
limitations panel says so.

**Imaging with polarisation.** The field is propagated as two scalar channels (x, y) through
polariser → wafer (diagonal in line coordinates) → analyser; the detected intensity is
|analyser · E|² summed over source points and wavelengths. Cost ×2.

**Tests.** Malus: I(θ) = cos²θ for polariser + analyser; crossed polarisers → 0; half-wave plate at
θ rotates linear polarisation by 2θ (22.5° → 45°); quarter-wave at 45° converts linear to circular
(equal amplitudes, 90° phase); Jones matrices of lossless elements are unitary; effective medium
reduces to the material when f → 1 and f → 0.

### 5.7 Noise

Per pixel: N_ph = Poisson(η · I · N_full), with N_full = electrons at unit reflectance (illustrative
"light level"), η = 1 (absorbed into N_full); read noise Gaussian σ_r e⁻; averaging F frames by
summing F independent draws then dividing (so σ falls as 1/√F, exactly, not by formula).
Wafer noise is **not** added analytically: it arises from the per-die film thickness and LER
realisations through the imaging model.

SNR of a defect: SNR = ΔS / √(σ²_shot + σ²_read + σ²_wafer)   (E16), where ΔS is the noiseless
defect signal in the difference image (peak over its footprint) and the σ terms are measured on the
difference image in the defect's care area. σ_wafer is reported separately by computing the
difference image with shot and read noise off.

Poisson sampling: Knuth's method for mean < 30, normal approximation with continuity above
(standard; same as the SEM module).

**Tests.** Sample mean and variance of 10⁶ Poisson draws within 1 % (and within 5 standard errors; the rounding of the λ ≥ 30 normal branch adds 1/12 to the variance) for means 0.5, 5, 50, 5000;
F-frame average variance = σ²/F within 3 % (20 000 pixels: about 3 standard errors).

### 5.8 Detection

Reference image: single neighbour D = T − L; double arbitration: flag where |T − L| > t and
|T − R| > t with the same sign; median of N: D = T − median(R₁…R_N)   (E17).
Alignment: dies are rendered on a common grid; an optional sub-pixel misregistration (control,
default 0) is applied with an FFT phase ramp and removed by phase correlation before
subtraction, to illustrate why alignment matters.
Threshold: per care area, t = k σ̂ with σ̂ = 1.4826 · median|D − median D| (robust MAD estimate
of a Gaussian σ)   (E18). Detections: 8-connected components of |D| > t. Capture: a component
overlapping the pixels where the defect's own noiseless contribution (die with defect − the same
die imaged without it) is at least half its peak, inside the PSF-dilated footprint. Nuisance:
every other component. Defect in a reference die: a detection there is a "ghost" and counted as
nuisance. SNR (E16) uses that noiseless contribution as ΔS and σ̂ of the same difference image that
sets the threshold (T − L for double arbitration).

**Additions made in step 4 (not in the approved draft).** (1) *Die-to-die intensity
normalisation* (default on, toggle in the UI): per care area the reference is mapped to the test
die by the least-squares gain and offset before subtraction. Without it a 1–3 nm film-thickness
difference shifts every pixel of the array, the whole array becomes one connected detection and
the comparison is meaningless; real die-to-die comparison applies an equivalent correction.
(2) *Guard band*: pixels within one PSF radius (0.61 λ/NA_c) of the array/logic boundary and of the
simulation window's periodic seam are not inspected. Mixed-area pixels at the boundary differ die
to die (as in real recipes, where care areas avoid region edges); the seam is a numerical
artefact. (3) The alignment/misregistration control was **not** implemented: dies are rendered on
one grid with zero misregistration.
ROC (P4): sweep k; capture probability from 50 independent shot/read noise draws on the fixed
noiseless images; nuisance count averaged over the same draws. Wafer-noise realisations are fixed
per session (re-imaging 50 times is too slow), and the plot says so.

**Tests.** MAD of 10⁵ Gaussian samples = σ within 2 %; double arbitration rejects a defect present
in one reference die; median-of-3 with a defect in one reference recovers the test defect.

### 5.9 Throughput

Time per wafer t = A_insp / (p² · R_pix) + t_oh; WPH = 3600 / t   (E20).
A_insp = inspected fraction × 70 686 mm² (300 mm wafer area, π·150²); p pixel size; R_pix pixel rate
(sensor line rate × pixels per line), **illustrative default 1 × 10¹⁰ pixels/s**; t_oh overhead
(load, align, focus map) **illustrative 60 s**. Swath width and scan speed are displayed as derived
quantities for the illustrative sensor. The readout emphasises *relative* throughput (∝ p² when
scanning dominates).
Valid: scan-limited, no re-scans, constant speed.
Test: p = 50 nm, full wafer, R_pix = 10¹⁰ s⁻¹ → 2827 s scanning → 1.25 WPH; halving p quarters WPH
when overhead is negligible.

### 5.10 Classification and review (stage 12 only)

Purity = DOI/(DOI + nuisance); expected number of review images to see k DOIs = k/purity
(random sampling, E21). Conceptual only; no classifier is implemented in the sandbox. The page
describes rule-based and ML classification generically.

### 5.11 Performance plan

Cost per full image (as implemented): (source points 13 BF / 16 DF / 7 OS) × (wavelengths 7–15)
× (output channels 1–2, 4 for the particle die when unpolarised) × (dies 3 or 1 + N, plus one
defect-free copy of the defect die) inverse FFTs of 128² (~1 ms each). Measured in Chromium
(single-core worker): see the step 4 section of the test report; all full recomputes ≤ 2.7 s. Plan: (1) run in a Web
Worker; (2) object spectra computed once per die/λ/channel and reused across source points (index
shifts); (3) previews at 128², 1 wavelength, 9 source points (~50 ms); (4) cache noiseless images,
so noise, threshold, k, care-area and reference changes do not re-image; (5) the FFT from
`src/tem/sim.js` is generalised and moved to `src/core/fft.js`. If the full model is still too slow
on a typical laptop, I will reduce the default wavelength samples to 5 and tell you.

### 5.12 Stated limitations (shown on the page)

Scalar imaging (no vector focusing or rigorous EM such as RCWA/FDTD); thin-mask pattern model
without topography; effective-medium polarisation model valid only for sub-wavelength pitch;
spherical particles with a first-order substrate correction; ideal aberration-free optics in the
sandbox; illustrative source spectrum, sensor and throughput parameters; procedural specimens; not
a model of any commercial tool.

---

## 6. Quality control

1. **Unit tests** (`tests/optics/*.test.js`, `npm test` → `node --test`): all tests listed under
   E4–E20, plus the Airy-zero, DoF-scaling, Mie, TMM, Jones, Poisson, √N, MAD and arbitration tests.
   Reported as a pass/fail table after each implementation step.
2. **Units check**: each equation in §5 carries units; a table in the QC report confirms both sides
   agree dimensionally (done by hand and in a short review pass).
3. **Independent review**: after implementation, a separate agent re-derives each equation from
   this spec without seeing the code, then compares with code and tests; mismatches reported.
4. **Numerical sanity table**: §7.
5. **Browser checks**: production build, Playwright screenshots at 1440×900 and 390×844 of hero,
   every stage, the sandbox in five states; console must be error-free; sandbox preview latency and
   full-recompute time measured and reported.
6. **Content check**: grep for vendor names and for numbers not traceable to §5 or labelled
   illustrative; report the result.

---

## 7. Numerical sanity table (hand-computed; tests must reproduce)

| Quantity | Inputs | Expected |
|---|---|---|
| R (E4) | λ 266 nm, NA 0.90 | 180.3 nm |
| R | λ 193 nm, NA 0.90 | 130.8 nm |
| R | λ 532 nm, NA 0.50 | 649.0 nm |
| DoF exact (E5) | λ 266, NA 0.90 | 235.8 nm |
| DoF paraxial λ/NA² | λ 266, NA 0.90 | 328.4 nm |
| DoF exact / paraxial | λ 266, NA 0.50 | 992.7 / 1064 nm |
| DoF ratio NA 0.45 → 0.90 | exact | 5.27× smaller (paraxial: 4×) |
| Nyquist pixel (E8) | λ 266, NA 0.90 | 73.9 nm |
| x, Rayleigh Q_sca (E9) | d 20 nm, λ 266, m 1.5 | x = 0.2362, Q_sca = 7.18 × 10⁻⁴, σ_sca = 0.226 nm² |
| DF signal ratio (E10) | d 40 vs 20 nm, Rayleigh | 64× |
| BF signal ratio (E10) | d 40 vs 20 nm, small-defect | 8× |
| Mie (BH example) | m 1.55, x 5.213 (book: x 5.21282) | Q_sca = 3.105 (book x: 3.10543) |
| Quarter-wave AR (E11) | 1.38 on 1.52, normal | R = 1.26 % |
| Bare Si | 633 nm, ñ 3.882+0.019i | R = 34.85 % |
| Fringe period | SiO₂ on Si, 532 nm / 266 nm | 182 nm / 88.7 nm |
| Malus (E14) | θ 60° | I/I₀ = 0.25 |
| Half-wave plate | axis 22.5° | rotation 45° |
| Shot + read noise (E16) | 10⁴ e⁻, σ_r 10 e⁻ | σ = 100.5 e⁻ |
| Averaging | F = 4 | σ/2 |
| Throughput (E20, illustrative) | p 50 nm, R_pix 10¹⁰/s, t_oh 60 s | 1.25 WPH |
| Poisson yield (E1) | D₀ 0.1 cm⁻², A 1 cm² | Y = 0.905 |

---

## 8. Sources

- D. Sam Leng, *Materials Characterization: Introduction to Microscopic and Spectroscopic Methods*,
  2nd ed., Wiley-VCH, 2013, Ch. 1 (Light microscopy). Equation numbers to be confirmed (D14).
- M. Born and E. Wolf, *Principles of Optics*, 7th ed., Cambridge, 1999.
- J. W. Goodman, *Introduction to Fourier Optics*, 4th ed., W. H. Freeman, 2017.
- C. F. Bohren and D. R. Huffman, *Absorption and Scattering of Light by Small Particles*, Wiley,
  1983.
- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., CRC Press, 2018.
- E. Hecht, *Optics*, 5th ed., Pearson, 2017.
- D. B. Murphy and M. W. Davidson, *Fundamentals of Light Microscopy and Electronic Imaging*, 2nd ed.,
  Wiley-Blackwell, 2013.
- C. H. Stapper, "Modeling of integrated circuit defect sensitivities", IBM J. Res. Dev. 27, 549
  (1983).
- M. N. Polyanskiy, refractiveindex.info database (CC0), with the primary sources in §5.4.
- S. Prahl, miepython 3.4 (reference values for tests only; not shipped).

---

## 9. Implementation plan after approval

1. Physics modules + tests (`physics`, `mie`, `tmm`, `jones`, `materials`, noise, detection,
   throughput) → test report.
2. Imaging worker + specimen + sandbox → screenshots + timing → report.
3. Stages + 3D instrument + page registration + hub entry → screenshots → report.
4. Independent review pass, QC report, and the plain-language "How it works" explainer
   (`docs/optical-inspection-explainer.md`), every default number traced to its equation.
