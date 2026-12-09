// Temporary host for the virtual inspector (step 4); replaced by the full OptiInsight page in step 5.
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '../style.css';
import { VirtualInspector } from '../optics/sandbox.js';

document.body.insertAdjacentHTML('afterbegin', `
<main>
  <section id="lab" style="padding-top:48px">
    <div class="lab-head">
      <p class="kicker"><b>Lab</b> / Optical patterned-wafer inspection</p>
      <h2>Virtual inspector</h2>
      <p>Three neighbouring dies are imaged with a scalar, partially coherent model of a brightfield or darkfield microscope. The test die is compared with its neighbours, and whatever differs by more than k times the local noise is reported. Change the light, the optics and the recipe and watch what is captured and what is nuisance.</p>
    </div>
    <div id="vsem"></div>
  </section>
</main>`);
const lab = new VirtualInspector(document.querySelector('#vsem'));
window.__inspector = lab;
const loop = (t) => { lab.tick(t); requestAnimationFrame(loop); };
requestAnimationFrame(loop);
