// Die-to-die detection (spec §5.8). Pure functions on Float64Array images of width w, height h.

/** Median of an array (copy, sort). */
export function median(a) {
  const s = Float64Array.from(a).sort(), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
}
/**
 * E18 Robust noise estimate σ̂ = 1.4826 · median|D − median D| (MAD). For Gaussian noise σ̂ → σ.
 * `mask` (optional Uint8Array) restricts the estimate to a care area.
 */
export function madSigma(D, mask) {
  const v = mask ? D.filter((_, i) => mask[i]) : D;
  const m = median(v);
  return 1.4826 * median(v.map((x) => Math.abs(x - m)));
}
/** E17 Single-neighbour difference D = T − R. */
export const diffSingle = (T, R) => T.map((t, i) => t - R[i]);
/** E17 Median-of-N reference: D = T − median(R₁ … R_N) pixel-wise. */
export function diffMedian(T, refs) {
  const out = new Float64Array(T.length), buf = new Float64Array(refs.length);
  for (let i = 0; i < T.length; i++) {
    for (let k = 0; k < refs.length; k++) buf[k] = refs[k][i];
    buf.sort();
    const n = buf.length, m = n % 2 ? buf[(n - 1) / 2] : 0.5 * (buf[n / 2 - 1] + buf[n / 2]);
    out[i] = T[i] - m;
  }
  return out;
}
/**
 * E17 Double arbitration: a pixel is flagged when |T − L| > t and |T − R| > t with the same sign.
 * Returns { D, flags } where D is the smaller-magnitude difference (signed) and flags a Uint8Array.
 * t may be a number or a per-pixel Float64Array.
 */
export function arbitrate(T, L, R, t) {
  const n = T.length, D = new Float64Array(n), flags = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = T[i] - L[i], b = T[i] - R[i], th = typeof t === 'number' ? t : t[i];
    D[i] = Math.abs(a) < Math.abs(b) ? a : b;
    flags[i] = Math.abs(a) > th && Math.abs(b) > th && Math.sign(a) === Math.sign(b) ? 1 : 0;
  }
  return { D, flags };
}
/** Threshold |D| > t (t number or per-pixel array). */
export function threshold(D, t) {
  const f = new Uint8Array(D.length);
  for (let i = 0; i < D.length; i++) f[i] = Math.abs(D[i]) > (typeof t === 'number' ? t : t[i]) ? 1 : 0;
  return f;
}
/** Per-pixel threshold t = k σ̂_area for each care area (areas: Uint8Array of area ids; k per id). */
export function adaptiveThreshold(D, areas, kById) {
  const t = new Float64Array(D.length), ids = [...new Set(areas)];
  const sig = {};
  for (const id of ids) {
    const mask = areas.map((a) => (a === id ? 1 : 0));
    sig[id] = madSigma(D, mask);
  }
  for (let i = 0; i < D.length; i++) t[i] = kById[areas[i]] * sig[areas[i]];
  return { t, sigma: sig };
}
/** 8-connected components of a binary image. Returns { labels: Int32Array, count, sizes }. */
export function components(flags, w, h) {
  const labels = new Int32Array(w * h).fill(0), sizes = [0];
  let count = 0;
  const stack = [];
  for (let start = 0; start < w * h; start++) {
    if (!flags[start] || labels[start]) continue;
    count++; sizes.push(0);
    stack.push(start); labels[start] = count;
    while (stack.length) {
      const p = stack.pop(); sizes[count]++;
      const x = p % w, y = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (flags[q] && !labels[q]) { labels[q] = count; stack.push(q); }
      }
    }
  }
  return { labels, count, sizes };
}
/**
 * Classify detections against the injected defect footprint (Uint8Array mask).
 * Capture: any component overlapping the footprint. Nuisance: every other component.
 */
export function classify(flags, w, h, footprint) {
  const { labels, count } = components(flags, w, h);
  const hit = new Set();
  if (footprint) for (let i = 0; i < labels.length; i++) if (footprint[i] && labels[i]) hit.add(labels[i]);
  return { captured: hit.size > 0, nuisance: count - hit.size, components: count, labels };
}
