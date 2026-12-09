# OptiInsight physics modules — test report (step 3)

Date: 2026-12-09 · Branch: `claude/optical-inspection` · Command: `npm test` (`node --test 'tests/**/*.test.js'`, Node 22.23)

**Result: 54 tests, 54 pass, 0 fail.** `npx vite build` succeeds. The TEM page's FFT and image simulation
give byte-identical output on a fixed input before and after moving the FFT to `src/core/fft.js`
(checked with a one-off comparison script; not a committed test).

Scope: pure physics only (`src/optics/physics.js`, `mie.js`, `tmm.js`, `jones.js`, `materials.js`,
`noise.js`, `detect.js`, `src/core/fft.js`). The imaging-model tests of spec §5.2 (computed PSF zero,
Parseval through the pupil, darkfield of a mirror) belong to step 4 and are not yet implemented.

## 1. Sanity table (spec §7) — computed values

| Quantity | Inputs | Expected (spec) | Computed | Tolerance | Test | Result |
|---|---|---|---|---|---|---|
| J₁ first zero | numeric root | 3.8317 | 3.83171 | 1e-4 | physics: E4 Airy | pass |
| Airy coefficient v₁/2π | | 0.6098 | 0.60983 | 1e-4 | physics: E4 Airy | pass |
| R | 266 nm, NA 0.90 | 180.3 nm | 180.29 nm | 0.05 nm | physics: E4 R | pass |
| R | 193 nm, NA 0.90 | 130.8 nm | 130.81 nm | 0.05 nm | physics: E4 R | pass |
| R | 532 nm, NA 0.50 | 649.0 nm | 649.04 nm | 0.05 nm | physics: E4 R | pass |
| DoF exact | 266 nm, NA 0.90 | 235.8 nm | 235.77 nm | 0.05 nm | physics: E5 | pass |
| DoF paraxial | 266 nm, NA 0.90 | 328.4 nm | 328.40 nm | 0.05 nm | physics: E5 | pass |
| DoF exact / paraxial | 266 nm, NA 0.50 | 992.7 / 1064 nm | 992.73 / 1064 nm | 0.05 nm | physics: E5 | pass |
| exact/paraxial ratio | NA 0.90 | 0.718 | 0.7179 | 5e-4 | physics: E5 | pass |
| DoF ratio NA 0.45 → 0.90 | exact / paraxial | 5.27 / 4 | 5.2735 / 4 | 0.005 / 1e-12 | physics: E5 scaling | pass |
| DoF · NA²/λ | NA 0.01, 0.001 | → 1 | 1 ± <1e-4 | 1e-4 | physics: E5 scaling | pass |
| Nyquist pixel | 266 nm, NA 0.90 | 73.9 nm | 73.89 nm | 0.05 nm | physics: E8 | pass |
| x | d 20 nm, λ 266 nm | 0.2362 | 0.2362 | 1e-4 | physics: E9 | pass |
| Rayleigh Q_sca | d 20, λ 266, m 1.5 | 7.18e-4 | 7.1813e-4 | rel 1e-3 | physics: E9 | pass |
| σ_sca | same | 0.226 nm² | 0.2256 nm² | rel 1e-3 | physics: E9 | pass |
| DF / BF ratio | d 40 vs 20 nm | 64 / 8 | 64 / 8 | 1e-9 | physics: E10 | pass |
| Mie (BH example) | m 1.55, x 5.213 | 3.105 | 3.10500 | 4 s.f. | mie: BH example | pass |
| Mie (BH exact) | m 1.55, x 5.21282 | 3.10543, Q_back 2.92534 | 3.10543, 2.92534 | 5 d.p. | mie: BH Appendix A | pass |
| Quarter-wave AR | 1.38 on 1.52 | 1.26 % | 1.2601 % (= formula to 1e-12) | 0.005 % | tmm: quarter-wave | pass |
| Bare Si 633 nm | ñ 3.882+0.019i | 34.85 % | 34.850 % | 5e-5 | tmm: bare Si | pass |
| Bare Si 633 nm | table ñ 3.8823+0.0196i | ≈34.85 % | 34.853 % | 2e-3 | tmm: bare Si | pass |
| Fringe period | SiO₂, 532 / 266 nm | 182 / 88.7 nm | 182.10 / 88.68 nm | 0.5 / 0.1 nm | physics: E11 | pass |
| Malus | 60° | 0.25 | 0.2500 | 1e-12 | physics: E14, jones: Malus | pass |
| Half-wave plate | axis 22.5° | 45° | 45.000° | 1e-9° | jones: HWP | pass |
| Shot + read noise | 10⁴ e⁻, σ_r 10 | 100.5 e⁻ | 100.499 e⁻ | 0.01 | physics: E16 | pass |
| Averaging | F = 4 | σ/2 | 0.50 ± 0.02 (measured) | 0.02 | noise: averaging | pass |
| Throughput (illustrative) | p 50 nm, 10¹⁰ px/s, 60 s | 1.25 WPH | 1.2468 WPH (scan 2827.4 s) | 0.005 | physics: E20 | pass |
| Poisson yield | D₀ 0.1 cm⁻², 1 cm² | 0.905 | 0.9048 | 5e-4 | physics: E1 | pass |
| Maréchal | W_rms = λ/14 | S ≥ 0.8 | 0.8176 | — | physics: E6 | pass |

## 2. All tests

| Suite | Test | What it checks | Reference | Tolerance | Result |
|---|---|---|---|---|---|
| fft | 1D FFT matches a direct DFT | radix-2 against O(N²) DFT, N = 16 | DFT definition | 1e-12 | pass |
| fft | delta, round trip, Parseval (64 × 32) | non-square 2D, inverse scaling, energy | Parseval's theorem | 1e-12 | pass |
| fft | non-power-of-two rejected | input validation | — | — | pass |
| jones | Malus | polariser + analyser, 0–90° | Malus's law | 1e-14 | pass |
| jones | crossed polarisers | zero transmission | — | 1e-30 | pass |
| jones | half-wave plate | rotation by 2θ at 10°, 22.5°, 30°; intensity kept | Hecht ch. 8 | 1e-9° | pass |
| jones | quarter-wave plate at 45° | linear → circular (equal amplitude, 90° phase) | Hecht ch. 8 | 1e-14 | pass |
| jones | unitarity | M†M = I for retarders and rotation | — | 1e-14 | pass |
| jones | effective medium | f → 1, f → 0 limits; n_TE > n_TM (dielectric); finite with Cu | Rytov | 1e-14 | pass |
| materials | grid | 190–700 nm, 5 nm, 103 points | — | exact | pass |
| materials | values | finite, n > 0, κ ≥ 0, sources present, all 5 materials | — | — | pass |
| materials | interpolation | nodes exact; midpoint = mean | — | 1e-12 | pass |
| materials | flags | Si < 206.6, SiO₂ < 210, PMMA < 400 nm flagged; Cu, W at 193 not | §3 below | — | pass |
| materials | spot values | SiO₂ 193 nm 1.5609 (≈1.560), 532 nm 1.4607; Si 633 nm 3.88+0.02i | Malitson; Aspnes & Studna | 0.003 / 0.001 / 0.01 | pass |
| mie | Rayleigh limit | Q_sca within 1e-3 where x ≤ 0.05, \|m\|x ≤ 0.1; error ratio x 0.05/0.01 ≈ 25 (∝ x²); Q_abs ≈ 4x Im L | B&H eq. 5.8 | 1e-3, 20–30, 2e-2 | pass |
| mie | BH example | x 5.213 → 3.105 | B&H App. A (rounded x) | 4 s.f. | pass |
| mie | BH Appendix A | x 5.21282 → Q_sca 3.10543, Q_back 2.92534 | B&H App. A | 5 d.p. | pass |
| mie | miepython fixtures | 16 cases (m ∈ {1.5, 1.5+0.1i, 3.9+0.02i, 0.2+3i} × x ∈ {0.1, 1, 5, 20}): Q_ext, Q_sca, Q_back, g, S1, S2 at 0/45/90/135/180° | miepython 3.4 | rel 1e-8 (achieved ≤ 1.1e-10) | pass |
| mie | optical theorem | Q_ext = (4/x²) Re S(0); S1(0) = S2(0); S1(π) = −S2(π); Q_sca ≤ Q_ext | B&H ch. 4 | 1e-10 | pass |
| mie | x = 100 | finite, Q_ext ≈ 2 (extinction paradox) | — | 1.9–2.3 | pass |
| noise | deterministic seed | same seed → same sequence | — | exact | pass |
| noise | Poisson mean/variance | λ = 0.5, 5, 50, 5000; 10⁵ draws | Poisson | 5 SE (+1/12 rounding term for λ ≥ 30) | pass |
| noise | averaging | variance ÷ F for F = 1, 4, 16 (shot + read) | — | 3 % | pass |
| noise | MAD | σ̂ of 10⁵ Gaussian samples (σ = 3) | 1.4826 MAD | 2 % | pass |
| detect | single vs median-of-3 | single-neighbour false call from reference defect; median rejects it | E17 | exact | pass |
| detect | double arbitration | flags test-die defect only | E17 | exact | pass |
| detect | components / classify | 8-connectivity (diagonal joins), capture and nuisance counts | — | exact | pass |
| detect | adaptive thresholds | per-area σ̂ (1 and 4) and t = kσ̂ | E18 | 3 % | pass |
| physics | E1, E3, E4 (×2), E5 (×2), E6, E7, E8, E9, E10, E11, E14, E16, E20, E21 | see §1 | spec §7 | see §1 | pass |
| physics | Gauss–Legendre exactness | ∫x^k for k ≤ 2N−1, N = 7, 11, 15; Σw = 2 | quadrature theory | 1e-12 | pass |
| physics | adaptive band nodes | N(n_fr) for 0, 1, 1.01, 2, 3, 10 → 7, 7, 8, 11, 15, 15; n_fr 1.667 → N 10; weights sum 1; symmetric; Δλ = 0 → 1 node; n_fr 40 → "approximate" | spec §5.2 | exact / 1e-13 | pass |
| tmm | R + T = 1 | 300 random lossless stacks (1–6 layers), s and p, 0–80°, 200–700 nm | energy conservation | 1e-12 | pass |
| tmm | quarter-wave | formula and 1.26 % | Macleod ch. 2 | 1e-12 | pass |
| tmm | half-wave absentee | equals bare absorbing substrate | Macleod ch. 2 | 1e-12 | pass |
| tmm | bare Si 633 nm | formula 0.3485; TMM with no layers = Fresnel; table value | Fresnel | 5e-5 / 1e-14 / 2e-3 | pass |
| tmm | Brewster | R_p(θ_B) = 0 on glass | Fresnel | 1e-20 | pass |
| tmm | normal incidence | R_s = R_p | — | 1e-14 | pass |
| tmm | thick absorbing layer | 2 µm Si on SiO₂ at 300 nm, 23° → bare-Si R (checks complex Snell branch and sign) | — | 1e-9 | pass |
| tmm | total internal reflection | glass → air at 60°: R = 1, s and p | — | 1e-12 | pass |

## 3. Optical constants used (`src/optics/materials-data.js`)

Generated by `tools/optics/build_materials.py` from a clone of the refractiveindex.info database
(CC0, commit e6d15e3 of `polyanskiy/refractiveindex.info-database`). Grid 190–700 nm, 5 nm.

| Material | Source | Measured range | Grid points flagged | Notes |
|---|---|---|---|---|
| Si | Aspnes & Studna 1983 | 206.6–826.6 nm | 190–205 nm (from Franta et al., 25 °C tabulation) | Join at 205/210 nm: 1.058+2.852i → 1.081+2.980i |
| SiO₂ | Malitson 1965 Sellmeier | 210–6700 nm | 190–205 nm (extrapolated) | κ = 0 everywhere; fused silica, not thermal oxide |
| Cu | Johnson & Christy 1972 | 187.9–1937 nm | none | sparse (49 points), linear interpolation |
| W | Weaver, Olson & Lynch 1975 | 44–4110 nm | none | Rakić (1998) starts at 248 nm, so Weaver was chosen |
| PMMA | Zhang et al. (Zhang–Tomson tabulation) | 400–19 942 nm | 190–395 nm (extrapolated) | below 400 nm: Sultanova (2009) formula offset to meet the table; κ = 0 although PMMA absorbs in the deep UV |

## 4. Discrepancies and spec corrections

1. **Bohren–Huffman example value (spec §5.3, §7).** The draft paired x = 5.213 with the book's
   Q_sca = 3.1054. The book's value is for x = 2π·0.525/0.6328 = 5.21282; at x = 5.213 the value is
   3.1050. Both are now tested separately; the spec is corrected.
2. **Rayleigh-limit test condition (spec §5.3 test 1).** "x = 0.01, 0.05, error < 1e-3" fails for the
   high-index case m = 3.9+0.02i at x = 0.05 (error 2.3e-3) because |m|x = 0.195 is outside the
   Rayleigh regime (E9 requires |m|x ≪ 1). This is physics, not a code error. The test now applies
   the 1e-3 bound where |m|x ≤ 0.1 and checks that the error falls as x² (measured ratio 25.1 for
   x 0.05 → 0.01). Spec updated.
3. **Mie series details (spec §5.3).** Two deviations from the book's BHMIE, both documented in the
   code and spec: (a) Wiscombe's term count x + 4.05x^{1/3} + 2 instead of 4x^{1/3}; (b) the downward
   D_n recurrence starts |mx|/2 further out than the book's max(n_max, |mx|) + 15, because the book's
   start gave a 1.2e-5 relative error in Q_back at m = 3.9+0.02i, x = 20 (|mx| = 78). After (b), all
   fixtures agree with miepython to ≤ 1.1e-10.
4. **miepython normalisation naming (reference caveat, not a spec error).** miepython's `norm='bohren'`
   multiplies S1, S2 by 2 relative to the Bohren & Huffman book convention and does not satisfy
   Q_ext = (4/x²) Re S(0). Fixtures use `norm='wiscombe'`, which matches the book and the optical
   theorem. Documented in `tools/optics/make_mie_fixtures.py`.
5. **Materials (spec §5.4).** W uses Weaver (1975), not Rakić, because Rakić starts at 248 nm. The
   PMMA gap is wider than the spec implied: no DUV data, so 190–395 nm is extrapolated with κ = 0
   (flagged). Spec table updated.
6. **Not yet tested:** the imaging-model checks of spec §5.2 (step 4).
