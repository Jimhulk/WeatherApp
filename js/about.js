// The "About this place" pop-up (data comes from wiki.js, loaded on demand).
import { app } from './state.js';
import { missing, round1, escapeHtml, languageName, distanceText } from './util.js';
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

  // A "Surprise me" place: its own article first.
  const prefer = state.surprise ? { lang: 'en', title: state.surprise.title } : null;
  if (!aboutCache.has(key)) aboutCache.set(key, fetchAbout(state.lat, state.lon, state.geo, state.featureReady, prefer));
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

const wikiHref = (article) => `https://${article.lang}.wikipedia.org/wiki/${encodeURIComponent(article.title.replace(/ /g, '_'))}`;
const inLanguage = (article) => (article.lang !== 'en' ? ` (in ${escapeHtml(languageName(article.lang))})` : '');

// " · read about it" linking to another article ({ lang, title }), or nothing.
function readAbout(article) {
  if (!article) return '';
  return ` · <a href="${escapeHtml(wikiHref(article))}" target="_blank" rel="noopener">read about it${inLanguage(article)}</a>`;
}

// What else is at this spot (the archipelago around an island, the desert
// around a district...), as a card that stands out from the small tags; each
// row links to its article.
function alsoCard(also) {
  const rows = also.map((a) => {
    const what = [a.type && a.type.replace(/_/g, ' '), a.rough && 'approximately'].filter(Boolean).join(' · ');
    return `
      <a class="about-also-item" href="${escapeHtml(wikiHref(a.article))}" target="_blank" rel="noopener">
        <strong class="about-also-name">${escapeHtml(a.name)}</strong>
        ${what ? `<span class="about-also-type">${escapeHtml(what)}</span>` : ''}
        <span class="about-also-go">Read about it${inLanguage(a.article)} →</span>
      </a>`;
  }).join('');
  return `
    <div class="about-also">
      <div class="about-also-label"><span class="about-also-icon" aria-hidden="true">🧭</span>Also in this area</div>
      ${rows}
    </div>`;
}

// "Nearby on Wikipedia": what else is around the spot, nearest first; each
// links to its article and can be shown on the map.
function nearbySection(places) {
  const rows = places.map((p) => `
    <li class="nearby-item">
      ${p.thumb ? `<img class="nearby-thumb" src="${escapeHtml(p.thumb)}" alt="" loading="lazy">` : '<span class="nearby-thumb" aria-hidden="true">📍</span>'}
      <div class="nearby-text">
        <a href="${escapeHtml(wikiHref(p))}" target="_blank" rel="noopener">${escapeHtml(p.title)}</a>
        <span class="muted">· ${distanceText(p.dist, isMetric())}</span>
        ${p.description ? `<div class="nearby-desc">${escapeHtml(p.description)}</div>` : ''}
      </div>
      <button type="button" class="nearby-go" data-goto data-lat="${Number(p.lat)}" data-lon="${Number(p.lon)}"
        title="Move the pin there">Show on map</button>
    </li>`).join('');
  return `
    <section class="about-nearby">
      <h3>📍 Nearby on Wikipedia</h3>
      <ul>${rows}</ul>
    </section>`;
}

// 14204 -> "14,204 km²"; small areas keep a decimal ("3.2 km²").
function areaText(km2) {
  const v = isMetric() ? km2 : km2 / 2.589988;
  const n = v < 10 ? round1(v).toLocaleString('en-US') : Math.round(v).toLocaleString('en-US');
  return `${n} ${isMetric() ? 'km²' : 'sq mi'}`;
}

function renderAbout() {
  const r = aboutResult;
  const where = app.state.geo?.region || '';
  if (!r) {
    aboutDialog.innerHTML = `
      ${closeButton()}
      <div class="about-body about-empty">
        <div class="empty-icon">🌊</div>
        <h2 id="about-title">No information about this spot</h2>
        ${app.state.feature
          ? `<p class="muted">You're at ${escapeHtml(app.state.feature.name)}, but there's no Wikipedia article for it or anywhere within 10 km.</p>`
          : `<p class="muted">There's no Wikipedia article for this place or anywhere within 10 km${where ? ` (${escapeHtml(where)})` : ''}.
        It may be open water or a very remote area.</p>`}
      </div>`;
    return;
  }

  const tags = [];
  if (r.kind === 'nearby') tags.push(`📍 Nearby · ${distanceText(r.dist, isMetric())} away`);
  if (r.kind === 'wider') tags.push(`🔎 No article for ${escapeHtml(r.narrowName || 'this spot')} · showing the wider area`);
  if (r.kind === 'region') tags.push(`🗺️ Nothing more specific found · showing the ${r.regionType === 'country' ? 'country' : 'region'}`);
  if (r.kind === 'city' && r.subName) tags.push(`📍 You clicked in ${escapeHtml(r.subName)}${readAbout(r.sub)}`);
  if (r.kind === 'feature' && r.rough) tags.push('≈ Approximate · matched by its size, the map has no outline for it');
  if (r.context) tags.push(`📍 ${r.near ? 'Near' : 'In'} ${escapeHtml(r.context.name)}${readAbout(r.context.article)}`);
  if (r.lang !== 'en') tags.push(`🌐 Only available in ${escapeHtml(languageName(r.lang))}`);

  const f = r.facts;
  const factTiles = [];
  if (f.population) {
    factTiles.push(`<div class="stat"><div class="label">Population</div><div class="value">${f.population.toLocaleString('en-US')}</div>${f.populationYear ? `<div class="sub">${f.populationYear}</div>` : ''}</div>`);
  }
  if (!missing(f.elevationM) && !r.water) { // a sea's "elevation 0 m" says nothing
    const elev = isMetric() ? `${Math.round(f.elevationM).toLocaleString('en-US')} m` : `${Math.round(f.elevationM / 0.3048).toLocaleString('en-US')} ft`;
    factTiles.push(`<div class="stat"><div class="label">Elevation</div><div class="value">${elev}</div></div>`);
  }
  if (f.areaKm2) factTiles.push(`<div class="stat"><div class="label">Area</div><div class="value">${areaText(f.areaKm2)}</div></div>`);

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
      ${r.also.length ? alsoCard(r.also) : ''}
      <div class="about-text" lang="${escapeHtml(r.lang)}">${paras.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}</div>
      ${factTiles.length ? `<div class="stats about-facts">${factTiles.join('')}</div>` : ''}
      ${r.nearby?.length ? nearbySection(r.nearby) : ''}
      <div class="about-footer">
        <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener">Read more on Wikipedia →</a>
        <span class="muted">Text from Wikipedia, CC BY-SA</span>
      </div>
    </div>`;
  // Hide the photo block if the image fails to load.
  aboutDialog.querySelector('.about-photo img')?.addEventListener('error', (e) => e.target.closest('.about-photo').remove());
}

// "Show on map" hands the place to main.js, which moves the pin and loads it.
let showOnMapHandler = null;
export const onShowOnMap = (fn) => { showOnMapHandler = fn; };

aboutModal.addEventListener('click', (e) => {
  const go = e.target.closest('[data-goto]');
  if (e.target.closest('[data-close]')) closeAbout();
  else if (e.target.closest('[data-retry]')) openAbout();
  else if (go && showOnMapHandler) {
    closeAbout();
    showOnMapHandler(Number(go.dataset.lat), Number(go.dataset.lon));
  }
});
