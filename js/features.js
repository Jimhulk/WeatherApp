// What is physically at a clicked spot (a lake, island, glacier, desert, sea)
// when the address alone doesn't say: an Arctic island only shows up as
// "Taymyrsky District", and open sea has no address at all.
// Sources (fetchFeature at the end decides the order and which are needed):
//  1. the map's natural features (lakes, glaciers, bays, rivers) with their outline
//  2. the map's islands and islets around the click, with their outline
//  3. Marine Regions' sea areas (the IHO limits of oceans and seas)
//  4. Wikidata features around the click (bigger islands, archipelagos, deserts,
//     national parks...), checked against their map outline, or, for compact
//     shapes the map has no outline for (the Sahara), roughly by their size.
// The map service (Nominatim) is free and asks for at most one request per
// second; its searches are the expensive kind, so they run only where needed.
import { distanceM, normName } from './util.js';
import { fetchRetry } from './net.js';
import { nominatimNatural, nominatimNearby, nominatimOutlines, SETTLEMENT_KEYS } from './geocode.js';
import { bestClaim, entityFacts, wikidataEntities, wikidataSearch } from './wiki.js';

// ---------- Geometry ----------

// Ray casting on one GeoJSON ring of [lon, lat]. Rings crossing the 180°
// meridian (Chukotka, Fiji) are shifted to 0–360° first.
function inRing(lat, lon, ring) {
  let min = Infinity, max = -Infinity;
  for (const [x] of ring) { if (x < min) min = x; if (x > max) max = x; }
  const wraps = max - min > 180;
  const shift = (x) => (wraps && x < 0 ? x + 360 : x);
  const px = shift(lon);
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = shift(ring[i][0]), yi = ring[i][1], xj = shift(ring[j][0]), yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && px < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Is the point inside a GeoJSON Polygon / MultiPolygon? Holes (an island in a
// lake) count as outside.
export function inGeometry(lat, lon, g) {
  const polygons = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
  return polygons.some((rings) => rings.reduce((inside, ring) => (inRing(lat, lon, ring) ? !inside : inside), false));
}

// Distance in metres from the point to a GeoJSON LineString / MultiLineString
// (flat-earth approximation, fine at river scale). Infinity for other shapes.
export function distanceToLineM(lat, lon, g) {
  const lines = g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : [];
  const k = Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - lon) * k, ay = line[i - 1][1] - lat;
      const dx = (line[i][0] - lon) * k - ax, dy = line[i][1] - lat - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy) * 111320);
    }
  }
  return best;
}

// ---------- 1. The map's natural features ----------

// Water bodies count even inside a town's boundary (Lake Geneva rather than
// Thonon-les-Bains); rivers, glaciers or woods only outside settlements, so a
// city click still shows the city ("city first").
const WATER_TYPES = new Set(['bay', 'strait', 'water', 'lake', 'reservoir', 'lagoon', 'basin', 'river']);
const RIVER_REACH_M = 150; // a click this close to a river line is "on" it

async function naturalFeature(lat, lon, geo, signal) {
  const j = await nominatimNatural(lat, lon, signal);
  if (!j?.name) return null;
  const isRiver = j.category === 'waterway' || j.extratags?.water === 'river' || j.type === 'river';
  const water = isRiver || j.category === 'water' || WATER_TYPES.has(j.type);
  const inside = inGeometry(lat, lon, j.geojson);
  const onRiver = !inside && j.category === 'waterway' && j.type === 'river' && distanceToLineM(lat, lon, j.geojson) <= RIVER_REACH_M;
  if (!inside && !onRiver) return null;
  if (geo?.inSettlement && !(water && !isRiver)) return null;
  return { ...mapTags(j), water, ice: j.type === 'glacier' };
}

// Name and Wikidata / Wikipedia tags of a map object.
function mapTags(j) {
  const tag = /^([a-z][a-z0-9-]*):(.+)$/.exec(j.extratags?.wikipedia || '');
  return {
    name: j.name,
    qid: /^Q\d+$/.test(j.extratags?.wikidata || '') ? j.extratags.wikidata : null,
    wikiLang: tag ? tag[1] : null,
    wikiTitle: tag ? tag[2] : null,
    type: j.type, // 'island', 'islet', 'lake', 'glacier', ...
    water: false,
    source: 'map', // map tags can be wrong: the article gets a plausibility check
  };
}

// ---------- 2. Islands on the map ----------

// Small islands often have no Wikidata entry (the Pigeon Islands of
// Newfoundland) or no recorded area (Slityy, Severnaya Zemlya), but the map has
// them all. Islands, then islets, centred within this distance of the click
// are listed; those whose bounding box holds the click get their outline
// checked, smallest first. Bigger islands come from Wikidata (step 4).
const ISLAND_SEARCH_KM = 10;
const ISLAND_OUTLINE_DEG = 0.0005; // ~50 m: keeps a 300 m islet's shape

const boxHolds = (bb, lat, lon) => {
  const [s, n, w, e] = (bb || []).map(Number);
  return lat >= s && lat <= n && lon >= w && lon <= e;
};
const boxArea = (bb) => {
  const [s, n, w, e] = bb.map(Number);
  return (n - s) * (e - w);
};

// Options: `skipIfHolds` ([lat, lon]) ignores an island containing that point
// (the village a click was filed under: a village on the island comes first);
// `isletsNearIslandsOnly` skips the islet search where there are no islands at
// all (open ocean), to spare the map service a search.
async function mapIsland(lat, lon, signal, { skipIfHolds = null, isletsNearIslandsOnly = false } = {}) {
  for (const category of ['island', 'islet']) {
    const found = await nominatimNearby(category, lat, lon, ISLAND_SEARCH_KM, signal);
    if (category === 'island' && !found.length && isletsNearIslandsOnly) return null;
    const hits = found
      .filter((h) => h.name && boxHolds(h.boundingbox, lat, lon) && /^(node|way|relation)$/.test(h.osm_type))
      .sort((a, b) => boxArea(a.boundingbox) - boxArea(b.boundingbox))
      .slice(0, 10);
    if (!hits.length) continue;
    const key = (o) => `${o.osm_type}${o.osm_id}`;
    const outlines = new Map((await nominatimOutlines(hits.map((h) => `${h.osm_type[0].toUpperCase()}${h.osm_id}`), signal, ISLAND_OUTLINE_DEG))
      .map((o) => [key(o), o.geojson]));
    const island = hits.find((h) => inGeometry(lat, lon, outlines.get(key(h))));
    if (island) {
      if (skipIfHolds && inGeometry(skipIfHolds[0], skipIfHolds[1], outlines.get(key(island)))) return null;
      return mapTags(island);
    }
  }
  return null;
}

// ---------- 3. Seas and oceans ----------

async function seaArea(lat, lon, signal) {
  const q = new URLSearchParams({
    service: 'WFS', version: '1.0.0', request: 'GetFeature', typeName: 'MarineRegions:iho',
    outputFormat: 'application/json', propertyName: 'name,mrgid',
    CQL_FILTER: `INTERSECTS(the_geom,POINT(${Number(lon)} ${Number(lat)}))`, // x y = lon lat
  });
  const res = await fetchRetry(`https://geo.vliz.be/geoserver/MarineRegions/wfs?${q}`, { signal, timeoutMs: 10000 });
  if (!res.ok) return null;
  const sea = (await res.json()).features?.[0]?.properties;
  if (!sea?.name) return null;
  // Wikidata records each sea's Marine Regions id (P3006). Its English name
  // reads better than the IHO one ("Andaman Sea", not "Andaman or Burma Sea"),
  // and what it is part of stands in when it has no article of its own
  // (North Pacific Ocean -> Pacific Ocean).
  const [qid] = Number.isInteger(sea.mrgid) ? await wikidataSearch(`haswbstatement:P3006=${sea.mrgid}`, 1, signal) : [];
  const [e] = qid ? await wikidataEntities([qid], signal) : [];
  return {
    name: e?.labels?.en?.value || sea.name,
    qid: qid || null,
    partOf: (e?.claims?.P361 || []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean),
    type: /ocean/i.test(sea.name) ? 'ocean' : 'sea',
    water: true,
    source: 'sea',
  };
}

// ---------- 4. Wikidata features ----------

// Wikidata classes ("instance of") of the features looked up, by how they may
// be matched: compact land shapes roughly by size when the map has no outline;
// elongated shapes (ranges, peninsulas, parks) and water only by an outline.
const ROUGH_OK = { Q23442: 'island', Q207524: 'islet', Q42523: 'atoll', Q33837: 'archipelago', Q8514: 'desert' };
const OUTLINE_ONLY = {
  Q34763: 'peninsula', Q46831: 'mountain range', Q75520: 'plateau', Q160091: 'plain', Q12599: 'ice sheet',
  Q35666: 'glacier', Q46169: 'national park', Q179049: 'nature reserve',
};
const WATER_CLASSES = { Q23397: 'lake', Q165: 'sea', Q1322134: 'gulf', Q39594: 'bay', Q37901: 'strait' };
const ICE_CLASSES = ['Q12599', 'Q35666']; // ice sheet, glacier: like water, the surface itself
const ISLAND_CLASSES = ['Q23442', 'Q207524', 'Q42523']; // island, islet, atoll
const ARCHIPELAGO = 'Q33837';
const CLASS_NAMES = Object.assign({}, ROUGH_OK, OUTLINE_ONLY, WATER_CLASSES);
const ALL_CLASSES = Object.keys(CLASS_NAMES);
// Without an outline, a feature counts when the click lies well inside the
// circle of its area around its centre point.
const ROUGH_REACH = 0.6;
const OUTLINES_CHECKED = 10;

// Search radii: features near the click, plus the biggest ones further away
// (the Sahara's centre point is ~1,000 km from much of the Sahara).
const NEAR_KM = 100, WIDE_KM = 1500;

// Returns { found, islandsNear }: every feature containing the click, smallest
// (most specific) first, and whether Wikidata knows of islands within NEAR_KM;
// where it doesn't, there's no point asking the map for small islands.
async function wikidataFeature(lat, lon, elevation, signal) {
  const classes = ALL_CLASSES.map((q) => `P31=${q}`).join('|');
  const [near, wide] = await Promise.all([
    wikidataSearch(`haswbstatement:${classes} nearcoord:${NEAR_KM}km,${lat},${lon}`, 50, signal),
    wikidataSearch(`haswbstatement:${classes} nearcoord:${WIDE_KM}km,${lat},${lon}`, 20, signal),
  ]);
  const entities = await wikidataEntities([...new Set([...near, ...wide])], signal);
  const typesOf = (e) => (e.claims?.P31 || []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
  const nearIds = new Set(near);
  const islandsNear = entities.some((e) => nearIds.has(e.id)
    && typesOf(e).some((t) => ISLAND_CLASSES.includes(t) || t === ARCHIPELAGO));

  const candidates = [];
  for (const e of entities) {
    const area = entityFacts(e).areaKm2;
    const at = bestClaim(e, 'P625')?.mainsnak.datavalue.value;
    const types = typesOf(e);
    if (!area || !at || !types.some((t) => ALL_CLASSES.includes(t))) continue;
    const radiusKm = Math.sqrt(area / Math.PI);
    const distKm = distanceM(lat, lon, at.latitude, at.longitude) / 1000;
    if (distKm > 1.5 * radiusKm + 2) continue; // can't reach the click
    const osm = bestClaim(e, 'P402')?.mainsnak.datavalue.value;
    candidates.push({
      e, area, radiusKm, distKm,
      osm: /^\d+$/.test(osm || '') ? osm : null,
      water: types.some((t) => t in WATER_CLASSES),
      ice: types.some((t) => ICE_CLASSES.includes(t)),
      island: types.some((t) => ISLAND_CLASSES.includes(t)),
      roughOk: types.some((t) => t in ROUGH_OK),
      type: types.map((t) => CLASS_NAMES[t]).find(Boolean),
    });
  }
  // Smallest first: the most specific feature that contains the click wins
  // (October Revolution Island over the Severnaya Zemlya archipelago).
  candidates.sort((a, b) => a.area - b.area);
  const toCheck = candidates.filter((c) => c.osm).slice(0, OUTLINES_CHECKED);
  const outlines = new Map((await nominatimOutlines(toCheck.map((c) => `R${c.osm}`), signal))
    .map((o) => [String(o.osm_id), o.geojson]));

  const found = [];
  for (const c of candidates) {
    const outline = c.osm && outlines.get(c.osm);
    const holds = outline
      ? inGeometry(lat, lon, outline)
      // No outline on the map: compact land shapes only, never at sea level
      // (sea-level clicks next to an island are usually in the water).
      : c.roughOk && !c.water && elevation !== 0 && c.distKm <= ROUGH_REACH * c.radiusKm;
    if (!holds) continue;
    const labels = c.e.labels || {};
    found.push({
      name: (labels.en || labels.mul || Object.values(labels)[0])?.value || c.e.id,
      qid: c.e.id,
      type: c.type,
      water: c.water,
      ice: c.ice,
      island: c.island,
      rough: !outline,
      source: 'wikidata',
    });
  }
  return { found, islandsNear };
}

// ---------- Putting it together ----------

const nullUnlessAborted = (err) => {
  if (err.name === 'AbortError') throw err;
  return null; // a failing source just means "not found": the place still shows
};

// Land south of this is Antarctica (the Antarctic Treaty's definition).
const ANTARCTIC_LAT = -60;

// The feature at the spot, or null. `elevation` (metres, from the weather
// data) is exactly 0 over the sea, which is how open water is told apart.
// Its `around` lists the other features that contain the spot, smallest first
// (the archipelago around an island, the desert around a district...).
export async function fetchFeature(lat, lon, geo, elevation, signal) {
  const natural = await naturalFeature(lat, lon, geo, signal).catch(nullUnlessAborted);
  if (geo?.inSettlement) {
    // In a town only water counts (naturalFeature), and nothing is listed around it.
    if (natural) return natural;
    // The map files an uninhabited islet under the nearest village's point
    // ("Pigeon Island" -> Charles Brook, on the mainland). Zoomed in, the islet
    // is what's there, unless the village is on it (city first). A click filed
    // under an area or road (Venice's districts) is in the settlement itself.
    if (geo.zoom <= 10 || !geo.atPoint) return null;
    const islet = await mapIsland(lat, lon, signal, { skipIfHolds: geo.at }).catch(nullUnlessAborted);
    return islet && { ...islet, apart: true }; // not part of the village the address names
  }
  let main = natural;
  // At sea level: an island (a small one can sit at "elevation 0" in the
  // coarse elevation data), else the sea; both looked up at once. Open sea
  // needs nothing more: no feature contains a sea.
  const atSeaLevel = !geo || elevation === 0;
  if (!main && atSeaLevel) {
    const seaLookup = seaArea(lat, lon, signal).catch(nullUnlessAborted);
    main = await mapIsland(lat, lon, signal, { isletsNearIslandsOnly: true }).catch(nullUnlessAborted);
    const sea = await seaLookup;
    if (!main && sea) return sea;
  }
  // Wikidata: every feature containing the spot. It needs no map-service
  // searches, so it runs first on land; the map's own islands only where
  // Wikidata didn't place the click on an island exactly but knows of islands
  // nearby (it lacks many small ones: Slityy, Pigeon Island).
  const wd = await wikidataFeature(lat, lon, elevation, signal).catch(nullUnlessAborted);
  const found = wd?.found || [];
  if (!main) {
    const best = found[0];
    if (!(best?.island && !best.rough) && !atSeaLevel && wd?.islandsNear) {
      main = await mapIsland(lat, lon, signal).catch(nullUnlessAborted);
    }
    main ||= best;
  }
  // The map has no address or outline for most of Antarctica.
  if (!main && lat < ANTARCTIC_LAT && elevation !== 0) {
    main = { name: 'Antarctica', qid: 'Q51', type: 'continent', water: false, ice: true, source: 'antarctica' };
  }
  if (!main) return null;
  const around = found.filter((f) => f.qid !== main.qid && f.name !== main.name);
  return around.length ? { ...main, around } : main;
}

// The panel's place name with the feature in front ("October Revolution
// Island, Taymyrsky District, Krasnoyarsk Krai, Russia"), unless it already
// names it, the spot is a town or village (Tazhong, not "Taklamakan Desert,
// Tazhong"; water still leads: "Gulf of Bothnia, Merikarvia"), or the feature
// was only matched roughly.
export function featureLabel(feature, geo) {
  const rest = geo?.label || '';
  if (!rest) return feature.name;
  if (feature.rough || (!feature.water && !feature.apart && SETTLEMENT_KEYS.includes(geo.place?.type))) return rest;
  return normName(rest).includes(normName(feature.name)) ? rest : `${feature.name}, ${rest}`;
}
