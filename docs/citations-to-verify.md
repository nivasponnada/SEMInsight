# Citations to verify before sharing (decision D14)

I could not open these books in the build environment. Each line says what to check. Journal
references for optical-constant data were checked against the refractiveindex.info entries used.

| # | Where used | Reference as cited | What to check |
|---|---|---|---|
| 1 | Stage 4 key point; spec E5 note | Leng, *Materials Characterization*, 2nd ed., Ch. 1 — "Eq. 1.5": reflected-light brightness ∝ NA⁴/M² | The equation number and that it is stated for reflected (epi) illumination. The page currently cites "Leng, Ch. 1" plus Murphy & Davidson, so it stays correct if the number differs. |
| 2 | Spec E5 note | Leng Ch. 1 depth-of-field formula with a detector term (n·e/(M·NA)) | Whether Leng gives this form and its exact symbols; the page uses the quarter-wave form and only mentions the detector term. |
| 3 | Spec E3 | Born & Wolf, 7th ed., §4.5 (sine condition) | Section number. |
| 4 | Spec E4 | Born & Wolf §8.5.2 (circular aperture) and §8.6.2 (resolving power) | Section numbers; the value 0.61 (first zero of J₁ at 3.8317) is verified by test. |
| 5 | Spec E5 | Born & Wolf §8.8 (light distribution near focus) | Section number; the quarter-wave depth-of-field derivation is shown in the spec. |
| 6 | Spec E6 | Born & Wolf Ch. 9 (tolerance on aberrations / Maréchal); Mahajan, *Optical Imaging and Aberrations*, Part II | Chapter; that Maréchal's λ/14 rms criterion is given there. |
| 7 | Spec E11 | Born & Wolf §1.6 (stratified media); Macleod Ch. 2 | Section and chapter numbers. |
| 8 | Spec §5.6 | Born & Wolf, form birefringence in the chapter on optics of crystals (Rytov) | Exact section (likely in Ch. 15 of the 7th ed.). |
| 9 | Spec E7 | Hecht, *Optics*, 5th ed., Ch. 6 (chromatic aberration, Abbe number) | Chapter. |
| 10 | Spec §5.6 | Hecht Ch. 8 (Jones calculus) | Chapter. |
| 11 | Spec E8, E12 | Goodman, *Introduction to Fourier Optics*, 4th ed., Ch. 6 (OTF cut-off 2NA/λ) and Ch. 7 | Chapter numbers in the 4th edition. |
| 12 | Spec E9 | Bohren & Huffman (1983) Eq. 5.8 (Rayleigh Q_sca), Appendix A (BHMIE), example m = 1.55, x = 5.21282 | Equation number. The example values Q_sca 3.10543 and Q_back 2.92534 are reproduced by the code and by miepython. |
| 13 | Spec E9 | Jackson, *Classical Electrodynamics*, §10.1 | Section number (3rd ed.). |
| 14 | Spec E1 | Stapper, IBM J. Res. Dev. 27, 549 (1983) | Volume and page. |
| 15 | Spec E10 | Lindfors et al., Phys. Rev. Lett. 93, 037401 (2004) | That this is the interferometric-scattering paper intended; marked "to be checked" in the spec. |
| 16 | Stage 4, 6 | Murphy & Davidson, *Fundamentals of Light Microscopy and Electronic Imaging*, 2nd ed. | Chapter on objectives (NA, brightness) and on polarisation/DIC, if you want page numbers. |

Data sources (checked against the database entries): Aspnes & Studna, Phys. Rev. B 27, 985 (1983)
(Si; 190–205 nm from Franta et al.); Malitson, J. Opt. Soc. Am. 55, 1205 (1965) (SiO₂); Johnson &
Christy, Phys. Rev. B 6, 4370 (1972) (Cu); Weaver, Olson & Lynch, Phys. Rev. B 12, 1293 (1975) (W);
Zhang et al. tabulation (PMMA, ≥ 400 nm only).
