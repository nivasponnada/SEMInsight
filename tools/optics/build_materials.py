#!/usr/bin/env python3
"""Build src/optics/materials-data.js from the refractiveindex.info database.

Usage:  python3 -I tools/optics/build_materials.py <path-to-database/data> > src/optics/materials-data.js

The database (https://github.com/polyanskiy/refractiveindex.info-database, CC0) is read as data only.
Each material is sampled on a 5 nm grid from 190 to 700 nm by linear interpolation in wavelength of
the chosen tabulation, or by evaluating the dispersion formula. Grid points outside a source's
measured range are filled from a secondary source or extrapolated, and flagged.
"""
import json, os, sys
import yaml

GRID = [190 + 5 * i for i in range(103)]  # nm, 190..700


def load(base, rel):
    with open(os.path.join(base, rel)) as fh:
        return yaml.safe_load(fh)


def tab(d):
    """Return sorted (wl_nm, n, k) from tabulated nk / n / k blocks."""
    n_rows, k_rows = {}, {}
    for blk in d['DATA']:
        t = blk['type']
        rows = [list(map(float, r.split())) for r in blk['data'].strip().split('\n')]
        if t == 'tabulated nk':
            for r in rows:
                n_rows[r[0]] = r[1]; k_rows[r[0]] = r[2]
        elif t == 'tabulated n':
            for r in rows: n_rows[r[0]] = r[1]
        elif t == 'tabulated k':
            for r in rows: k_rows[r[0]] = r[1]
    return sorted((w * 1000, n_rows[w], k_rows.get(w, 0.0)) for w in n_rows)


def interp(rows, wl):
    if wl < rows[0][0] - 1e-9 or wl > rows[-1][0] + 1e-9:
        return None
    for (w0, n0, k0), (w1, n1, k1) in zip(rows, rows[1:]):
        if w0 <= wl <= w1:
            t = 0.0 if w1 == w0 else (wl - w0) / (w1 - w0)
            return n0 + t * (n1 - n0), k0 + t * (k1 - k0)
    return rows[-1][1], rows[-1][2]


def malitson(wl_nm):
    """Malitson (1965) Sellmeier for fused silica, wavelength in um (formula 1 of the database)."""
    c = [0, 0.6961663, 0.0684043, 0.4079426, 0.1162414, 0.8974794, 9.896161]
    x = wl_nm / 1000
    s = 1 + c[0]
    for i in range(1, len(c), 2):
        s += c[i] * x * x / (x * x - c[i + 1] ** 2)
    return s ** 0.5


def sultanova_pmma(wl_nm):
    """Sultanova et al. (2009) PMMA fit, formula 2 coefficients read from the database file."""
    raise NotImplementedError


def formula2(coeffs, wl_nm):
    x = wl_nm / 1000
    s = 1 + coeffs[0]
    for i in range(1, len(coeffs), 2):
        s += coeffs[i] * x * x / (x * x - coeffs[i + 1])
    return s ** 0.5


def build(base):
    out = {}
    # --- Si: Aspnes & Studna 1983 (206.6-826.6 nm); below that, Franta et al. (25 C) tabulation.
    asp = tab(load(base, 'main/Si/nk/Aspnes.yml'))
    fra = tab(load(base, 'main/Si/nk/Franta-25C.yml'))
    n, k, flag = [], [], []
    for wl in GRID:
        v = interp(asp, wl)
        if v is None:
            v = interp(fra, wl); flag.append(1)
        else:
            flag.append(0)
        n.append(v[0]); k.append(v[1])
    out['Si'] = dict(name='Silicon (crystalline)', n=n, k=k, flag=flag,
                     source='D. E. Aspnes, A. A. Studna, Phys. Rev. B 27, 985 (1983); 190-205 nm from D. Franta et al. (25 C tabulation), refractiveindex.info',
                     primaryRange=[206.6, 826.6],
                     note='Grid points below 206.6 nm come from a different dataset (Franta 25 C) and are flagged.')
    # --- SiO2: Malitson 1965 Sellmeier (210-6700 nm); below 210 nm the formula is extrapolated (k = 0).
    n, k, flag = [], [], []
    for wl in GRID:
        n.append(malitson(wl)); k.append(0.0); flag.append(1 if wl < 210 else 0)
    out['SiO2'] = dict(name='Silicon dioxide (fused silica)', n=n, k=k, flag=flag,
                       source='I. H. Malitson, J. Opt. Soc. Am. 55, 1205 (1965), Sellmeier formula, refractiveindex.info',
                       primaryRange=[210, 6700],
                       note='Sellmeier formula extrapolated below 210 nm (flagged); absorption (k) not modelled, k = 0. Thermal or deposited oxide differs slightly from fused silica.')
    # --- Cu: Johnson & Christy 1972 (187.9-1937 nm).
    jc = tab(load(base, 'main/Cu/nk/Johnson.yml'))
    n, k, flag = [], [], []
    for wl in GRID:
        v = interp(jc, wl); n.append(v[0]); k.append(v[1]); flag.append(0)
    out['Cu'] = dict(name='Copper', n=n, k=k, flag=flag,
                     source='P. B. Johnson, R. W. Christy, Phys. Rev. B 6, 4370 (1972), refractiveindex.info',
                     primaryRange=[187.9, 1937],
                     note='Sparse tabulation (49 points); linearly interpolated.')
    # --- W: Weaver, Olson, Lynch 1975 (44-4110 nm), crystalline tungsten.
    we = tab(load(base, 'main/W/nk/Weaver.yml'))
    n, k, flag = [], [], []
    for wl in GRID:
        v = interp(we, wl); n.append(v[0]); k.append(v[1]); flag.append(0)
    out['W'] = dict(name='Tungsten', n=n, k=k, flag=flag,
                    source='J. H. Weaver, C. G. Olson, D. W. Lynch, Phys. Rev. B 12, 1293 (1975), refractiveindex.info',
                    primaryRange=[44.3, 4110],
                    note='Single source covering the whole grid (Rakic 1998 starts at 248 nm).')
    # --- PMMA: Zhang et al. tabulation (400-19942 nm); below 400 nm the Sultanova formula is extrapolated with k = 0.
    zh = tab(load(base, 'organic/(C5H8O2)n - poly(methyl methacrylate)/nk/Zhang-Tomson.yml'))
    sul = load(base, 'organic/(C5H8O2)n - poly(methyl methacrylate)/nk/Sultanova.yml')
    coeffs = list(map(float, sul['DATA'][0]['coefficients'].split()))
    assert sul['DATA'][0]['type'] == 'formula 2', sul['DATA'][0]['type']
    # Shift the extrapolated formula so it meets the tabulation continuously at 400 nm.
    off = interp(zh, 400)[0] - formula2(coeffs, 400)
    n, k, flag = [], [], []
    for wl in GRID:
        v = interp(zh, wl)
        if v is None:
            n.append(formula2(coeffs, wl) + off); k.append(0.0); flag.append(1)
        else:
            n.append(v[0]); k.append(v[1]); flag.append(0)
    out['PMMA'] = dict(name='PMMA (stand-in for organic residue)', n=n, k=k, flag=flag,
                       source='X. Zhang et al. (Zhang-Tomson tabulation, 400-19942 nm); below 400 nm N. Sultanova et al., Acta Phys. Pol. A 116, 585 (2009) dispersion formula extrapolated, refractiveindex.info',
                       primaryRange=[400, 19942],
                       note='Below 400 nm the index is an extrapolation and k = 0 although PMMA absorbs strongly in the deep UV (below roughly 250 nm). Flagged as uncertain.')
    return out


def main():
    base = sys.argv[1]
    data = build(base)
    for m in data.values():
        m['n'] = [round(v, 5) for v in m['n']]
        m['k'] = [round(v, 5) for v in m['k']]
    print('// Generated by tools/optics/build_materials.py from the refractiveindex.info database (CC0).')
    print('// Do not edit by hand. Grid: 190-700 nm in 5 nm steps. flag = 1 marks extrapolated or secondary-source points.')
    print('export const GRID_NM = ' + json.dumps(GRID) + ';')
    print('export const MATERIAL_DATA = ' + json.dumps(data, indent=1) + ';')


if __name__ == '__main__':
    main()
