"""Reproduce the band-sampling error table of spec §5.2 (decision D7).

Assumptions (stated in the spec): single SiO2 film on Si at normal incidence, refractive indices
held constant across the band (SiO2 n = 1.47, Si n = 4.0 + 0.05i), film thickness t = 0..500 nm in
1 nm steps, flat spectral weight. Reference: the band average from 2001 equally spaced wavelengths.
Metric: max over t of |dR̄/dt - dR̄_ref/dt| divided by max over t of |dR̄_ref/dt|, where R̄ is the
band-averaged reflectance (the thickness sensitivity drives die-to-die "colour" noise).
Run: python3 tools/optics/band_sampling_check.py   (needs numpy)
"""
import numpy as np

N1, NS = 1.47, 4.0 + 0.05j
T = np.linspace(0, 500, 501)


def refl(t, lam):
    r01 = (1 - N1) / (1 + N1)
    r12 = (N1 - NS) / (N1 + NS)
    ph = np.exp(2j * 2 * np.pi * N1 * t[:, None] / lam[None, :])
    r = (r01 + r12 * ph) / (1 + r01 * r12 * ph)
    return np.abs(r) ** 2


def avg(lam, w):
    return refl(T, lam) @ w


def err(c, width, lam, w):
    ref = avg(np.linspace(c - width / 2, c + width / 2, 2001), np.full(2001, 1 / 2001))
    a = avg(lam, w)
    dref, da = np.gradient(ref, T), np.gradient(a, T)
    return 100 * np.abs(da - dref).max() / np.abs(dref).max()


def even(c, width, n):  # equally spaced, end points included
    return np.linspace(c - width / 2, c + width / 2, n), np.full(n, 1 / n)


def gauss(c, width, n):
    x, w = np.polynomial.legendre.leggauss(n)
    return c + x * width / 2, w / 2


if __name__ == "__main__":
    print("band (nm)      | even N=7 | GL N=7 | GL N=11 | GL N=15 | fringe cycles n_fr | adaptive N | cycles/node")
    for c, width in [(300, 20), (300, 100), (450, 200), (300, 200), (250, 200)]:
        nfr = 2 * N1 * 500 * width / c ** 2
        nad = min(15, max(7, int(np.ceil(4 * nfr)) + 3))
        row = [err(c, width, *even(c, width, 7))] + [err(c, width, *gauss(c, width, n)) for n in (7, 11, 15)]
        print(f"{c:>4} ± {width / 2:>5.0f}    | " + " | ".join(f"{v:6.1f} %" for v in row)
              + f" | {nfr:6.2f} | {nad:>2} ({err(c, width, *gauss(c, width, nad)):.1f} %) | {nfr / nad:.2f}")
