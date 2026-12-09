#!/usr/bin/env python3
"""Generate Mie reference values for tests/optics/mie.test.js with miepython 3.4 (S. Prahl).

Usage: python make_mie_fixtures.py > tests/optics/fixtures/mie-miepython.json

Conventions (documented so the JS tests compare like with like):
- miepython's default time convention is e^{+iωt}, so absorbing indices are written m = n − iκ.
  The JS port uses Bohren & Huffman's e^{−iωt}, m = n + iκ. Fixtures store the index in the
  JS (n + iκ) form; miepython is called with the complex conjugate.
- Under conjugation of the time convention the complex amplitudes S1, S2 are complex conjugates;
  fixtures store them converted to the Bohren–Huffman (e^{−iωt}) convention.
- S1_S2 is called with norm='wiscombe' (scale factor 1). That is the normalisation of Bohren &
  Huffman's book, in which the optical theorem reads Qext = (4/x²) Re S(0) and a small sphere has
  S(0) = -i x³ (m²-1)/(m²+2). Note: miepython's option named 'bohren' divides the amplitudes by 1/2
  (they come out twice as large) and does NOT satisfy that optical theorem; it is not used.
  Efficiencies (Qext, Qsca, Qback, g) do not depend on these conventions.
"""
import json
import numpy as np
import miepython as mp

CASES_M = [(1.5, 0.0), (1.5, 0.1), (3.9, 0.02), (0.2, 3.0)]
CASES_X = [0.1, 1.0, 5.0, 20.0]
ANGLES_DEG = [0, 45, 90, 135, 180]

out = {'generator': f'miepython {mp.__version__ if hasattr(mp, "__version__") else "?"}', 'convention': 'BH e^{-iwt}, m = n + ik, S normalised so Qext = 4/x^2 Re S(0) (miepython norm=wiscombe)', 'cases': []}
mu = np.cos(np.radians(ANGLES_DEG))
for n, k in CASES_M:
    for x in CASES_X:
        m_mp = complex(n, -k)
        qext, qsca, qback, g = (float(v) for v in mp.efficiencies_mx(m_mp, x))
        s1, s2 = mp.S1_S2(m_mp, x, mu, norm='wiscombe')
        s1, s2 = np.conj(s1), np.conj(s2)
        out['cases'].append({'m': [n, k], 'x': x, 'qext': qext, 'qsca': qsca, 'qback': qback, 'g': g,
                             'angles_deg': ANGLES_DEG,
                             'S1': [[float(v.real), float(v.imag)] for v in s1],
                             'S2': [[float(v.real), float(v.imag)] for v in s2]})
print(json.dumps(out, indent=1))
