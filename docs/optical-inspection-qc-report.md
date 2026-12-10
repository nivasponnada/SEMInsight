# OptiInsight — quality-control report

Branch `claude/optical-inspection` · 2026-12-10 · Not merged into the default (deploying) branch.

This report states what was verified, against what, and what was not. Detailed per-test values are
in `docs/optical-inspection-test-report.md`; equations and their sources are in
`docs/optical-inspection-spec.md`.

## 1. What was built

| Part | Files |
|---|---|
| Physics (pure, no DOM) | `src/optics/physics.js`, `mie.js`, `tmm.js`, `jones.js`, `materials.js`, `materials-data.js`, `noise.js`, `detect.js`, shared `src/core/fft.js` |
| Imaging and specimen | `src/optics/specimen.js`, `imaging.js`, `imaging.worker.js`, `inspect.js` |
| Virtual inspector | `src/optics/sandbox.js` |
| Journey | `src/optics/stages.js` (12 stages), `src/optics/scene.js` (generic 3D inspector), `src/pages/optics.js`, `optics.html` |
| Site registration | `src/core/modules.js` (fifth module), `src/pages/hub.js` (card, comparison column, question-matrix row, counts), `public/sitemap.xml`, `vite.config.js` |
| Tools | `tools/optics/build_materials.py`, `make_mie_fixtures.py`, `band_sampling_check.py` |
| Tests | `tests/optics/*.test.js` (`npm test`) |

## 2. Unit tests — 74 of 74 pass

| Area | Tests | Checked against |
|---|---|---|
| Closed-form optics (E1, E3–E8, E20, E21) | Airy first zero 0.6098 λ/NA (numeric J₁ root); R = 180.3 / 130.8 / 649.0 nm; DoF exact 235.8 nm and paraxial 328.4 nm at 266 nm, NA 0.9, ratio 0.718; DoF·NA² → λ; Nyquist 73.9 nm; throughput 1.25 WPH; yield 0.905 | §7 sanity table (hand-computed; re-computed independently by the reviewer) |
| Rayleigh / Mie (E9, E10) | Mie → Rayleigh at x = 0.01, 0.05 (where \|m\|x ≤ 0.1), error ∝ x²; m = 1.5 Rayleigh −1.0 % at x = 0.5 and +7.2 % at x = 1.0; per-material 10 % crossover at 266 nm (SiO₂ x ≈ 1.06, Cu 0.73, W 0.32, Si 0.29); Bohren–Huffman example Q_sca 3.10543, Q_back 2.92534 (x = 5.21282); 48 miepython 3.4 fixtures (Q_ext, Q_sca, Q_back, S₁, S₂) to ≤ 1.1 × 10⁻¹⁰; optical theorem | Bohren & Huffman Appendix A; miepython 3.4 run offline (`norm='wiscombe'`) |
| Thin films (E11) | R + T = 1 for random lossless stacks (s, p, 0–80°); quarter-wave AR 1.26 %; half-wave absentee; bare Si at 633 nm 34.85 %; Brewster R_p = 0 | analytic results (Born & Wolf §1.6; Macleod Ch. 2) |
| Polarisation (E14) | Malus; crossed = 0; λ/2 at 22.5° → 45°; λ/4 at 45° → circular; unitarity; effective-medium limits f → 0, 1 | Jones calculus (Hecht Ch. 8) |
| Noise and detection (E16–E18) | Poisson mean and variance within 1 % (10⁶ draws) at means 0.5, 5, 50, 5000; σ/√F averaging; MAD → σ; double arbitration; median-of-3 | statistics |
| Imaging (E12, §5.2–5.3, §5.6) | PSF first zero 180 nm (expected 180.3); Parseval; ±Δz symmetry; darkfield of a flat film = 0; **defocus sign pinned** (−kΔz(1 − cos θ)); particle collected power = Mie value 197.013 nm² to 10⁻⁴; BF/DF small-particle slopes 2.93 / 5.89 (expected 3 / 6); **substrate correction matches the image-dipole result (1 + r e^{2ika})²** for r = −1, 0.5, 1; **pixel box transfer = sinc(πfp) exactly**; broadband lowers film-thickness die-to-die difference (2.45 × 10⁻² → 6.16 × 10⁻³); sub-λ lines form-birefringent | analytic limits; Mie; image-dipole model |
| Detection on rendered images | double arbitration rejects a reference-die defect; median-of-3 recovers it; **gain/offset normalisation exact per care area**; **capture half-peak mask**; robust per-area thresholds | constructed cases |
| Band sampling (D7) | Gauss–Legendre exact to degree 2N − 1; adaptive N rule; **approximate-band warning reachable** (300 ± 100 nm, 500 nm film); **band clamped to 190–700 nm** | `tools/optics/band_sampling_check.py` |
| Materials | grid nodes reproduced exactly; finite; κ ≥ 0; PMMA refused below 400 nm | refractiveindex.info entries (§5 below) |

Bold items were added after the independent review.

## 3. Independent review and resolution

A separate agent re-derived every equation from the spec without seeing the code (phase 1), then
compared spec, derivation, code and tests (phase 2). Result: 44 items — 28 OK, 5 mismatch,
4 untested, 7 notes. All 21 rows of the sanity table matched its hand calculations.

| Finding | Resolution |
|---|---|
| Spec defocus sign written as e^{+ikΔz(1−cos θ)}; code correct; no test would catch a flip | Spec corrected to e^{−ikΔz(1−cos θ)} with the convention stated; sign-pinning test added |
| Spec said Rayleigh is "7 % low" at x = 1 and promised a per-material crossover test that did not exist | Wording corrected (+7.2 % high); crossover test added, values written into the spec |
| Spec claimed 24–48 grid points across the pupil radius | Corrected to the measured 11–18 (17.3 for BF at NA 0.9) |
| Poisson test allowed ±20 % at low means against a 1 % spec | Rounding allowance only for λ ≥ 30; 10⁶ draws; 1 % asserted at every mean |
| Experiment 6 text said "ninefold" throughput | Corrected to 7.7× with the 60 s overhead (9× scan-only) |
| Untested: substrate correction, normalisation and capture mask, pixel sinc transfer, E2 | Tests added (table above) |
| Band-sampling warning could never fire; error table not reproducible | Warning redefined at 0.25 fringe cycles per node (reachable); `band_sampling_check.py` reproduces the table; assumptions stated in the spec |
| Minor: Sellmeier value at 193 nm, particle illumination phase, "tested to x = 100", F-frame tolerance, unused equation ids, report title | All corrected in the spec / report |

Found during integration (not in the review): the band controls allowed a band reaching 100 nm,
below the 190 nm data floor, where the optical constants were silently held constant. Fixed: the
band is clamped to 190–700 nm with an on-screen note, and tested.

## 4. Performance (step 4 measurements, headless Chromium, software GL)

| Configuration | Preview | Full recompute |
|---|---|---|
| Single λ (266 nm), BF, 3 dies | 100 ms | 0.64 s |
| Broadband 7 λ, BF, 3 dies | 143 ms | 1.65 s |
| Broadband 7 λ + polariser/analyser + median of 7 | 180 ms | 1.70 s |
| Broadband 7 λ, unpolarised sub-λ lines + median of 7 | 330 ms | 2.68 s |

All within the 4 s budget. Noise, threshold, reference and care-area changes reuse cached images.
Not measured on real GPUs or phones.

## 5. Browser checks (production build, `vite preview`, Playwright)

- **Desktop 1440 × 900:** hero, all 12 stages (t = i + 0.5), virtual inspector, applications
  section, and the hub with the new Optics card. Zero console errors.
- **Phone 390 × 844:** hero, stages 1, 7 and 10, virtual inspector, applications section. Zero
  console errors. One horizontal overflow (187 px, from the applications table) was found and fixed;
  re-check shows none.
- **Other pages** (`index`, `sem`, `tem`, `xrd`, `semiconductor`, `fab`) load with zero console
  errors after the engine, FFT and hub changes.
- Contact sheets: `/tmp/claude-0/-home-user-SEMInsight/4cb52d1f-d905-5837-a06a-f58d3afb5e7e/scratchpad/optics-final/final-desktop.png`
  and `final-phone.png` (scratchpad, not in the repository).

## 6. Content check

- `grep` for KLA, Applied Materials, Hitachi, Lasertec, ASML, Zeiss, Nikon, Olympus, Tencor and
  product names across `src/optics/`, `src/pages/optics.js`, `optics.html` and the spec: **no
  matches**.
- No wavelength, NA, pixel size, sensor or throughput is attributed to any real tool. Generic laser
  lines (193, 266, 355, 532 nm) are presented as generic. Illustrative values are labelled on the
  page: source spectrum and DUV transmission edges, plasma temperature range, objective focal length
  and Abbe number in stage 5, electron counts and read noise, logic-area noise multiplier, pixel rate
  10¹⁰ px/s and 60 s overhead, and the stage-12 capture–nuisance curves.
- Industry statements are the cautious generic ones listed in spec §3.

## 7. Known limitations (also shown on the page)

Scalar imaging (no vector focusing or rigorous electromagnetics such as RCWA/FDTD); flat thin-mask
pattern model without topography; effective-medium polarisation model valid only for sub-wavelength
pitch; spherical particles with a first-order substrate correction (no multiple scattering or
near-field coupling); ideal aberration-free optics in the sandbox; 128² grid per die window;
illustrative source, sensor and throughput parameters; procedural specimens; SiO₂ below 210 nm and
Si below 206.6 nm from extrapolated or secondary data (flagged); PMMA only at ≥ 400 nm; no
misregistration control (alignment is described, not simulated). Not a model of any commercial tool.

## 8. Not verified

Performance on real hardware and touch devices; every combination of controls (spot-checked, not
exhaustive); the absolute accuracy of the effective-medium polarisation model against rigorous
grating solutions; book equation and section numbers (listed in `docs/citations-to-verify.md` for
Srinivas to check).
