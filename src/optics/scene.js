// OptiInsight 3D scene: a generic, half-sectioned reflected-light wafer inspector.
// Vendor-neutral and schematic: no dimension corresponds to any commercial tool.
//
// Layout (world units, y up): wafer surface at y = 0 on a scanning stage; vertical imaging column on
// the y axis (objective, back focal plane, beamsplitter, analyser, tube lens, line sensor); horizontal
// Köhler illumination arm along +x at the beamsplitter height (plasma lamp, collector, aperture and
// field diaphragms, relay lens, polariser, waveplate). The section plane is z = 0 (z > 0 is the cover).
import { Scene3D, THREE, V3, lerp, TAU } from '../core/scene3d.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const Y = { wafer: 0, front: 0.34, bfp: 1.74, bs: 2.7, ana: 3.35, tube: 3.9, sensor: 5.4 };
const X = { bulb: 5.65, coll: 4.75, ap: 4.1, field: 3.3, relay: 2.55, pol: 1.9, wp: 1.4 };
const LIFT = { y: 3.2, z: -2.6 }; // optics moved up and back for wafer-level views
const ILL = '#c9b8ff'; // broadband illumination (violet-white)
const IMG = '#8fe9ff'; // imaging path
const SCA = '#ffc730'; // scattered light
const DIE = { w: 26, h: 33 }; // mm, for the wafer map texture (illustrative die size)

const BASE = { closed: 0, lift: 0, light: 1, lamp: 1, bf: 1, df: 0, pol: 0, kohler: 0, chroma: 0, na: 0, particle: 1, scatter: 0, scan: 0, wm: 0, spec: 0 };
const st = (o) => ({ ...BASE, ...o });
// Exemplar defects drawn at fixed wafer positions so labels point at real markers (world x, z).
const EX = { killer: [-0.9, -0.6], nuisance: [0.8, 0.5], review: [0.3, -1.2] };

export class OpticsScene extends Scene3D {
  build() {
    const M = this.M;
    this.lensMat = new THREE.MeshPhysicalMaterial({ color: 0xcfe9ff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.42, clearcoat: 1, clearcoatRoughness: 0.03, emissive: 0x1b3346, emissiveIntensity: 0.45, side: THREE.DoubleSide, depthWrite: false });
    this.lensCut = this._std(0xd8efff, { roughness: 0.2, metalness: 0, transparent: true, opacity: 0.55 });
    this.irisMat = this._std(0x3a3633, { roughness: 0.5, metalness: 0.6, emissive: new THREE.Color('#ffb347'), emissiveIntensity: 0 });

    this.optics = new THREE.Group(); this.root.add(this.optics);
    this.opticsCover = new THREE.Group(); this.cover.add(this.opticsCover);
    // horizontal arm: local y = world x (rotation z = −90°), origin on the column axis at beamsplitter height
    const armK = new THREE.Group(); armK.position.set(0, Y.bs, 0); armK.rotation.z = -Math.PI / 2; this.optics.add(armK);
    const armC = new THREE.Group(); armC.position.set(0, Y.bs, 0); armC.rotation.z = -Math.PI / 2; this.opticsCover.add(armC);
    const col = (p, m, c) => this._revG(p, m, c, this.optics, this.opticsCover);
    const arm = (p, m, c) => this._revG(p, m, c, armK, armC);
    // biconvex lens: two spherical caps (sag t/2 − e/2 at the rim) joined by a short cylindrical edge,
    // sampled densely so the surfaces and the section face read as smooth curves
    const lens = (at, R, t, onArm) => {
      const e = Math.min(0.036, t * 0.3), h = (t - e) / 2, rc = (R * R + h * h) / (2 * h), N = 28, p = [];
      for (let i = 0; i <= N; i++) { const r = (R * i) / N; p.push([r, at + e / 2 + h - (rc - Math.sqrt(rc * rc - r * r))]); }
      for (let i = N; i >= 0; i--) { const r = (R * i) / N; p.push([r, at - e / 2 - h + (rc - Math.sqrt(rc * rc - r * r))]); }
      const keep = onArm ? armK : this.optics, cov = onArm ? armC : this.opticsCover;
      this._arc(p, this.lensMat, this.lensCut, Math.PI / 2, Math.PI, keep, 72);
      this._arc(p, this._coverMat(this.lensMat), null, -Math.PI / 2, Math.PI, cov, 72);
    };
    const ring = (at, ri, ro, h, mat, onArm) => (onArm ? arm : col)([[ri, at - h], [ro, at - h], [ro, at + h], [ri, at + h]], mat, M.cut);

    // ---------------------------------------------------------------- lamp housing (on the arm)
    // Generic laser-sustained-plasma (LSP) lamp, as described in the public literature: a pump laser is
    // folded down through a dichroic mirror and focused into a xenon bulb at the lower focus F1 of an
    // ellipsoidal reflector; the reflector images the plasma towards the upper focus F2, and the dichroic
    // turns the broadband light into the illumination arm while transmitting the pump wavelength.
    const L = this.lsp = { x: X.bulb, f1: Y.bs - 1.35, f2: Y.bs + 0.15, a: 0.95, yp: Y.bs + 0.95 };
    L.c = (L.f2 - L.f1) / 2; L.b = Math.sqrt(L.a * L.a - L.c * L.c); L.yc = L.f1 + L.c; L.top = L.f1 + 0.45;
    const rEll = (y) => L.b * Math.sqrt(Math.max(0, 1 - ((y - L.yc) / L.a) ** 2));
    // materials: machined dark housing, lighter section faces, anodised hardware, tungsten, polished reflector, quartz
    const LB = this._std(0x34312f, { roughness: 0.42, metalness: 0.65 });
    const LC = this._std(0x6c6660, { roughness: 0.72, metalness: 0.2 });
    const AN = this._std(0x1c1b1a, { roughness: 0.32, metalness: 0.55 });
    const TW = this._std(0xa9abb0, { roughness: 0.26, metalness: 1 });
    this.reflMat = new THREE.MeshPhysicalMaterial({ color: 0xc4c9d1, metalness: 1, roughness: 0.08, clearcoat: 0.6, clearcoatRoughness: 0.05, envMapIntensity: 1.5, emissive: new THREE.Color('#5c4aa0'), emissiveIntensity: 0, side: THREE.DoubleSide });
    const quartz = new THREE.MeshPhysicalMaterial({ color: 0xeef2ff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, ior: 1.46, envMapIntensity: 2, side: THREE.DoubleSide, depthWrite: false });
    const dichMat = new THREE.MeshPhysicalMaterial({ color: 0xc9bbff, roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.36, clearcoat: 1, iridescence: 0.8, iridescenceIOR: 1.6, envMapIntensity: 2, emissive: new THREE.Color('#5b44c8'), emissiveIntensity: 0.2, side: THREE.DoubleSide, depthWrite: false });
    const mirrorMat = new THREE.MeshPhysicalMaterial({ color: 0xf2f2f4, metalness: 1, roughness: 0.04, envMapIntensity: 2.6 });
    // sectioned solids of revolution about the lamp axis (vertical) and about horizontal axes (ports)
    const grp = (x, y, horiz) => { const k = new THREE.Group(), c = new THREE.Group(); k.position.set(x, y, 0); c.position.set(x, y, 0); if (horiz) { k.rotation.z = c.rotation.z = -Math.PI / 2; } this.optics.add(k); this.opticsCover.add(c); return [k, c]; };
    const [lampK, lampC] = grp(L.x, 0, false);
    const [portK, portC] = grp(0, L.yp, true);
    const rev = ([k, c], p, mat, cap = LC, seg = 72) => { this._arc(p, mat, cap, Math.PI / 2, Math.PI, k, seg); this._arc(p, this._coverMat(mat), null, -Math.PI / 2, Math.PI, c, seg); };
    const lensIn = (gc, at, R, t) => {
      const e = Math.min(0.03, t * 0.3), h = (t - e) / 2, rc = (R * R + h * h) / (2 * h), N = 28, p = [];
      for (let i = 0; i <= N; i++) { const r = (R * i) / N; p.push([r, at + e / 2 + h - (rc - Math.sqrt(rc * rc - r * r))]); }
      for (let i = N; i >= 0; i--) { const r = (R * i) / N; p.push([r, at - e / 2 - h + (rc - Math.sqrt(rc * rc - r * r))]); }
      rev(gc, p, this.lensMat, this.lensCut);
    };
    const ringP = (ri, ro, y0, y1, ch = 0.008) => [[ri, y0], [ro - ch, y0], [ro, y0 + ch], [ro, y1 - ch], [ro - ch, y1], [ri, y1]];

    // lower body: thick machined cup around the reflector, chamfered, with a flange and a water-cooling jacket
    // The body is built from four solids of revolution around an annular coolant channel (r 0.58–0.66,
    // y 1.0–1.55) so the channel shows as a cavity in the section, with lighter cut faces around it.
    const rIn = (y) => Math.max(0.1, rEll(y) + 0.045), CH = { r0: 0.58, r1: 0.66, y0: 1.0, y1: 1.55 };
    const innerBetween = (ya, yb) => { const o = []; for (let i = 0; i <= 32; i++) { const y = lerp(ya, yb, i / 32); o.push([rIn(y), y]); } return o; };
    rev([lampK, lampC], [[0.1, 0.7], [0.62, 0.7], [0.7, 0.78], [0.7, CH.y0], [0.1, CH.y0]], LB);
    rev([lampK, lampC], [[rIn(CH.y0), CH.y0], [CH.r0, CH.y0], [CH.r0, CH.y1], ...innerBetween(CH.y1, CH.y0)], LB);
    rev([lampK, lampC], [[CH.r1, CH.y0], [0.7, CH.y0], [0.7, CH.y1], [CH.r1, CH.y1]], LB);
    rev([lampK, lampC], [[rIn(CH.y1), CH.y1], [0.7, CH.y1], [0.7, 1.7], [0.8, 1.71], [0.81, 1.72], [0.81, 1.845], [0.8, 1.855], ...innerBetween(1.855, CH.y1)], LB);
    // coolant: a translucent water fill in the channel (back half only, so the cut shows it) and animated flow
    const water = this._std(0x3f8fd0, { transparent: true, opacity: 0.32, roughness: 0.1, metalness: 0, depthWrite: false, emissive: new THREE.Color('#1d4f80'), emissiveIntensity: 0.3 });
    const wf = this._arc([[CH.r0 + 0.004, CH.y0 + 0.004], [CH.r1 - 0.004, CH.y0 + 0.004], [CH.r1 - 0.004, CH.y1 - 0.004], [CH.r0 + 0.004, CH.y1 - 0.004]], water, water, Math.PI / 2, Math.PI, lampK, 72);
    wf.children.forEach((m) => { m.renderOrder = 6; });
    this.coolant = this._points(70, '#7fd4ff', 0.03);
    this.coolant.st.forEach((p, i) => { p.a = Math.PI + (i / 70) * Math.PI; p.y = lerp(CH.y0 + 0.06, CH.y1 - 0.06, (i * 0.618) % 1); p.r = lerp(CH.r0 + 0.015, CH.r1 - 0.015, (i * 0.381) % 1); });
    this.coolCH = { ...CH, x: L.x };
    // inlet (cool, blue hose) and outlet (warm hose) fittings on the far side, so they stay out of the cutaway
    const fit = (phi, y, hoseCol) => {
      const d = V3(Math.cos(phi), 0, Math.sin(phi)), at = (r, dy = 0) => V3(L.x + d.x * r, y + dy, d.z * r);
      this._rod(at(0.68), at(0.84), 0.04, this.M.steel, this.optics);
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.06, 6), AN); nut.position.copy(at(0.8)); nut.quaternion.setFromUnitVectors(V3(0, 1, 0), d); this.optics.add(nut);
      this._rod(at(0.84), at(1.12, -0.12), 0.048, this._std(hoseCol, { roughness: 0.55, metalness: 0.05 }), this.optics);
    };
    fit(-Math.PI / 2 - 0.5, 1.12, 0x2f7de0);
    fit(-Math.PI / 2 + 0.5, 1.43, 0xd8643a);
    // polished ellipsoidal reflector (F1 at the plasma, F2 above, folded by the dichroic)
    const rin = []; for (let i = 0; i <= 64; i++) { const y = lerp(L.yc - L.a + 0.08, L.top, i / 64); rin.push([Math.max(0.06, rEll(y)), y]); }
    rev([lampK, lampC], [...rin, ...rin.slice().reverse().map(([r, y]) => [r + 0.03, y])], this.reflMat, LC, 96);
    // electrode stem with ceramic insulator and a mounting plate under the lamp
    rev([lampK, lampC], [[0.0, 0.7], [0.094, 0.7], [0.094, 0.82], [0.0, 0.82]], this.M.ceramic, this.M.ceramic); // insulator seated in the body
    // mounting plate, sectioned like the rest: back half stays, front half travels with the cover
    const plateG = new RoundedBoxGeometry(1.9, 0.1, 0.78, 4, 0.03);
    const plK = new THREE.Mesh(plateG, AN); plK.position.set(L.x + 0.05, 0.645, -0.39); this.optics.add(plK);
    const plC = new THREE.Mesh(plateG, this._coverMat(AN)); plC.position.set(L.x + 0.05, 0.645, 0.392); this.opticsCover.add(plC);

    // dichroic / fold chamber: box walls, back wall and a floor plate with the reflector opening (section faces lighter)
    const box = (x0, x1, y0, y1, z0, z1, cut) => {
      const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
      const k = new THREE.Mesh(geo, cut ? [LB, LB, LB, LB, LC, LB] : LB); k.position.set(L.x + (x0 + x1) / 2, (y0 + y1) / 2, -(z0 + z1) / 2); this.optics.add(k);
      const c = new THREE.Mesh(geo, this._coverMat(LB)); c.position.set(L.x + (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2 + 0.002); this.opticsCover.add(c);
    };
    box(-0.62, -0.5, 1.98, 2.34, 0, 0.5, true); box(-0.62, -0.5, 3.06, 3.83, 0, 0.5, true); box(-0.62, -0.5, 2.34, 3.06, 0.38, 0.5, true); // left wall, output port
    box(0.7, 0.82, 1.98, 3.43, 0, 0.5, true); box(0.7, 0.82, 3.43, 3.83, 0.24, 0.5, true); // right wall, laser port
    box(-0.62, 0.82, 3.83, 3.95, 0, 0.5, true); // top
    box(-0.62, 0.82, 1.86, 3.95, 0.5, 0.62, false); // back (front in the cover half)
    const floor = (sgn) => {
      const s = new THREE.Shape(); s.moveTo(-0.62, -0.5 * sgn); s.lineTo(0.82, -0.5 * sgn); s.lineTo(0.82, 0); s.lineTo(0.6, 0); s.absarc(0, 0, 0.6, 0, -Math.PI * sgn, sgn > 0); s.lineTo(-0.62, 0); s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false, curveSegments: 48 });
      const m = new THREE.Mesh(g, sgn > 0 ? [LB, LC] : this._coverMat(LB)); m.rotation.x = Math.PI / 2; m.position.set(L.x, 1.98, sgn > 0 ? 0 : 0.002); (sgn > 0 ? this.optics : this.opticsCover).add(m);
    };
    floor(1); floor(-1);
    rev([lampK, lampC], [[0, 1.9], [0.598, 1.9], [0.598, 1.935], [0, 1.935]], this.lensMat, this.lensCut, 96); // sealing window
    // screw heads on the flange and the chamber top
    const head = new THREE.CylinderGeometry(0.032, 0.032, 0.026, 24);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU + 0.26, z = 0.76 * Math.sin(a); const m = new THREE.Mesh(head, z < 0 ? AN : this._coverMat(AN)); m.position.set(L.x + 0.76 * Math.cos(a), 1.72 - 0.013, z); (z < 0 ? this.optics : this.opticsCover).add(m); }
    for (const [x, z] of [[-0.5, -0.4], [0.7, -0.4], [-0.5, 0.4], [0.7, 0.4], [0.1, -0.4], [0.1, 0.4]]) { const m = new THREE.Mesh(head, z < 0 ? AN : this._coverMat(AN)); m.position.set(L.x + x, 3.963, z); (z < 0 ? this.optics : this.opticsCover).add(m); }

    // quartz bulb with necks, tapered tungsten electrodes on the axis (small gap at F1), plasma core
    const bulbP = []; const env = (y) => { const d = y - L.f1; return Math.abs(d) < 0.21 ? Math.max(0.05, 0.17 * Math.sqrt(Math.max(0, 1 - (d / 0.22) ** 2))) : 0.05; };
    for (let i = 0; i <= 80; i++) { const y = lerp(L.f1 - 0.6, L.f1 + 0.42, i / 80); bulbP.push([env(y), y]); }
    const bulb = this._mesh(new THREE.LatheGeometry([...bulbP.map(([r, y]) => new THREE.Vector2(r, y)), ...bulbP.slice().reverse().map(([r, y]) => new THREE.Vector2(Math.max(0.035, r - 0.012), y))], 96), quartz, [L.x, 0, 0], this.optics);
    bulb.renderOrder = 6;
    const elec = (pts) => this._mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 64), TW, [L.x, 0, 0], this.optics);
    elec([[0, L.f1 - 0.028], [0.006, L.f1 - 0.03], [0.034, L.f1 - 0.16], [0.03, L.f1 - 0.2], [0.03, L.f1 - 0.6], [0, L.f1 - 0.6]]);
    elec([[0, L.f1 + 0.024], [0.004, L.f1 + 0.026], [0.012, L.f1 + 0.1], [0.012, L.f1 + 0.3], [0, L.f1 + 0.3]]);
    this.bulbMat = this._std(0xffffff, { emissive: new THREE.Color('#efe6ff'), emissiveIntensity: 2.2, roughness: 0.3 });
    this.bulb = this._mesh(new THREE.SphereGeometry(0.03, 32, 24), this.bulbMat, [L.x, L.f1, 0], this.optics);
    // soft additive halos around the plasma and the pump focus (no post-processing: the canvas is transparent)
    const hc = this._canvasTex(128, 128), hg = hc.canvas.getContext('2d'), rg = hg.createRadialGradient(64, 64, 0, 64, 64, 64);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.18, 'rgba(255,255,255,0.75)'); rg.addColorStop(0.5, 'rgba(255,255,255,0.18)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    hg.fillStyle = rg; hg.fillRect(0, 0, 128, 128); hc.tex.needsUpdate = true;
    const halo = (color, size, op, pos) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: hc.tex, color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); sp.scale.setScalar(size); sp.position.set(...pos); sp.renderOrder = 9; this.optics.add(sp); return { sp, size, op }; };
    this.halos = [halo('#ffffff', 0.12, 0.85, [L.x, L.f1, 0]), halo('#c8b6ff', 0.3, 0.32, [L.x, L.f1, 0]), halo('#8fb0ff', 0.62, 0.08, [L.x, L.f1 + 0.05, 0]), halo('#ff7ab8', 0.17, 0.24, [L.x, L.f1 + 0.02, 0])];

    // dichroic plate in a frame (reflects broadband to −x, transmits the pump) and the fold mirror in a kinematic mount
    const dg = new THREE.Group(); dg.position.set(L.x, Y.bs, 0); dg.rotation.z = -Math.PI / 4; this.optics.add(dg);
    const dp = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.016, 0.62), dichMat); dp.renderOrder = 6; dg.add(dp);
    for (const [w, d, x, z] of [[0.84, 0.05, 0, 0.335], [0.84, 0.05, 0, -0.335], [0.05, 0.62, 0.395, 0], [0.05, 0.62, -0.395, 0]]) { const b = new THREE.Mesh(new RoundedBoxGeometry(w, 0.06, d, 2, 0.012), AN); b.position.set(x, 0, z); dg.add(b); }
    const fg = new THREE.Group(); fg.position.set(L.x, L.yp, 0); fg.rotation.z = Math.PI / 4; this.optics.add(fg);
    const mir = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 72), mirrorMat); fg.add(mir);
    const p1 = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.04, 0.38, 3, 0.012), AN); p1.position.y = 0.05; fg.add(p1);
    const p2 = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.04, 0.38, 3, 0.012), LB); p2.position.y = 0.12; fg.add(p2);
    for (const [x, z] of [[0.15, 0.15], [-0.15, 0.15], [0.15, -0.15]]) { const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 20), this.M.steel); sc.position.set(x, 0.1, z); fg.add(sc); const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 24), AN); kn.position.set(x, 0.19, z); fg.add(kn); }
    this._rod(V3(L.x - 0.09, L.yp + 0.09, -0.12), V3(L.x - 0.09, L.yp + 0.09, -0.5), 0.03, this.M.steel, this.optics);

    // laser input port (horizontal, +x): fibre connector and ferrule, focusing lens in a cell, boss through the wall
    rev([portK, portC], ringP(0.17, 0.235, L.x + 0.64, L.x + 0.93), LB);
    rev([portK, portC], ringP(0.155, 0.175, L.x + 0.74, L.x + 0.82), AN);
    lensIn([portK, portC], L.x + 0.78, 0.15, 0.06);
    rev([portK, portC], [[0, L.x + 0.98], [0.1, L.x + 0.98], [0.11, L.x + 0.99], [0.11, L.x + 1.27], [0.07, L.x + 1.31], [0.065, L.x + 1.5], [0, L.x + 1.5]], AN);
    for (let i = 0; i < 6; i++) rev([portK, portC], ringP(0.11, 0.122, L.x + 1.02 + i * 0.04, L.x + 1.04 + i * 0.04, 0.004), this.M.steel);
    rev([portK, portC], [[0, L.x + 0.95], [0.028, L.x + 0.95], [0.028, L.x + 0.985], [0, L.x + 0.985]], this.M.ceramic, this.M.ceramic);
    this._rod(V3(L.x + 1.5, L.yp, 0), V3(L.x + 2.15, L.yp, 0), 0.032, AN, this.optics);

    // output: collimating lens in a threaded cell with a retaining ring, coupling into the illumination arm
    arm(ringP(0.28, 0.36, 4.99, 5.22), LB, LC);
    for (let i = 0; i < 6; i++) arm(ringP(0.36, 0.374, 5.0 + i * 0.035, 5.012 + i * 0.035, 0.003), this.M.steel, LC);
    arm(ringP(0.2, 0.33, 4.96, 4.995), AN, LC);
    lens(5.12, 0.27, 0.11, true);
    arm(ringP(0.53, 0.72, 4.9, 4.97), LB, LC);

    // light paths: layered additive envelopes for a soft volumetric glow (pump pink, broadband lilac-white)
    const PUMP = '#ff5fa2', bbR = (y) => rEll(L.top) * (L.f2 - y) / (L.f2 - L.top);
    this.lampBeams = [];
    const glow = (a, b, ra, rb, color, w) => { for (const [s, o] of [[1, 0.22], [0.66, 0.4], [0.36, 0.75]]) { const m = this._cone(a, b, ra * s, rb * s, color); m.renderOrder = 7; this.lampBeams.push({ m, op: o * w }); } };
    glow(V3(L.x + 0.95, L.yp, 0), V3(L.x + 0.78, L.yp, 0), 0.004, 0.15, PUMP, 0.8);
    glow(V3(L.x + 0.78, L.yp, 0), V3(L.x, L.yp, 0), 0.15, 0.112, PUMP, 0.6);
    glow(V3(L.x, L.yp, 0), V3(L.x, L.f1, 0), 0.112, 0.004, PUMP, 0.55);
    glow(V3(L.x, L.f1 - 0.12, 0), V3(L.x, L.top, 0), rEll(L.f1 - 0.12) * 0.94, rEll(L.top), ILL, 0.2);
    glow(V3(L.x, L.top, 0), V3(L.x, Y.bs, 0), rEll(L.top), bbR(Y.bs), ILL, 0.24);
    glow(V3(L.x, Y.bs, 0), V3(L.x - (L.f2 - Y.bs), Y.bs, 0), bbR(Y.bs), 0.012, ILL, 0.5);
    this.lampLight = new THREE.PointLight(0xd8ccff, 1.4, 3); this.lampLight.position.set(X.bulb, this.lsp.f1, 0.35); this.optics.add(this.lampLight);
    // spectrum ribbon (illustrative: DUV to visible)
    const sp = this._canvasTex(256, 16), g = sp.canvas.getContext('2d'), gr = g.createLinearGradient(0, 0, 256, 0);
    [['#3a1a6b', 0], ['#7b3cff', 0.2], ['#3a6bff', 0.45], ['#2fe07a', 0.62], ['#ffe23a', 0.78], ['#ff4b2b', 1]].forEach(([c, s]) => gr.addColorStop(s, c));
    g.fillStyle = gr; g.fillRect(0, 0, 256, 16); sp.tex.needsUpdate = true;
    this.specMat = new THREE.MeshBasicMaterial({ map: sp.tex, transparent: true, opacity: 0, toneMapped: false, side: THREE.DoubleSide });
    this._mesh(new THREE.PlaneGeometry(1.6, 0.12), this.specMat, [X.bulb - 1.0, Y.bs + 1.55, 0], this.optics);

    // ---------------------------------------------------------------- Köhler arm
    arm([[0.52, 1.0], [0.6, 1.0], [0.6, 5.0], [0.52, 5.0]], M.body, M.cut);
    lens(X.coll, 0.42, 0.16, true);
    this.irisA = ring(X.ap, 0.08, 0.5, 0.018, this.irisMat, true);
    this.irisF = ring(X.field, 0.2, 0.5, 0.018, this.irisMat, true);
    lens(X.relay, 0.4, 0.12, true);
    this.polMat = this._std(0x9fd0ff, { transparent: true, opacity: 0.3, roughness: 0.2, emissive: new THREE.Color('#5ac8ff'), emissiveIntensity: 0 });
    this.wpMat = this._std(0xc7a8ff, { transparent: true, opacity: 0.3, roughness: 0.2, emissive: new THREE.Color('#b08cff'), emissiveIntensity: 0 });
    arm([[0, X.pol - 0.012], [0.44, X.pol - 0.012], [0.44, X.pol + 0.012], [0, X.pol + 0.012]], this.polMat, this.polMat);
    arm([[0, X.wp - 0.012], [0.44, X.wp - 0.012], [0.44, X.wp + 0.012], [0, X.wp + 0.012]], this.wpMat, this.wpMat);
    for (const x of [X.pol, X.wp]) this._box(0.05, 0.22, 0.05, M.steel, [x, Y.bs + 0.6, -0.1], this.optics); // slider knobs

    // ---------------------------------------------------------------- imaging column
    // beamsplitter cube with its 45° coating plane (normal ∝ (1, −1, 0))
    this._box(0.62, 0.62, 0.62, this._std(0xcfe8ff, { transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0 }), [0, Y.bs, 0], this.optics);
    const coat = this._box(0.86, 0.012, 0.6, this._std(0xffffff, { transparent: true, opacity: 0.45, emissive: 0x334455, emissiveIntensity: 0.5 }), [0, Y.bs, 0], this.optics);
    coat.rotation.z = Math.PI / 4;
    col([[0.52, 1.8], [0.6, 1.8], [0.6, 5.85], [0, 5.85], [0, 5.77], [0.52, 5.77]], M.body, M.cut);
    // objective barrel and elements
    col([[0.16, 0.3], [0.25, 0.3], [0.62, 0.95], [0.62, 1.68], [0.52, 1.68], [0.52, 1.0], [0.16, 0.38]], M.dark, M.cut);
    col([[0.52, 1.68], [0.7, 1.68], [0.7, 1.8], [0.52, 1.8]], M.steel, M.cut); // mounting flange
    lens(0.4, 0.15, 0.08); lens(0.72, 0.3, 0.12); lens(1.08, 0.46, 0.14); lens(1.42, 0.46, 0.1);
    // back focal plane: the pupil (Fourier plane) where apertures and polarisers act
    this.pupilBF = this._mesh(new THREE.CircleGeometry(0.16, 40), new THREE.MeshBasicMaterial({ color: ILL, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), [0, Y.bfp, 0], this.optics);
    this.pupilDF = this._mesh(new THREE.RingGeometry(0.4, 0.48, 48), new THREE.MeshBasicMaterial({ color: ILL, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), [0, Y.bfp, 0], this.optics);
    this.pupilBF.rotation.x = this.pupilDF.rotation.x = -Math.PI / 2;
    this.bfpRing = this._mesh(new THREE.TorusGeometry(0.5, 0.008, 10, 128), new THREE.MeshBasicMaterial({ color: '#f6f4f2', transparent: true, opacity: 0.5 }), [0, Y.bfp, 0], this.optics);
    this.bfpRing.rotation.x = Math.PI / 2;
    // analyser, tube lens, line sensor
    this.anaMat = this._std(0x9fd0ff, { transparent: true, opacity: 0.3, roughness: 0.2, emissive: new THREE.Color('#5ac8ff'), emissiveIntensity: 0 });
    col([[0, Y.ana - 0.012], [0.46, Y.ana - 0.012], [0.46, Y.ana + 0.012], [0, Y.ana + 0.012]], this.anaMat, this.anaMat);
    lens(Y.tube, 0.44, 0.12);
    this._box(0.9, 0.06, 0.34, this._std(0x1c2a20, { roughness: 0.4, metalness: 0.3 }), [0, Y.sensor + 0.06, 0], this.optics);
    this.sensorMat = this._std(0x203040, { emissive: new THREE.Color(IMG), emissiveIntensity: 0.35, roughness: 0.3 });
    this._box(0.62, 0.02, 0.1, this.sensorMat, [0, Y.sensor + 0.02, 0], this.optics);
    this._box(0.5, 0.25, 0.3, M.dark, [0, Y.sensor + 0.32, -0.05], this.optics);

    // darkfield illumination ring around the objective tip
    this.dfMat = this._std(0x2a2440, { emissive: new THREE.Color(ILL), emissiveIntensity: 0, roughness: 0.4 });
    this.dfRing = this._mesh(new THREE.TorusGeometry(0.74, 0.045, 20, 128), this.dfMat, [0, 0.42, 0], this.optics);
    this.dfRing.rotation.x = Math.PI / 2;
    this.dfRays = new THREE.Group(); this.optics.add(this.dfRays);
    this.dfRayMat = new THREE.LineBasicMaterial({ color: ILL, transparent: true, opacity: 0 });
    for (let i = 0; i < 10; i++) {
      const a = Math.PI * (0.55 + (i / 9) * 0.9) + Math.PI, c = Math.cos(a), s = Math.sin(a);
      const pts = [V3(0.7 * c, 0.4, 0.7 * s), V3(0, 0.02, 0), V3(-1.9 * c, 0.4 * 1.9 / 0.7, -1.9 * s)];
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.dfRayMat); l.frustumCulled = false; this.dfRays.add(l);
    }

    // ---------------------------------------------------------------- beams (translucent envelopes)
    const bs = Y.bs;
    this.ill = [
      this._cone(V3(X.bulb - 0.15, bs, 0), V3(X.coll, bs, 0), 0.012, 0.36, ILL), // diverging from the plasma image at F2
      this._cone(V3(X.coll, bs, 0), V3(X.ap, bs, 0), 0.36, 0.07, ILL), // source imaged into the aperture diaphragm
      this._cone(V3(X.ap, bs, 0), V3(X.relay, bs, 0), 0.07, 0.32, ILL), // field diaphragm crops the beam
      this._cone(V3(X.relay, bs, 0), V3(0, bs, 0), 0.32, 0.2, ILL),
      this._cone(V3(0, bs, 0), V3(0, Y.bfp, 0), 0.2, 0.06, ILL), // aperture image formed in the pupil
      this._cone(V3(0, Y.bfp, 0), V3(0, 1.0, 0), 0.06, 0.42, ILL),
      this._cone(V3(0, 1.0, 0), V3(0, 0.025, 0), 0.42, 0.12, ILL), // uniform field on the wafer
    ];
    this.img = [
      this._cone(V3(0, 0.025, 0), V3(0, 1.0, 0), 0.12, 0.42, IMG), // collection cone (NA)
      this._cone(V3(0, 1.0, 0), V3(0, Y.tube, 0), 0.42, 0.36, IMG), // infinity space
      this._cone(V3(0, Y.tube, 0), V3(0, Y.sensor, 0), 0.36, 0.035, IMG), // tube lens forms the image
    ];
    this.dfCone = this._cone(V3(0, 0.03, 0), V3(0, 0.95, 0), 0.008, 0.36, SCA);
    // chromatic focal spread: three wavelengths focusing at different heights
    this.chroma = new THREE.Group(); this.optics.add(this.chroma);
    [['#7b3cff', 0.0], ['#2fe07a', 0.05], ['#ff4b2b', 0.1]].forEach(([c, yf]) => {
      const mat = new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU, r = 0.15;
        const top = V3(r * Math.cos(a), Y.front, r * Math.sin(a)), f = V3(0, 0.025 + yf, 0);
        const end = f.clone().add(f.clone().sub(top).multiplyScalar(0.35));
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([top, f, end]), mat); l.frustumCulled = false; this.chroma.add(l);
      }
    });

    // ---------------------------------------------------------------- wafer, chuck, scanning stage
    this._box(6.2, 0.3, 6.2, M.dark, [0, -0.72, 0]);
    this.stage = new THREE.Group(); this.root.add(this.stage);
    this._box(5.4, 0.22, 1.2, M.iron, [0, -0.47, 0], this.stage);
    this.waferG = new THREE.Group(); this.stage.add(this.waferG);
    this._box(5.0, 0.2, 5.0, M.body, [0, -0.25, 0], this.waferG);
    this._mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.12, 64), M.steel, [0, -0.08, 0], this.waferG);
    const wm = this._canvasTex(1024, 1024);
    this.wmCanvas = wm.canvas; this.wmTex = wm.tex; this.wmKey = '';
    this.waferMat = new THREE.MeshStandardMaterial({ map: wm.tex, roughness: 0.25, metalness: 0.55, transparent: true });
    const w = this._mesh(new THREE.CircleGeometry(2.3, 96), this.waferMat, [0, 0.003, 0], this.waferG);
    w.rotation.x = -Math.PI / 2;
    this._mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.025, 96, 1, true), M.silicon, [0, -0.01, 0], this.waferG);
    // particle (sub-λ) sitting on the wafer under the objective, with its scattered light
    this.particle = this._mesh(new THREE.SphereGeometry(0.022, 24, 18), this._std(0xd8d2c6, { emissive: new THREE.Color(SCA), emissiveIntensity: 0.4 }), [0, 0.025, 0], this.waferG);
    this.sca = this._points(90, SCA, 0.035);
    this.sca.st.forEach((p) => { p.age = 1 + Math.random(); p.dx = 0; p.dy = 1; p.dz = 0; });
  }

  // half-sectioned solid of revolution into explicit keep/cover parents
  _revG(profile, mat, cap, keep, cov) {
    this._arc(profile, mat, cap, Math.PI / 2, Math.PI, keep, 64);
    this._arc(profile, this._coverMat(mat), null, -Math.PI / 2, Math.PI, cov, 64);
  }
  // translucent beam frustum from a (radius ra) to b (radius rb), in optics coordinates
  _cone(a, b, ra, rb, color) {
    const d = b.clone().sub(a);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rb, ra, d.length(), 64, 1, true), mat);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize());
    m.renderOrder = 5; m.frustumCulled = false; this.optics.add(m);
    return m;
  }

  // ---------------------------------------------------------------- wafer map texture
  _drawWafer(mode, prog) {
    const c = this.wmCanvas, g = c.getContext('2d'), S = 1024, R = S / 2, mm = S / 300;
    const dw = DIE.w * mm, dh = DIE.h * mm;
    g.clearRect(0, 0, S, S);
    g.save(); g.beginPath(); g.arc(R, R, R - 2, 0, TAU); g.clip();
    g.fillStyle = '#4a5260'; g.fillRect(0, 0, S, S);
    let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const nx = Math.ceil(R / dw) + 1, ny = Math.ceil(R / dh) + 1;
    const dies = [];
    for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) {
      const x = R + (i - 0.5) * dw, y = R + (j - 0.5) * dh;
      const far = Math.max(Math.hypot(x - R, y - R), Math.hypot(x + dw - R, y - R), Math.hypot(x - R, y + dh - R), Math.hypot(x + dw - R, y + dh - R));
      if (far > R - 8) continue;
      dies.push({ i, j, x, y });
    }
    for (const d of dies) {
      let fill = '#66707e';
      if (mode === 3) { // film thickness variation → die-to-die colour (radial trend + random)
        const r = Math.hypot(d.x + dw / 2 - R, d.y + dh / 2 - R) / R, v = 0.5 + 0.35 * Math.cos(r * 5) + 0.25 * (rnd() - 0.5);
        fill = `hsl(${lerp(250, 150, v)}, 45%, ${lerp(38, 52, v)}%)`;
      }
      g.fillStyle = fill; g.fillRect(d.x + 1.5, d.y + 1.5, dw - 3, dh - 3);
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(d.x + 6, d.y + 6, dw * 0.55, dh * 0.45); // array block
      if (mode === 4) {
        g.fillStyle = 'rgba(90,156,255,0.55)'; g.fillRect(d.x + 6, d.y + 6, dw * 0.55, dh * 0.45);
        g.fillStyle = 'rgba(255,143,66,0.45)'; g.fillRect(d.x + 6, d.y + dh * 0.5 + 2, dw - 12, dh * 0.5 - 8);
      }
    }
    if (mode === 2) { // three adjacent dies on the centre row: reference, test, reference
      for (const [i, col] of [[-1, '#5ac8ff'], [0, '#ffc730'], [1, '#5ac8ff']]) {
        const d = dies.find((q) => q.i === i && q.j === 0); if (!d) continue;
        g.strokeStyle = col; g.lineWidth = 7; g.strokeRect(d.x + 4, d.y + 4, dw - 8, dh - 8);
      }
      const t = dies.find((q) => q.i === 0 && q.j === 0); if (t) { g.fillStyle = '#ff4b4b'; g.beginPath(); g.arc(t.x + dw * 0.62, t.y + dh * 0.4, 5, 0, TAU); g.fill(); }
    }
    if (mode === 5) { // scan swaths, filled progressively
      const sw = dh / 3, n = Math.ceil(S / sw), done = Math.floor(prog * n);
      for (let k = 0; k < n; k++) {
        g.fillStyle = k < done ? 'rgba(143,233,255,0.22)' : k === done ? 'rgba(255,199,48,0.35)' : 'rgba(0,0,0,0)';
        g.fillRect(0, k * sw, k === done ? S * ((prog * n) % 1) : S, sw - 2);
      }
    }
    if (mode === 1 || mode === 6) { // defects: nuisance (grey), killers (red), review sample (ringed)
      seed = 5;
      for (let k = 0; k < 160; k++) {
        const a = rnd() * TAU, r = Math.sqrt(rnd()) * (R - 20), x = R + r * Math.cos(a), y = R + r * Math.sin(a);
        const killer = rnd() < 0.18;
        g.fillStyle = killer ? '#ff4b4b' : 'rgba(230,226,220,0.75)';
        g.beginPath(); g.arc(x, y, killer ? 5 : 3.2, 0, TAU); g.fill();
        if (mode === 6 && rnd() < 0.12) { g.strokeStyle = '#18ff92'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 11, 0, TAU); g.stroke(); }
      }
      // exemplars under the labels: larger markers with a halo so the label clearly points at one defect
      const cx = (wx) => ((wx / 2.3 + 1) / 2) * S;
      const mark = ([wx, wz], fill, ring) => {
        const x = cx(wx), y = cx(wz);
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.arc(x, y, 17, 0, TAU); g.fill();
        g.fillStyle = fill; g.beginPath(); g.arc(x, y, 8, 0, TAU); g.fill();
        if (ring) { g.strokeStyle = ring; g.lineWidth = 3.5; g.beginPath(); g.arc(x, y, 15, 0, TAU); g.stroke(); }
      };
      mark(EX.killer, '#ff4b4b', mode === 6 ? null : '#ffffff');
      if (mode === 6) { mark(EX.nuisance, 'rgba(230,226,220,0.95)'); mark(EX.review, '#ff4b4b', '#18ff92'); }
    }
    g.restore();
    // notch at the bottom edge (towards the viewer)
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(R, S - 2, 9, 0, TAU); g.fill(); g.globalCompositeOperation = 'source-over';
    this.wmTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- per frame
  tick(state, dt) {
    const P = this.params, t = this.time, f = state.f || 0;
    // lift the optics up and back for wafer-level views
    const lf = P.lift || 0;
    this.optics.position.set(0, LIFT.y * lf, LIFT.z * lf);
    this.opticsCover.position.set(0, LIFT.y * lf, LIFT.z * lf);
    // lamp
    const lamp = P.lamp || 0;
    this.bulbMat.emissiveIntensity = 0.3 + 1.6 * lamp * (1 + 0.04 * Math.sin(t * 13));
    this.lampLight.intensity = 0.8 * lamp;
    const flick = 1 + 0.05 * Math.sin(t * 11) + 0.03 * Math.sin(t * 23.7);
    this.lampBeams.forEach(({ m, op }, i) => { m.material.opacity = op * lamp * (1 + 0.04 * Math.sin(t * 7 + i)) * flick; m.visible = lamp > 0.05; });
    this.halos.forEach(({ sp, size, op }, i) => { sp.material.opacity = op * lamp * flick; sp.scale.setScalar(size * (1 + 0.05 * Math.sin(t * (9 + i * 3)))); sp.visible = lamp > 0.05; });
    this.reflMat.emissiveIntensity = 0.1 * lamp;
    // coolant circulating round the jacket (back half; the front half is hidden by the cover when closed)
    { const c = this.coolant, k = this.coolCH; c.obj.visible = lamp > 0.05;
      if (c.obj.visible) { for (let i = 0; i < c.n; i++) { const p = c.st[i], o = i * 3; p.a += dt * 0.9; if (p.a > TAU) p.a -= Math.PI; c.pos[o] = k.x + p.r * Math.cos(p.a); c.pos[o + 1] = p.y; c.pos[o + 2] = p.r * Math.sin(p.a); } c.geo.attributes.position.needsUpdate = true; } }
    this.specMat.opacity = P.spec || 0;
    // Köhler diaphragms glow when highlighted
    this.irisMat.emissiveIntensity = 0.9 * (P.kohler || 0);
    // polarisation elements
    const pol = P.pol || 0;
    this.polMat.emissiveIntensity = this.wpMat.emissiveIntensity = this.anaMat.emissiveIntensity = 0.9 * pol;
    this.polMat.opacity = this.wpMat.opacity = this.anaMat.opacity = 0.3 + 0.4 * pol;
    // beams: brightfield illumination down the column; darkfield from the ring
    const light = P.light || 0, bf = P.bf || 0, df = P.df || 0;
    // NA demonstration: collection and illumination cones widen with the scroll position
    const naS = (P.na || 0) > 0.5 ? lerp(0.35, 1, Math.min(1, f * 1.15)) : 1;
    this.ill.forEach((m, i) => { m.material.opacity = light * (i < 5 ? 0.22 : 0.22 * bf); m.visible = m.material.opacity > 0.005; });
    this.ill[5].scale.set(naS, 1, naS); this.ill[6].scale.set(naS, 1, naS); this.img[0].scale.set(naS, 1, naS);
    this.img.forEach((m) => { m.material.opacity = light * 0.2 * bf; m.visible = m.material.opacity > 0.005; });
    this.pupilBF.material.opacity = light * bf * 0.6; this.pupilDF.material.opacity = light * df * 0.7;
    this.dfMat.emissiveIntensity = 1.6 * df * light;
    this.dfRayMat.opacity = 0.7 * df * light; this.dfRays.visible = df > 0.01;
    const scat = Math.max(P.scatter || 0, df);
    this.dfCone.material.opacity = 0.22 * df * light + 0.12 * (P.scatter || 0) * light; this.dfCone.visible = this.dfCone.material.opacity > 0.005;
    this.sensorMat.emissiveIntensity = 0.2 + 0.6 * light * Math.max(bf, df);
    this.chroma.children.forEach((l) => { l.material.opacity = 0.85 * (P.chroma || 0); });
    this.chroma.visible = (P.chroma || 0) > 0.01;
    // particle and scattered photons (particle stays under the objective unless the stage scans)
    this.particle.visible = (P.particle || 0) > 0.5;
    const s = this.sca; s.obj.visible = scat > 0.01 && this.particle.visible; s.mat.opacity = scat;
    if (s.obj.visible) {
      const px = this.waferG.position.x + this.stage.position.x, pz = this.waferG.position.z + this.stage.position.z;
      for (let i = 0; i < s.n; i++) {
        const p = s.st[i], o = i * 3; p.age += dt * 0.8;
        if (p.age > 1) { p.age = 0; const a = Math.random() * TAU, u = Math.random() * 0.95; p.dx = Math.sqrt(u) * Math.cos(a); p.dz = Math.sqrt(u) * Math.sin(a); p.dy = Math.sqrt(1 - u); }
        const r = p.age * 0.9;
        s.pos[o] = px + p.dx * r; s.pos[o + 1] = 0.03 + p.dy * r; s.pos[o + 2] = pz + p.dz * r;
      }
      s.geo.attributes.position.needsUpdate = true;
    }
    // scanning stage: serpentine swaths under the fixed column
    const sc = P.scan || 0;
    this.stage.position.z = sc * 1.4 * Math.sin(t * 0.12);
    this.waferG.position.x = sc * 1.6 * Math.sin(t * 0.9);
    // wafer map
    const mode = Math.round(P.wm || 0), prog = mode === 5 ? Math.round(Math.min(1, f * 1.1) * 40) / 40 : 0;
    const key = `${mode}|${prog}`;
    if (key !== this.wmKey) { this.wmKey = key; this._drawWafer(mode, prog); }
  }
}

// ---------------------------------------------------------------- stage choreography
const wafer = (o = {}) => st({ lift: 1, light: 0, lamp: 0.3, particle: 0, closed: 1, ...o });
export const STATE = {
  why: wafer({ wm: 1 , still: 1 }),
  source: st({ spec: 1, light: 0.6 }),
  illumination: st({ kohler: 1 }),
  objective: st({ na: 1 }),
  aberrations: st({ chroma: 1, light: 0.35 }),
  modes: st({ bf: 0, df: 1, pol: 1 }),
  detection: st({ scatter: 1, bf: 0.6 }),
  comparison: wafer({ wm: 2 , still: 1 }),
  noise: wafer({ wm: 3 , still: 1 }),
  careareas: wafer({ wm: 4 , still: 1 }),
  throughput: st({ scan: 1, wm: 5, particle: 0, closed: 1 }),
  answers: wafer({ wm: 6 , still: 1 }),
};
export const HERO_STATE = st({ closed: 1, light: 0.8 });
export const END_STATE = wafer({ wm: 6 });

export const VIEW = {
  why: { p: [0.8, 6.2, 5.8], t: [0.2, 0, 0.3], shift: 0.16 },
  source: { p: [9.9, 3.1, 10.2], t: [6.2, 2.25, 0], shift: 0.13, shiftY: 0.02 },
  illumination: { p: [3.6, 3.9, 11.2], t: [3.2, 2.6, 0], shift: 0.12, shiftY: -0.1 },
  objective: { p: [1.9, 1.7, 5.6], t: [0, 0.95, 0], shift: 0.17 },
  aberrations: { p: [0.42, 0.36, 1.15], t: [0, 0.12, 0], shift: 0.14 },
  modes: { p: [1.9, 1.75, 4.9], t: [0, 0.75, 0], shift: 0.15 },
  detection: { p: [0.7, 0.16, 1.45], t: [0, 0.16, 0], shift: 0.15 },
  comparison: { p: [0.2, 3.6, 2.6], t: [0, 0, 0.15], shift: 0.15 },
  noise: { p: [0.8, 6.2, 5.8], t: [0.2, 0, 0.3], shift: 0.16 },
  careareas: { p: [0.25, 4.4, 3.1], t: [0, 0, 0.15], shift: 0.16 },
  throughput: { p: [4.6, 5.0, 8.6], t: [0.4, 0.7, 0], shift: 0.15 },
  answers: { p: [0.8, 6.2, 5.8], t: [0.2, 0, 0.3], shift: 0.16 },
};
export const HERO_CAM = { p: [9.5, 6.2, 15.5], t: [2.6, 2.3, 0], shift: 0.2 };

// wafer-map positions (texture u,v → world x,z on a 2.3-radius wafer)
const wmx = (dieI) => dieI * (DIE.w / 300) * 4.6, wmz = (dieJ) => dieJ * (DIE.h / 300) * 4.6;
export const LABELS = {
  why: [['DIE', [wmx(1), 0.02, wmz(1)], null, 'One copy of the chip; a 300 mm wafer carries hundreds.'], ['KILLER DEFECT', [EX.killer[0], 0.02, EX.killer[1]], null, 'A defect that makes this die fail; yield follows Y = exp(−D₀A).'], ['NOTCH', [0, 0.02, 2.3], 'd', 'Marks the crystal orientation so every tool aligns the wafer the same way.']],
  source: [
    ['PUMP LASER · FIBRE INPUT', [X.bulb + 1.25, Y.bs + 1.07, 0], null, 'A continuous laser is focused into the bulb and keeps a small xenon plasma hot; its own wavelength is not used for imaging.'],
    ['DICHROIC MIRROR', [X.bulb + 0.12, Y.bs - 0.05, 0.1], 'd', 'Reflects the broadband plasma light into the illumination optics and transmits the pump wavelength.'],
    ['XENON PLASMA AT F1', [X.bulb, Y.bs - 1.35, 0], 'd', 'The laser-sustained plasma radiates continuously from the deep UV to the visible (illustrative).'],
    ['ELLIPSOIDAL REFLECTOR', [X.bulb - 0.52, Y.bs - 1.0, 0], null, 'Collects light from the plasma at one focus and converges it to the second focus, here folded by the dichroic.'],
    ['COOLING JACKET', [X.bulb - 0.62, 1.04, 0], 'd', 'Cooling (illustrative): most of the pump-laser power ends up as heat; a coolant jacket carries it away. Not modelled on any specific lamp.'],
    ['OUTPUT LENS', [5.12, Y.bs + 0.3, 0], null, 'Passes the broadband light from the second focus into the Köhler illumination optics.'],
  ],
  illumination: [['COLLECTOR LENS', [X.coll, Y.bs + 0.42, 0]], ['APERTURE DIAPHRAGM', [X.ap, Y.bs - 0.5, 0], 'd'], ['FIELD DIAPHRAGM', [X.field, Y.bs + 0.5, 0]], ['RELAY LENS', [X.relay, Y.bs - 0.4, 0], 'd']],
  objective: [['OBJECTIVE', [0.62, 1.3, 0]], ['BACK FOCAL PLANE', [0.5, Y.bfp, 0]], ['NA CONE', [0.25, 0.5, 0], 'd'], ['WAFER', [0.9, 0.01, 0.4], 'd']],
  aberrations: [['SHORT λ FOCUS', [0, 0.025, 0], 'd'], ['LONG λ FOCUS', [0, 0.125, 0]]],
  modes: [['DARKFIELD RING', [0.74, 0.42, 0]], ['PUPIL', [0.48, Y.bfp, 0]], ['SPECULAR MISSES PUPIL', [-1.2, 1.1, 0]]],
  detection: [['PARTICLE ≪ λ', [0, 0.04, 0], 'd'], ['SCATTERED LIGHT', [0.2, 0.32, 0]]],
  comparison: [['REFERENCE', [wmx(-1), 0.02, 0]], ['TEST', [0, 0.02, 0], 'd'], ['REFERENCE', [wmx(1), 0.02, 0]]],
  noise: [['FILM THICKNESS VARIES', [-0.8, 0.02, -0.5]], ['DIE-TO-DIE COLOUR', [0.9, 0.02, 0.7], 'd']],
  careareas: [['ARRAY · QUIET', [-0.05, 0.02, -0.1]], ['LOGIC · NOISY', [0, 0.02, 0.18], 'd']],
  throughput: [['SCAN SWATH', [1.2, 0.02, 0.6], 'd'], ['XY STAGE', [2.4, -0.5, 0.6]], ['OBJECTIVE', [0.62, 1.3, 0]]],
  answers: [['KILLER', [EX.killer[0], 0.02, EX.killer[1]], null, 'Red: a defect of interest that would kill the die, such as a bridge or an open. Classification ranks these first.'], ['NUISANCE', [EX.nuisance[0], 0.02, EX.nuisance[1]], 'd', 'Grey: a real but harmless signal, such as colour variation or grain. Filtering these keeps review useful.'], ['SENT TO REVIEW', [EX.review[0], 0.02, EX.review[1]], null, 'Green ring: a sampled candidate imaged by SEM review to confirm what it is. Reviews needed ≈ k / purity.']],
};
