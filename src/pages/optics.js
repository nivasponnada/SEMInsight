import { boot } from '../core/engine.js';
import { STAGES, REFS, LIMITATIONS } from '../optics/stages.js';
import { OpticsScene, HERO_CAM, HERO_STATE, END_STATE } from '../optics/scene.js';
import { VirtualInspector } from '../optics/sandbox.js';

boot({
  key: 'optics',
  stages: STAGES,
  Scene: OpticsScene,
  heroCam: HERO_CAM,
  heroState: HERO_STATE,
  endState: END_STATE,
  hero: {
    title: ['Light on a', 'patterned', 'wafer.'],
    lede: 'Follow light through an optical patterned-wafer inspector: from a broadband plasma source through Köhler illumination and a high-NA objective, to a defect a hundred times smaller than the wavelength, a die-to-die comparison and a threshold that decides what is real.',
    chips: ['Abbe imaging', 'Mie scattering'],
  },
  lab: {
    title: 'Virtual inspector',
    intro: 'Three neighbouring dies are imaged with a scalar, partially coherent model of a brightfield or darkfield inspector. The test die is compared with its neighbours, and whatever differs by more than k times the local noise is reported. Change the light, the optics and the recipe, and watch what is captured and what is nuisance.',
    foot: `Model and limitations: ${LIMITATIONS}`,
    mount: (el) => new VirtualInspector(el),
  },
  refs: REFS,
  footNote: 'The 3D inspector is generic and schematic; it does not depict any commercial tool. Source spectrum, sensor, pixel rate and overhead values are illustrative. Every other number on the page is computed from the equations stated with it.',
});

// "For applications engineers": recipe levers, the two trade-offs, and a tool-matching checklist.
const apps = `
<section id="apps" class="apps">
  <div class="lab-head">
    <p class="kicker"><b>14</b> / For applications engineers</p>
    <h2>Turning physics into a recipe</h2>
    <p>Every control in the virtual inspector maps to a recipe decision. A good recipe catches the defects that kill yield at a nuisance rate review can absorb, at a throughput the fab can afford.</p>
  </div>
  <div class="apps-grid">
    <div>
      <h3 class="lbl">Recipe levers</h3>
      <div class="tbl"><table>
        <thead><tr><th>Lever</th><th>What it changes</th><th>Cost</th></tr></thead>
        <tbody>
          <tr><th>Wavelength band</th><td>Resolution (0.61λ/NA), film contrast, penetration into transparent layers</td><td>Shorter λ: DUV optics, purge, lower photon budget per unit power</td></tr>
          <tr><th>Aperture / mode</th><td>Brightfield keeps the specular term (signal ∝ d³); darkfield removes it (∝ d⁶, low background)</td><td>Darkfield loses small-defect sensitivity; brightfield carries pattern noise</td></tr>
          <tr><th>Polarisation</th><td>Suppresses light from regular line arrays so a bridge or residue stands out</td><td>Less light; depends on pitch and orientation</td></tr>
          <tr><th>Pixel size</th><td>Sampling of the PSF (Nyquist: p ≤ λ/4NA) and noise per pixel</td><td>Inspection time ∝ 1/p²</td></tr>
          <tr><th>Care areas</th><td>Where to look, with which threshold: quiet arrays tight, noisy logic loose, hot spots tightest</td><td>Setup time; risk of excluding a real defect site</td></tr>
          <tr><th>Threshold k</th><td>Capture rate against nuisance rate</td><td>Low k floods review; high k misses defects of interest</td></tr>
        </tbody>
      </table></div>
    </div>
    <div>
      <h3 class="lbl">Two trade-offs to defend</h3>
      <p class="apps-p"><b>Sensitivity against throughput.</b> Halving the pixel quadruples the pixels per wafer, so scan time rises about fourfold (less once fixed overhead is counted). A layer that only needs to catch 100 nm defects should not be run at the pixel needed for 30 nm ones.</p>
      <p class="apps-p"><b>Capture against nuisance.</b> Lowering the threshold raises capture only until wafer noise starts crossing it; beyond that, nuisance grows much faster than capture. The useful operating point sits on the knee of the capture–nuisance curve (P4 in the virtual inspector), set per care area.</p>
      <h3 class="lbl" style="margin-top:22px">Tool-matching checklist</h3>
      <ol class="apps-list">
        <li><b>Confirm the wafer.</b> Same lot, layer and process step on both tools; no rework or re-clean between scans.</li>
        <li><b>Review the extra defects.</b> Send defects found by one tool and not the other to review; classify them before blaming either tool.</li>
        <li><b>Recipe transfer.</b> Same band, aperture, polarisation, pixel, care areas and thresholds; check that care-area alignment to the die is identical.</li>
        <li><b>Optical calibration.</b> Light level, detector gain and uniformity across the swath, on a reference wafer.</li>
        <li><b>Focus.</b> Focus offset and the focus map over wafer bow; depth of field at high NA is only a few hundred nanometres.</li>
        <li><b>Polarisation.</b> Polariser and analyser angles and waveplate state, since line-pattern noise depends strongly on them.</li>
      </ol>
    </div>
  </div>
</section>`;
document.querySelector('#lab').insertAdjacentHTML('afterend', apps);
