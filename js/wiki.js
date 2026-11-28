// "About this place" data: picks the Wikipedia article that best describes a
// clicked spot and gathers its text, photo and Wikidata facts.
import { normName, coreName, distanceM } from './util.js';
import { fetchRetry } from './net.js';
import { placeTags, nominatimReverse, SETTLEMENT_KEYS } from './geocode.js';

// Main Wikipedia language per country, for the "local language" fallback when
// the place itself carries no language hint. English is always tried first.
const COUNTRY_LANG = {
  gr: 'el', cy: 'el', ru: 'ru', by: 'be', ua: 'uk', de: 'de', at: 'de', li: 'de', fr: 'fr', mc: 'fr',
  es: 'es', mx: 'es', ar: 'es', co: 'es', cl: 'es', pe: 'es', ve: 'es', ec: 'es', bo: 'es',
  py: 'es', uy: 'es', cu: 'es', gt: 'es', hn: 'es', ni: 'es', cr: 'es', pa: 'es', do: 'es', sv: 'es',
  pt: 'pt', br: 'pt', ao: 'pt', mz: 'pt', it: 'it', sm: 'it', nl: 'nl', pl: 'pl', cz: 'cs', sk: 'sk',
  hu: 'hu', ro: 'ro', md: 'ro', bg: 'bg', rs: 'sr', me: 'sr', hr: 'hr', ba: 'bs', si: 'sl', mk: 'mk',
  al: 'sq', xk: 'sq', tr: 'tr', se: 'sv', no: 'no', dk: 'da', fi: 'fi', is: 'is', ee: 'et', lv: 'lv',
  lt: 'lt', ge: 'ka', am: 'hy', az: 'az', kz: 'kk', uz: 'uz', kg: 'ky', tj: 'tg', tm: 'tk', mn: 'mn',
  cn: 'zh', tw: 'zh', jp: 'ja', kr: 'ko', kp: 'ko', vn: 'vi', th: 'th', la: 'lo', kh: 'km', mm: 'my',
  id: 'id', my: 'ms', ph: 'tl', ir: 'fa', af: 'fa', iq: 'ar', sa: 'ar', ae: 'ar', qa: 'ar', kw: 'ar',
  bh: 'ar', om: 'ar', ye: 'ar', jo: 'ar', sy: 'ar', lb: 'ar', eg: 'ar', ly: 'ar', tn: 'ar', dz: 'ar',
  ma: 'ar', sd: 'ar', il: 'he', in: 'hi', pk: 'ur', bd: 'bn', np: 'ne', lk: 'si', et: 'am', so: 'so',
};

// `opts.timeoutMs` gives up on a hanging request (see fetchRetry).
export async function wikiApi(lang, params, opts = {}) {
  if (!/^[a-z][a-z0-9-]*$/.test(lang)) throw new Error(`Unexpected wiki language "${lang}"`);
  const q = new URLSearchParams({ ...params, format: 'json', formatversion: '2', origin: '*' });
  const res = await fetchRetry(`https://${lang}.wikipedia.org/w/api.php?${q}`, opts);
  if (!res.ok) throw new Error(`Wikipedia returned ${res.status}`);
  return res.json();
}

async function wikidataApi(params, signal) {
  const q = new URLSearchParams({ ...params, format: 'json', origin: '*' });
  const res = await fetchRetry(`https://www.wikidata.org/w/api.php?${q}`, { signal });
  if (!res.ok) throw new Error(`Wikidata returned ${res.status}`);
  return res.json();
}

// withClaims=false fetches only the article links: a country's full entry is ~1 MB.
async function wikidataEntity(qid, withClaims = true) {
  if (!qid) return null;
  const j = await wikidataApi({ action: 'wbgetentities', ids: qid, props: withClaims ? 'sitelinks|claims|labels|aliases' : 'sitelinks' });
  const e = j.entities?.[qid];
  return e && !('missing' in e) ? e : null;
}

// Statements and English names of many items (50 per request).
export async function wikidataEntities(qids, signal) {
  const out = [];
  for (let i = 0; i < qids.length; i += 50) {
    const j = await wikidataApi({
      action: 'wbgetentities', ids: qids.slice(i, i + 50).join('|'), props: 'claims|labels', languages: 'en|mul',
    }, signal);
    out.push(...Object.values(j.entities || {}).filter((e) => !('missing' in e)));
  }
  return out;
}

// The article for each of many items ({ qid: { lang, title } }): English,
// else the country's language; items without either are left out.
async function articlesFor(qids, cc) {
  const out = {};
  for (let i = 0; i < qids.length; i += 50) {
    const j = await wikidataApi({ action: 'wbgetentities', ids: qids.slice(i, i + 50).join('|'), props: 'sitelinks' });
    for (const [qid, e] of Object.entries(j.entities || {})) {
      const links = e.sitelinks || {};
      const lang = ['en', ...localLangs(null, cc)].find((l) => links[`${l.replace(/-/g, '_')}wiki`]);
      if (lang) out[qid] = { lang, title: links[`${lang.replace(/-/g, '_')}wiki`].title };
    }
  }
  return out;
}

// Item ids matching a Wikidata search, e.g. "haswbstatement:P31=Q23442 nearcoord:100km,79.4,97".
export async function wikidataSearch(query, limit, signal) {
  const j = await wikidataApi({ action: 'query', list: 'search', srsearch: query, srlimit: String(limit), srprop: '', srnamespace: '0' }, signal);
  return (j.query?.search || []).map((s) => s.title).filter((t) => /^Q\d+$/.test(t));
}

// Best statement for a property: the most recent one (by its P585 "point in
// time"), preferring "preferred" rank on ties. Rank alone isn't enough — e.g.
// Yakutsk's preferred population is from 2018 while a 2021 census exists.
export function bestClaim(entity, pid) {
  const all = (entity?.claims?.[pid] || []).filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue);
  if (!all.length) return null;
  const when = (c) => c.qualifiers?.P585?.[0]?.datavalue?.value?.time || '';
  const pref = (c) => (c.rank === 'preferred' ? 1 : 0);
  return all.slice().sort((a, b) => when(b).localeCompare(when(a)) || pref(b) - pref(a))[0];
}

// Area units Wikidata uses, in km².
const AREA_UNITS = { Q712226: 1, Q25343: 1e-6, Q35852: 0.01, Q232291: 2.589988, Q81292: 0.00404686 };

export function entityFacts(entity) {
  const facts = {};
  const pop = bestClaim(entity, 'P1082');
  if (pop) {
    facts.population = Number(pop.mainsnak.datavalue.value.amount);
    const t = pop.qualifiers?.P585?.[0]?.datavalue?.value?.time;
    if (t) facts.populationYear = t.slice(1, 5);
  }
  const elev = bestClaim(entity, 'P2044');
  if (elev) {
    const v = elev.mainsnak.datavalue.value;
    const n = Number(v.amount);
    if (/Q11573$/.test(v.unit)) facts.elevationM = n;          // metre
    else if (/Q3710$/.test(v.unit)) facts.elevationM = n * 0.3048; // foot
  }
  const area = bestClaim(entity, 'P2046');
  if (area) {
    const v = area.mainsnak.datavalue.value;
    const perKm2 = AREA_UNITS[String(v.unit).replace(/^.*\//, '')];
    if (perKm2 && Number(v.amount) > 0) facts.areaKm2 = Number(v.amount) * perKm2;
  }
  const img = bestClaim(entity, 'P18');
  if (img) facts.image = img.mainsnak.datavalue.value;
  return facts;
}

// Local languages to try after English: the country's main language first,
// then the language the map data links to (which is sometimes an odd one,
// e.g. Tajik for a Russian village).
const localLangs = (p, cc) => [...new Set([COUNTRY_LANG[cc], p?.wikiLang].filter(Boolean))];

// The map data occasionally links a place to the wrong Wikidata item (e.g.
// "Tesker" in Niger -> Dakoro Department, ~500 km away). Accept the article if
//  - its title shares one of the place's names, or
//  - one of Wikidata's own names for the item (any language) matches one of the
//    map's names (e.g. "Мамско-Чуйский район" for "Mamsko-Chuysky District"), or
//  - it lies within 100 km of the click.
async function plausibleArticle(a, p, lat, lon) {
  const mapNames = (p.allNames || p.names || []).map(coreName).filter((c) => c.length >= 3);
  const t = ` ${coreName(a.title)} `;
  if (mapNames.some((c) => t.includes(` ${c} `))) return true;
  const e = a.entity;
  if (e) {
    const wdNames = [
      ...Object.values(e.labels || {}).map((l) => l.value),
      ...Object.values(e.aliases || {}).flat().map((l) => l.value),
    ].map(coreName);
    if (wdNames.some((w) => mapNames.includes(w))) return true;
  }
  const j = await wikiApi(a.lang, {
    action: 'query', prop: 'coordinates', coprimary: 'primary', titles: a.title, redirects: '1',
  }).catch(() => null);
  const c = j?.query?.pages?.[0]?.coordinates?.[0];
  return !c || distanceM(lat, lon, c.lat, c.lon) <= 100000;
}

// The article for one place's tags: English, else a local-language one.
// A failing request is an error (the pop-up offers "Try again"), never a
// silent "no article": that would send the search on to a wrong answer.
async function articleForPlace(p, cc, lat, lon) {
  let a = null;
  if (p.qid) {
    const entity = await wikidataEntity(p.qid, !p.coarse);
    const links = entity?.sitelinks || {};
    if (links.enwiki) a = { lang: 'en', title: links.enwiki.title, entity };
    else {
      for (const lang of localLangs(p, cc)) {
        const local = links[`${lang.replace(/-/g, '_')}wiki`];
        if (local) { a = { lang, title: local.title, entity }; break; }
      }
    }
  } else if (p.wikiLang && p.wikiTitle) {
    // Only a Wikipedia tag: look for an English version, then the country's language.
    const j = await wikiApi(p.wikiLang, {
      action: 'query', prop: 'langlinks', lllimit: 'max', titles: p.wikiTitle, redirects: '1',
    });
    const page = j?.query?.pages?.[0];
    // The map data can point at a page that doesn't exist (e.g. "pt:Pante-Macassar",
    // the real one is "Pante Macassar"): then move on to the other fallbacks.
    if (!page || page.missing || page.invalid) return null;
    const links = page.langlinks || [];
    const find = (lang) => links.find((l) => l.lang === lang)?.title;
    const country = COUNTRY_LANG[cc];
    if (find('en')) a = { lang: 'en', title: find('en') };
    else if (country && country !== p.wikiLang && find(country)) a = { lang: country, title: find(country) };
    else a = { lang: p.wikiLang, title: page.title };
  }
  // `trusted` tags come from an exact id match (a sea's Marine Regions id, a
  // Wikidata search), not from hand-made map tags: no plausibility check.
  if (a && !p.coarse && !p.trusted && !(await plausibleArticle(a, p, lat, lon))) return null;
  return a;
}

// Places the map data doesn't link to Wikidata (e.g. Florencia, Colombia):
// search Wikipedia by name, accepting only an article whose title carries the
// name and whose coordinates are within 50 km of the click — or, without
// coordinates, whose title names the click's region or country.
// `context` is the region, `country` the country of the click.
async function searchByName(lat, lon, names, langs, context = '', country = '') {
  // "Tissi, Chad" vs "Tissi, Central African Republic" for a click in Chad.
  const here = [context, country].filter(Boolean).map(normName);
  const qualifiedHere = (title) => {
    const m = /^[^,(]+[,(]\s*([^)]+?)\)?\s*$/.exec(title);
    if (!m) return false;
    const q = normName(m[1]);
    return here.some((h) => h.includes(q) || q.includes(h));
  };
  // "Florencia" alone returns actresses; "Florencia Caquetá" returns the city.
  const queries = names.flatMap((name) => (context ? [[name, `${name} ${context}`], [name, name]] : [[name, name]]));
  for (const lang of langs) {
    // Keep the best match across all queries: "Warsaw Masovian Voivodeship"
    // finds "Warsaw Voivodeship (1975–1998)", plain "Warsaw" finds "Warsaw".
    let best = null;
    for (const [name, query] of queries) {
      const n = ` ${coreName(name)} `;
      if (n.trim().length < 3) continue;
      const j = await wikiApi(lang, {
        action: 'query', generator: 'search', gsrsearch: query, gsrlimit: '10', gsrnamespace: '0',
        prop: 'coordinates', coprimary: 'primary',
      }).catch(() => null);
      // Rank: the name itself ("Tashkent", "New York City"), then "Name, Region" /
      // "Name (…)" titles ("Florencia, Caquetá"), then anything containing the
      // name — so "New York Stock Exchange" can't win just by being closest.
      const rank = (title) => {
        if (coreName(title) === n.trim()) return 0;
        if (new RegExp(`^\\s*${n.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[,(]`).test(title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''))) return 1;
        return 2;
      };
      const hits = (j?.query?.pages || [])
        .filter((p) => normName(p.title).includes(n))
        .map((p) => {
          // "Name, Region" titles naming the click's own region/country rank
          // ahead of same-name places elsewhere ("Tissi, Chad" for a click in Chad).
          const r = rank(p.title) === 1 && !qualifiedHere(p.title) ? 1.5 : rank(p.title);
          const c = p.coordinates?.[0];
          // Without coordinates an article is only trusted when its title names
          // this region/country (counted as 50 km away, so a nearby one wins ties).
          return { title: p.title, rank: r, dist: c ? distanceM(lat, lon, c.lat, c.lon) : (r === 1 ? 50000 : Infinity) };
        })
        .filter((h) => h.dist <= 50000)
        .sort((a, b) => a.rank - b.rank || a.dist - b.dist);
      if (hits.length && (!best || hits[0].rank < best.rank)) best = { lang, ...hits[0] };
      if (best?.rank === 0) return best;
    }
    if (best) return best;
  }
  return null;
}

// The nearby article whose title matches one of the names best (exact, then
// contained), and whether it matched at all.
function bestMatch(hits, names) {
  const ns = names.map(normName);
  const score = (title) => {
    const t = normName(title);
    if (ns.includes(t)) return 0;
    if (ns.some((n) => n.includes(t))) return 1;
    return 2;
  };
  const sorted = hits.slice().sort((a, b) => score(a.title) - score(b.title) || a.dist - b.dist);
  return sorted.length ? { hit: sorted[0], matched: score(sorted[0].title) < 2 } : null;
}

// Without a name match: among articles close to the nearest one, prefer the
// biggest feature (a mountain or island over a museum or statue), then the
// nearest, and on an exact tie the shortest title — so "Mount Everest" beats
// "1963 American Mount Everest expedition" (same spot), and "McMurdo Station"
// (185 m) beats "Icestock" (239 m).
function bestNearby(hits) {
  if (!hits.length) return null;
  // Countries (incl. historic ones like "Gran Colombia") are pinned to their
  // capital, and events ("2003 El Nogal Club bombing") aren't places — neither
  // is a "nearby" answer.
  const usable = hits.filter((h) => h.type !== 'country' && h.type !== 'event');
  if (!usable.length) return null;
  const nearestUsable = Math.min(...usable.map((h) => h.dist));
  const close = usable.filter((h) => h.dist <= Math.max(500, nearestUsable * 2));
  // Features over 50 km across (regions, states) get no size bonus either.
  const dim = (h) => { const d = Number.parseFloat(h.dim) || 0; return d > 50000 ? 0 : d; };
  return close.sort((a, b) => dim(b) - dim(a) || a.dist - b.dist || a.title.length - b.title.length)[0];
}

const sameArticle = (a, b) => !!(a && b && a.lang === b.lang && a.title === b.title);

// The natural feature at the spot (features.js) against the other answers,
// e.g. October Revolution Island vs. Taymyrsky District:
//  - water always wins (Lake Geneva, not the town whose boundary reaches into
//    it), and so does ice over an empty district (the Greenland ice sheet)
//  - an article right at the click beats any area around it (a summit, a station)
//  - a town or village beats any feature around it (Tazhong, not the Taklamakan
//    Desert), and a roughly matched feature never pushes out a known place
//  - otherwise the smaller area is the more specific answer (a desert doesn't
//    push out the district inside it, an island does push out its district)
// Returns { pick } when that decides it, { lost } (the feature, to list under
// "also in this area") when the usual steps should pick, or null (no article).
const AT_SPOT_M = 1000;
async function featureChoice(lat, lon, geo, feature, nearbyHits, ownArticle) {
  const place = geo?.place && !geo.place.coarse ? geo.place : null;
  if (place && feature.qid && place.qid === feature.qid) return null; // the address already is the feature
  const tags = {
    type: 'feature', coarse: false, name: feature.name, names: [feature.name], allNames: [feature.name],
    qid: feature.qid, wikiLang: feature.wikiLang, wikiTitle: feature.wikiTitle, trusted: feature.source !== 'map',
  };
  // A failing lookup is an error ("Try again"), not "nothing here".
  let art = await articleForPlace(tags, geo?.cc, lat, lon);
  // No article of its own: what it is part of (North Pacific -> Pacific Ocean).
  for (const qid of feature.partOf || []) {
    if (art) break;
    art = await articleForPlace({ ...tags, qid, wikiLang: null, wikiTitle: null }, geo?.cc, lat, lon);
  }
  if (!art) return null;
  const lost = { name: feature.name, type: feature.type, article: art, rough: !!feature.rough };
  // Water and ice are the surface itself: nothing else is "there" (an empty
  // municipality on the Greenland ice sheet is still the ice sheet).
  const surface = feature.water || feature.ice;
  if (!feature.water) {
    const spot = bestNearby((await nearbyHits()).filter((h) => h.dist <= AT_SPOT_M && !(Number.parseFloat(h.dim) > 50000)));
    if (spot && !sameArticle(spot, art)) return { pick: { lang: spot.lang, title: spot.title, kind: 'nearby', dist: spot.dist }, lost };
    if ((SETTLEMENT_KEYS.includes(place?.type) && !feature.apart) || feature.rough) return { lost };
  }
  const own = place ? await ownArticle() : null;
  if (sameArticle(own, art)) return null; // one and the same: the usual steps show it
  if (own && !surface) {
    const ownArea = entityFacts(own.entity).areaKm2;
    const featureArea = entityFacts(art.entity).areaKm2;
    if (ownArea && featureArea && ownArea < featureArea) return { lost };
  }
  const ownName = place?.name || geo?.subName;
  return {
    pick: {
      ...art,
      kind: 'feature',
      water: !!feature.water,
      near: !!(feature.water || feature.apart), // "Near Charles Brook", not "In"
      context: ownName ? { name: ownName, article: own } : null, // the district it lies in
    },
  };
}

// The Wikipedia languages tried for a spot: English, then the local ones.
const aboutLangs = (geo) => ['en', ...localLangs(geo?.place, geo?.cc)].filter((l, i, arr) => arr.indexOf(l) === i);

// Articles within 10 km (Wikipedia's limit), in the first of `langs` that has
// any; fetched once and shared by the article choice and the "Nearby" list.
function nearbyFetcher(lat, lon, langs) {
  let nearby;
  return async () => {
    if (nearby) return nearby;
    nearby = [];
    for (const lang of langs) {
      const j = await wikiApi(lang, {
        action: 'query', list: 'geosearch', gscoord: `${lat}|${lon}`, gsradius: '10000', gslimit: '20', gsprop: 'dim|type',
      }).catch(() => null);
      const hits = j?.query?.geosearch || [];
      if (hits.length) { nearby = hits.map((h) => ({ ...h, lang })); break; }
    }
    return nearby;
  };
}

// "Nearby on Wikipedia": the nearest articles, minus those already on the card
// (`exclude` titles) and minus what isn't a place to visit: events ("2017
// Times Square car attack"), countries and regions pinned to one point
// ("Despotate of the Morea", "Syr-Darya Oblast" 276 m from central Tashkent).
const NEARBY_MAX = 8;
const NOT_A_PLACE = /^(country|event|adm)/;
export function pickNearby(hits, exclude = []) {
  const skip = new Set(exclude.filter(Boolean));
  const out = [];
  for (const h of [...hits].sort((a, b) => a.dist - b.dist)) {
    if (skip.has(h.title) || NOT_A_PLACE.test(h.type || '') || Number.parseFloat(h.dim) > 50000) continue;
    skip.add(h.title);
    out.push(h);
    if (out.length >= NEARBY_MAX) break;
  }
  return out;
}

// The picked places with a one-line description and a small photo (one
// request). Supplementary: if it fails, the list shows without them.
async function nearbyPlaces(nearbyHits, exclude) {
  const picked = pickNearby(await nearbyHits(), exclude);
  if (!picked.length) return [];
  const j = await wikiApi(picked[0].lang, {
    action: 'query', prop: 'description|pageimages', piprop: 'thumbnail', pithumbsize: '120',
    titles: picked.map((h) => h.title).join('|'),
  }).catch(() => null);
  const renamed = new Map((j?.query?.normalized || []).map((n) => [n.from, n.to]));
  const pages = new Map((j?.query?.pages || []).map((p) => [p.title, p]));
  return picked.map((h) => {
    const page = pages.get(renamed.get(h.title) || h.title);
    return {
      title: h.title, lang: h.lang, dist: h.dist, lat: h.lat, lon: h.lon,
      description: page?.description || '', thumb: page?.thumbnail?.source || null,
    };
  });
}

// Decide which article describes the clicked spot: the natural feature there
// (see featureChoice), else the address's article (addressArticle). Whichever
// doesn't win stays one click away. `prefer` ({ lang, title }) is an article
// already known to be the answer ("Surprise me" sent the user to it): it comes
// first, and what the spot itself turned out to be goes under "also".
async function chooseArticle(lat, lon, geo, feature, prefer, nearbyHits) {
  const cc = geo?.cc;
  const langs = aboutLangs(geo);
  // The address's own place article, looked up once.
  let own;
  const ownArticle = () => (own ||= articleForPlace(geo.place, cc, lat, lon));

  const f = feature ? await featureChoice(lat, lon, geo, feature, nearbyHits, ownArticle) : null;
  let pick, lost;
  if (prefer) {
    pick = { lang: prefer.lang, title: prefer.title, kind: 'place' };
    // The feature at the spot (whether it won or not) becomes an "also" entry.
    lost = f?.lost || (f?.pick?.kind === 'feature'
      ? { name: feature.name, type: feature.type, article: f.pick, rough: !!feature.rough } : null);
  } else {
    pick = f?.pick || await addressArticle(lat, lon, geo, { langs, nearbyHits, ownArticle });
    lost = f?.lost;
  }
  if (!pick && lost) { // nothing else here: the feature after all
    pick = { ...lost.article, kind: 'feature', rough: lost.rough, water: !!feature.water };
    lost = null;
  }
  if (!pick) return null;
  // "Also in this area": the feature that didn't win, then the bigger ones
  // around the spot. Their articles are supplementary: if that lookup fails,
  // the card simply shows fewer.
  const around = feature?.around || [];
  const links = around.length ? await articlesFor(around.map((a) => a.qid), cc).catch(() => ({})) : {};
  const aroundEntries = around.filter((a) => links[a.qid]).map((a) => ({ name: a.name, type: a.type, rough: a.rough, article: links[a.qid] }));
  return { ...pick, also: alsoList(pick, lost, aroundEntries, geo) };
}

// At most ALSO_MAX entries: none repeating the main article, the district tag
// or each other, and no surrounding feature the title or heading already names
// ("Greenland" under the Greenland ice sheet). Rough matches go last.
const ALSO_MAX = 4;
export function alsoList(pick, lost, around, geo) {
  const named = normName(`${pick.title} ${geo?.label || ''}`);
  const entries = [lost, ...around.filter((a) => !named.includes(normName(a.name)))].filter(Boolean);
  const out = [];
  for (const e of [...entries.filter((x) => !x.rough), ...entries.filter((x) => x.rough)]) {
    const repeats = [pick, pick.context?.article, pick.sub, ...out.map((o) => o.article)].some((a) => sameArticle(a, e.article));
    if (!repeats && out.length < ALSO_MAX) out.push(e);
  }
  return out;
}

// The article for the address:
//  0. a click inside a city (district / neighbourhood): the city, with the part as a link
//  1. the exact place's own article (village, town, ...)
//  2. a nearby article whose title matches the place's name, or a name search
//  3. the containing town/city, or the wider area's article — zoomed-in clicks
//  4. the nearest article within 10 km
//  5. the region (state / province) as a last resort
// A title matching a known name wins over a merely closer article ("Tikopia"
// beats "Tikopia language" at 0 m).
async function addressArticle(lat, lon, geo, { langs, nearbyHits, ownArticle }) {
  const cc = geo?.cc;
  // 0. Clicked inside a city: people mean the city ("Tashkent", not "Mirabad
  //    District"). The district's own article stays one click away.
  if (geo?.inCity) {
    const m = bestMatch(await nearbyHits(), geo.parentNames);
    const city = m?.matched ? { lang: m.hit.lang, title: m.hit.title }
      : await searchByName(lat, lon, geo.parentNames, langs, geo.stateName, geo.country);
    if (city) {
      const sub = geo.place ? await ownArticle().catch(() => null) : null;
      return { lang: city.lang, title: city.title, kind: 'city', subName: geo.subName, sub: geo.subName ? sub : null };
    }
  }

  // 1. The exact place's own article.
  if (geo?.place && !geo.place.coarse) {
    const a = await ownArticle();
    if (a) return { ...a, kind: 'place' };
  }

  const ownNames = geo?.place?.coarse ? [] : (geo?.names || []);
  const own = bestMatch(await nearbyHits(), ownNames);
  if (own?.matched) return { lang: own.hit.lang, title: own.hit.title, kind: 'place', dist: own.hit.dist };

  // The place has a name but no Wikidata link: search for it by name.
  if (ownNames.length && !geo.place?.qid) {
    const s = await searchByName(lat, lon, ownNames, langs, geo.stateName, geo.country);
    if (s) return { lang: s.lang, title: s.title, kind: 'place', dist: s.dist };
  }

  // The containing town/city named in the panel, e.g. Longyearbyen.
  if (geo?.parentNames?.length) {
    const m = bestMatch(await nearbyHits(), geo.parentNames);
    if (m?.matched) {
      return { lang: m.hit.lang, title: m.hit.title, kind: geo.place ? 'wider' : 'place', narrowName: geo.place?.name, dist: m.hit.dist };
    }
  }

  if (geo && geo.zoom > 10) {
    const wider = placeTags(await nominatimReverse(lat, lon, 10).catch(() => null));
    if (wider && !wider.coarse && (!geo.place || wider.qid !== geo.place.qid)) {
      const a = await articleForPlace(wider, cc, lat, lon);
      if (a) return { ...a, kind: geo.place ? 'wider' : 'place', narrowName: geo.place?.name };
      const m = bestMatch(await nearbyHits(), wider.names);
      if (m?.matched) {
        return { lang: m.hit.lang, title: m.hit.title, kind: geo.place ? 'wider' : 'place', narrowName: geo.place?.name, dist: m.hit.dist };
      }
    }
  }

  const near = bestNearby(await nearbyHits());
  if (near) return { lang: near.lang, title: near.title, kind: 'nearby', dist: near.dist };

  // Last resort on land: the state / province the spot lies in.
  if (geo) {
    const region = geo.place?.coarse ? geo.place : placeTags(await nominatimReverse(lat, lon, 5).catch(() => null));
    if (region) {
      const a = await articleForPlace(region, cc, lat, lon);
      if (a) return { ...a, kind: 'region', regionType: region.type };
    }
  }
  return null;
}

async function imageCredit(lang, file) {
  const j = await wikiApi(lang, {
    action: 'query', titles: `File:${file}`, prop: 'imageinfo', iiprop: 'extmetadata|url',
    iiextmetadatafilter: 'Artist|LicenseShortName',
  }).catch(() => null);
  const ii = j?.query?.pages?.[0]?.imageinfo?.[0];
  if (!ii) return null;
  const meta = ii.extmetadata || {};
  // Artist is HTML; keep only its text.
  const artist = meta.Artist?.value
    ? new DOMParser().parseFromString(meta.Artist.value, 'text/html').body.textContent.trim().replace(/\s+/g, ' ')
    : '';
  return { artist: artist.slice(0, 120), license: meta.LicenseShortName?.value || '', page: ii.descriptionurl };
}

// `feature` is fetchFeature's result for the spot (or a promise of it), if any;
// `prefer` an article to show first (see chooseArticle).
export async function fetchAbout(lat, lon, geo, feature = null, prefer = null) {
  const nearbyHits = nearbyFetcher(lat, lon, aboutLangs(geo));
  const pick = await chooseArticle(lat, lon, geo, await feature, prefer, nearbyHits);
  if (!pick) return null;

  // A local-language pick may have an English version the earlier steps
  // couldn't see (e.g. the map says "Hà Nội", the English article is "Hanoi").
  if (pick.lang !== 'en') {
    const ll = await wikiApi(pick.lang, {
      action: 'query', prop: 'langlinks', lllang: 'en', titles: pick.title, redirects: '1',
    }).catch(() => null);
    const en = ll?.query?.pages?.[0]?.langlinks?.[0]?.title;
    if (en) { pick.lang = 'en'; pick.title = en; pick.entity = null; }
  }

  const j = await wikiApi(pick.lang, {
    action: 'query', prop: 'extracts|pageimages|info|pageprops', exintro: '1', explaintext: '1',
    piprop: 'thumbnail|name', pithumbsize: '1000', inprop: 'url', ppprop: 'wikibase_item',
    titles: pick.title, redirects: '1',
  });
  const page = j.query?.pages?.[0];
  if (!page || page.missing || !page.extract) return null;

  // Facts (and a fallback photo) come from the article's Wikidata item.
  // (Skipped for whole regions: their population isn't about the spot, and a
  // country's full Wikidata entry is ~1 MB.)
  const qid = page.pageprops?.wikibase_item;
  const entity = pick.kind === 'region' ? null
    : pick.entity && pick.entity.id === qid && pick.entity.claims ? pick.entity
    : await wikidataEntity(qid).catch(() => null);
  const facts = entityFacts(entity);

  // Photo: the article's main image unless it is an SVG (maps, flags, coats of
  // arms), then Wikidata's image, else none.
  const isPhoto = (f) => f && !/\.svg$/i.test(f);
  let file = null, src = null;
  if (isPhoto(page.pageimage) && page.thumbnail) { file = page.pageimage; src = page.thumbnail.source; }
  else if (isPhoto(facts.image)) {
    file = facts.image;
    src = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=1000`;
  }
  // Nearby places, minus everything the card already shows.
  const onCard = [page.title, pick.title, pick.sub?.title, pick.context?.article?.title, ...(pick.also || []).map((a) => a.article?.title)];
  const [credit, nearby] = await Promise.all([
    file ? imageCredit(pick.lang, file) : null,
    nearbyPlaces(nearbyHits, onCard),
  ]);

  return {
    title: page.title,
    url: page.fullurl,
    lang: pick.lang,
    kind: pick.kind,
    dist: pick.dist,
    narrowName: pick.narrowName,
    regionType: pick.regionType, // 'country' when the fallback is a whole country
    subName: pick.subName, // the district / neighbourhood clicked, when showing its city
    sub: pick.sub,         // its own article ({ lang, title }), if it has one
    rough: pick.rough,     // the feature was matched by its size, not an outline
    water: pick.water,
    near: pick.near,
    // The district a feature lies in ("In Taymyrsky District")...
    context: pick.context ? {
      name: pick.context.name,
      article: pick.context.article ? { lang: pick.context.article.lang, title: pick.context.article.title } : null,
    } : null,
    // ...and what else is at the spot: the archipelago around an island, the
    // desert around a district, ... (smallest first)
    also: (pick.also || []).map((a) => ({
      name: a.name, type: a.type || null, rough: !!a.rough, article: { lang: a.article.lang, title: a.article.title },
    })),
    // Plain-text extracts leave empty brackets where pronunciation guides were
    // ("Tashkent ( ), also spelled…"); drop those.
    paragraphs: page.extract.split('\n')
      .map((p) => p.replace(/\s*\((?:\s|[;,])*\)/g, '').replace(/\s+([,.;])/g, '$1').trim())
      .filter(Boolean),
    photo: src ? { src, credit } : null,
    facts,
    nearby, // [{ title, lang, dist, lat, lon, description, thumb }], nearest first
  };
}
