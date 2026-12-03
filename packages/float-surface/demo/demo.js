const $ = selector => document.querySelector(selector);
const controls = $('#controls');
const surface = $('#surface');
function update() {
  const elevation = controls.elements.elevation.value;
  const radius = $('#radius').value;
  const strength = $('#strength').value / 100;
  const distance = $('#distance').value / 100;
  const lift = $('#lift').checked;
  surface.dataset.floatElevation = elevation;
  surface.toggleAttribute('data-float-lift', lift);
  surface.style.setProperty('--float-radius', `${radius}px`);
  surface.style.setProperty('--float-strength', strength);
  surface.style.setProperty('--float-distance', distance);
  $('#radius-value').value = `${radius} px`;
  $('#strength-value').value = `${Math.round(strength * 100)}%`;
  $('#distance-value').value = `${Math.round(distance * 100)}%`;
  $('#css-output').textContent = `.my-surface {
  --float-radius: ${radius}px;
  --float-strength: ${strength};
  --float-distance: ${distance};
}
/* class="float-surface my-surface"
   data-float-elevation="${elevation}"${lift ? '\n   data-float-lift' : ''} */`;
  $('#copy-status').textContent = '';
}
controls.addEventListener('input', update);
controls.addEventListener('submit', event => event.preventDefault());
$('#reset').addEventListener('click', () => { controls.reset(); update(); });
function setTheme(dark) {
  document.documentElement.dataset.floatTheme = dark ? 'dark' : 'light';
  $('#theme').textContent = dark ? 'Light mode' : 'Dark mode';
  $('#theme').setAttribute('aria-pressed', String(dark));
}
setTheme(new URLSearchParams(location.search).get('theme') === 'dark');
$('#theme').addEventListener('click', () => setTheme(document.documentElement.dataset.floatTheme !== 'dark'));
$('#preview-action').addEventListener('click', () => { $('#preview-status').textContent = 'Your surface, ready to use.'; });
$('#copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#css-output').textContent); $('#copy-status').textContent = 'Copied. Import the stylesheet, then apply these settings.'; }
  catch { $('#copy-status').textContent = 'Clipboard unavailable. Select and copy the code above.'; }
});
const examples = {
  css: `<link rel="stylesheet" href="./float-surface.css">

<article class="float-surface"
  data-float-elevation="air"
  data-float-lift>
  <!-- Your content. Your layout. -->
</article>`,
  react: `import { FloatingSurface } from 'float-surface';
import 'float-surface/style.css';

<FloatingSurface elevation="air" lift radius={20}>
  <h2>Your content, lifted.</h2>
</FloatingSurface>`
};
for (const button of document.querySelectorAll('[data-code]')) button.addEventListener('click', () => {
  for (const tab of document.querySelectorAll('[data-code]')) tab.setAttribute('aria-pressed', String(tab === button));
  $('#usage-code').textContent = examples[button.dataset.code];
});
$('#usage-code').textContent = examples.css;
update();
