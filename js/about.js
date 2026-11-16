// The "About this place" pop-up (data comes from wiki.js, loaded on demand).
import { app } from './state.js';
import { missing, round1, escapeHtml, languageName } from './util.js';
import { isMetric } from './format.js';
import { fetchAbout } from './wiki.js';

const aboutModal = document.getElementById('about');
const aboutDialog = aboutModal.querySelector('.modal-dialog');
export const aboutCache = new Map(); // "lat,lon,zoom" -> Promise<result|null>
let aboutKey = null;                 // which spot the open modal is showing
let aboutResult = null;              // last rendered result (re-rendered on unit change)

export const isAboutOpen = () => !aboutModal.hidden;

export function openAbout() {
  const state = app.state;
  if (!state) return;
  const key = `${state.lat.toFixed(4)},${state.lon.toFixed(4)},${state.geo?.zoom}`;
  aboutKey = key;
  aboutResult = null;
  aboutModal.hidden = false;
  document.body.classList.add('modal-open');
  aboutDialog.innerHTML = `
    ${closeButton()}
    <div class="status"><div class="spinner"></div>Looking up ${escapeHtml(state.place || 'this spot')}…</div>`;
  aboutDialog.querySelector('.modal-close').focus();

  if (!aboutCache.has(key)) aboutCache.set(key, fetchAbout(state.lat, state.lon, state.geo));
  aboutCache.get(key).then((result) => {
    if (aboutKey !== key || aboutModal.hidden) return; // closed or moved on meanwhile
    aboutResult = result;
    renderAbout();
  }).catch((err) => {
    aboutCache.delete(key); // allow a retry
    if (aboutKey !== key || aboutModal.hidden) return;
    aboutDialog.innerHTML = `
      ${closeButton()}
      <div class="status error">Couldn't load information: ${escapeHtml(err.message)}<br><br>
        <button type="button" class="about-btn" data-retry>Try again</button></div>`;
  });
}

export function closeAbout() {
  if (aboutModal.hidden) return;
  aboutModal.hidden = true;
  aboutKey = null;
  aboutResult = null;
  aboutDialog.innerHTML = '';
  document.body.classList.remove('modal-open');
  document.getElementById('about-btn')?.focus({ preventScroll: true });
}

// The pop-up shows elevation in m / ft: redraw it when the units change.
export function refreshAboutUnits() {
  if (aboutModal.hidden || !aboutKey) return;
  aboutCache.get(aboutKey)?.then((r) => { if (aboutResult === r && !aboutModal.hidden) renderAbout(); });
}

const closeButton = () => '<button type="button" class="icon-btn modal-close" data-close aria-label="Close">✕</button>';

function renderAbout() {
  const r = aboutResult;
  const where = app.state.geo?.region || '';
  if (!r) {
    aboutDialog.innerHTML = `
      ${closeButton()}
      <div class="about-body about-empty">
        <div class="empty-icon">🌊</div>
        <h2 id="about-title">No information about this spot</h2>
        <p class="muted">There's no Wikipedia article for this place or anywhere within 10 km${where ? ` (${escapeHtml(where)})` : ''}.
        It may be open water or a very remote area.</p>
      </div>`;
    return;
  }

  const tags = [];
  if (r.kind === 'nearby') tags.push(`📍 Nearby · ${r.dist < 1000 ? `${Math.round(r.dist)} m` : `${round1(r.dist / 1000)} km`} away`);
  if (r.kind === 'wider') tags.push(`🔎 No article for ${escapeHtml(r.narrowName || 'this spot')} · showing the wider area`);
  if (r.kind === 'region') tags.push(`🗺️ Nothing more specific found · showing the ${r.regionType === 'country' ? 'country' : 'region'}`);
  if (r.kind === 'city' && r.subName) {
    let link = '';
    if (r.sub) {
      const href = `https://${r.sub.lang}.wikipedia.org/wiki/${encodeURIComponent(r.sub.title.replace(/ /g, '_'))}`;
      const inLang = r.sub.lang !== 'en' ? ` (in ${escapeHtml(languageName(r.sub.lang))})` : '';
      link = ` · <a href="${escapeHtml(href)}" target="_blank" rel="noopener">read about it${inLang}</a>`;
    }
    tags.push(`📍 You clicked in ${escapeHtml(r.subName)}${link}`);
  }
  if (r.lang !== 'en') tags.push(`🌐 Only available in ${escapeHtml(languageName(r.lang))}`);

  const f = r.facts;
  const factTiles = [];
  if (f.population) {
    factTiles.push(`<div class="stat"><div class="label">Population</div><div class="value">${f.population.toLocaleString('en-US')}</div>${f.populationYear ? `<div class="sub">${f.populationYear}</div>` : ''}</div>`);
  }
  if (!missing(f.elevationM)) {
    const elev = isMetric() ? `${Math.round(f.elevationM).toLocaleString('en-US')} m` : `${Math.round(f.elevationM / 0.3048).toLocaleString('en-US')} ft`;
    factTiles.push(`<div class="stat"><div class="label">Elevation</div><div class="value">${elev}</div></div>`);
  }

  // Keep it postcard-sized: up to 3 paragraphs / ~1200 characters.
  const paras = [];
  let total = 0;
  for (const p of r.paragraphs) {
    if (paras.length && (paras.length >= 3 || total + p.length > 1200)) break;
    paras.push(p);
    total += p.length;
  }

  const c = r.photo?.credit;
  const creditHtml = c
    ? `Photo${c.artist ? `: ${escapeHtml(c.artist)}` : ''}${c.license ? ` · ${escapeHtml(c.license)}` : ''} ·
       <a href="${escapeHtml(c.page)}" target="_blank" rel="noopener">source</a>`
    : 'Photo: Wikimedia Commons';

  aboutDialog.innerHTML = `
    ${closeButton()}
    ${r.photo ? `
      <figure class="about-photo">
        <img src="${escapeHtml(r.photo.src)}" alt="${escapeHtml(r.title)}">
        <figcaption>${creditHtml}</figcaption>
      </figure>` : ''}
    <div class="about-body">
      ${tags.length ? `<div class="about-tags">${tags.map((t) => `<span class="badge">${t}</span>`).join('')}</div>` : ''}
      <h2 id="about-title" lang="${escapeHtml(r.lang)}">${escapeHtml(r.title)}</h2>
      ${where ? `<div class="coords">${escapeHtml(where)}</div>` : ''}
      <div class="about-text" lang="${escapeHtml(r.lang)}">${paras.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}</div>
      ${factTiles.length ? `<div class="stats about-facts">${factTiles.join('')}</div>` : ''}
      <div class="about-footer">
        <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener">Read more on Wikipedia →</a>
        <span class="muted">Text from Wikipedia, CC BY-SA</span>
      </div>
    </div>`;
  // Hide the photo block if the image fails to load.
  aboutDialog.querySelector('.about-photo img')?.addEventListener('error', (e) => e.target.closest('.about-photo').remove());
}

aboutModal.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeAbout();
  else if (e.target.closest('[data-retry]')) openAbout();
});
