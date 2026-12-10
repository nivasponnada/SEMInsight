# How OptiInsight works — one page

For Srinivas, to study before showing it. Equation ids (E…) refer to
`docs/optical-inspection-spec.md` §5.

## The idea in four sentences
An optical inspector cannot *see* a 20 nm defect: its resolution is about 180 nm (E4). It can still
*detect* it, because the defect disturbs the light over one blur spot, and comparing that spot with
the same spot on neighbouring dies cancels the pattern (E17). Whether the disturbance is found
depends on its size against three kinds of noise: photon shot noise, sensor read noise, and,
usually dominant, real die-to-die differences in the wafer itself (E16). The threshold then trades
missed defects against false alarms (E18), and the pixel size trades sensitivity against
wafers per hour (E20).

## How the virtual inspector computes an image
1. **Wafer → reflectance map.** Each region (Cu line, SiO₂ space, W contact) gets a complex
   reflection coefficient from the film stack beneath it by the transfer-matrix method (E11). The
   pattern is treated as flat (decision D4).
2. **Light → many tilted plane waves.** The illumination is a disc of directions (brightfield,
   σ = 0.8 → NA_ill = 0.72 at NA 0.9) or a ring just outside the collection NA (darkfield). Each
   direction is imaged coherently and the intensities are added: partially coherent Abbe imaging
   (E12).
3. **Objective → pupil filter.** Only spatial frequencies within NA/λ pass; defocus adds the phase
   −kΔz(1 − cos θ) (E12, E5).
4. **Particle → Mie scattering.** The particle's scattered field for every illumination and
   collection direction comes from Mie theory (§5.3), with the wafer reflecting both the light
   reaching the particle and the light it scatters (first-order substrate correction, D3).
5. **Detector → pixels and noise.** The image is integrated over each pixel (sinc transfer),
   converted to electrons, given Poisson shot noise and Gaussian read noise, and averaged over
   frames (σ/√F).
6. **Comparison → detections.** The test die is compared with its neighbours (single, double
   arbitration or median of N, E17). Each care area gets its own threshold k·σ̂ from the robust
   noise estimate (E18). Connected regions above threshold are detections: captures if they sit on
   the defect, nuisance otherwise.
7. **Broadband.** The calculation repeats at 7–15 wavelengths chosen by Gauss–Legendre quadrature
   (D7) and the images are added; thin-film fringes average out, which lowers die-to-die noise.

## Every default number, traced

| Default | Value | Where it comes from |
|---|---|---|
| Wavelength | 266 nm (generic laser line) | control default; not any tool's spec |
| NA | 0.9 | control default (dry objectives reach ~0.95) |
| Resolution R | 0.61 × 266 / 0.9 = **180.3 nm** | E4 |
| Depth of field | exact λ/[2(1 − cos α)] = **235.8 nm**; paraxial λ/NA² = 328.4 nm | E5 (exact is 0.718 × paraxial at NA 0.9) |
| Nyquist pixel | 266 / (4 × 0.9) = **73.9 nm**; default pixel 50 nm is finer | E8 |
| Brightfield illumination | σ = 0.8 → NA_ill = 0.72; 13 source directions (full model) | §5.2 |
| Darkfield | ring 0.80–0.90 NA, collection capped at 0.75 | D6, `illumination()` |
| Default particle | SiO₂, 80 nm: x = π·80/266 = **0.945** | E9; SiO₂ stays within 10 % of Rayleigh up to x ≈ 1.06, but the code always uses full Mie |
| Small-particle scaling | darkfield ∝ d⁶/λ⁴ (40 vs 20 nm: **64×**); brightfield ∝ d³/λ² (**8×**); measured slopes 5.89 and 2.93 | E9, E10 |
| Film | SiO₂ 100 nm on Si; fringe period λ/2n = 266/(2 × 1.50) = **88.7 nm** | E11 |
| Die-to-die film variation | σ_t = 1 nm | control default (illustrative) |
| Light level | 20 000 e⁻ at unit reflectance | illustrative |
| Read noise, frames | 5 e⁻, 4 frames → noise halves | E16, §5.7 |
| Example noise | 10⁴ e⁻ with 10 e⁻ read noise → σ = √(10⁴ + 10²) = **100.5 e⁻** | E16 |
| Thresholds | k = 5 (array), 7 (logic); σ̂ = 1.4826 × MAD | E18 |
| Reference | double arbitration | E17 |
| Throughput | full wafer 70 686 mm², 50 nm pixel, 10¹⁰ px/s, 60 s overhead → **1.25 WPH**; 150 nm pixel → 9.6 WPH (7.7×) | E20 (pixel rate and overhead illustrative) |
| Yield example | D₀ 0.1 cm⁻², 1 cm² die → **90.5 %** | E1 |

## Three questions to expect, and the short answers
- **"Why does brightfield still see 20 nm particles if scattering falls as d⁶?"** Because the
  brightfield signal is the interference between the particle's field and the specular reflection,
  which scales with the field amplitude ∝ d³, not the intensity ∝ d⁶ (E10).
- **"Why broadband?"** Film thickness varies a little from die to die; at one wavelength that moves
  you along a steep thin-film fringe and looks like a defect everywhere. A band averages several
  fringes, so the reflectance barely changes with thickness (E11, experiment 4).
- **"What is this model not?"** Scalar, flat-pattern, first-order particle–substrate, generic
  parameters: a teaching model of the physics and trade-offs, not a simulation of any commercial
  tool (spec §5.12).
