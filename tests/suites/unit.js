// Unit tests: pure functions with fixed inputs (no weather, place or radio services needed).
T.suite(async (T) => {
  const P = T.app.pure;
  const setUnits = (u) => T.click(`.unit-toggle [data-units="${u}"]`);

  await T.test('weather codes: description and day/night icon', () => {
    T.eq(P.weatherInfo(0, true).desc, 'Clear sky');
    T.eq(P.weatherInfo(0, true).icon, '☀️');
    T.eq(P.weatherInfo(0, false).icon, '🌙', 'clear night shows a moon');
    T.eq(P.weatherInfo(3, false).icon, '☁️', 'overcast has no night variant');
    T.eq(P.weatherInfo(12345).desc, 'Unknown', 'unknown code');
  });

  await T.test('metric formatting', () => {
    setUnits('metric');
    T.eq(P.fmt.temp(21.4), '21°C');
    T.eq(P.fmt.tempShort(-3.6), '-4°');
    T.eq(P.fmt.speed(14.6), '15 km/h');
    T.eq(P.fmt.precip(1.24), '1.2 mm');
    T.eq(P.fmt.snow(2.25), '2.3 cm');
    T.eq(P.fmt.dist(24140), '24 km');
    T.eq(P.fmt.dist(600), '0.6 km');
    T.eq(P.fmt.pct(66.6), '67%');
  });

  await T.test('imperial formatting (°F, mph, in, mi)', () => {
    setUnits('imperial');
    try {
      T.eq(P.fmt.temp(0), '32°F');
      T.eq(P.fmt.temp(100), '212°F');
      T.eq(P.fmt.speed(100), '62 mph');
      T.eq(P.fmt.precip(25.4), '1 in');
      T.eq(P.fmt.snow(2.54), '1 in');
      T.eq(P.fmt.dist(1609.344), '1 mi');
    } finally { setUnits('metric'); }
  });

  await T.test('missing values show a dash', () => {
    for (const f of ['temp', 'tempShort', 'speed', 'precip', 'snow', 'dist', 'pct']) {
      T.eq(P.fmt[f](null), '–', `fmt.${f}(null)`);
      T.eq(P.fmt[f](NaN), '–', `fmt.${f}(NaN)`);
    }
  });

  await T.test('compass directions', () => {
    T.eq(P.compass(0), 'N'); T.eq(P.compass(350), 'N'); T.eq(P.compass(90), 'E');
    T.eq(P.compass(225), 'SW'); T.eq(P.compass(null), '');
  });

  await T.test('HTML escaping', () => {
    T.eq(P.escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });

  await T.test('time helpers', () => {
    T.eq(P.hourOf('2026-11-16T07:30'), 7.5);
    T.eq(P.timeOf('2026-11-16T07:30'), '07:30');
    const d = P.parseDate('2026-11-16');
    T.eq(d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(), 20261116);
  });

  await T.test('sunrise/sunset incl. polar night and midnight sun', () => {
    const daily = {
      sunrise: ['2026-11-16T07:10', '2026-11-16T00:00', '2026-11-17T00:00'],
      sunset: ['2026-11-16T17:18', '2026-11-16T00:00', '2026-11-18T00:00'],
      daylight_duration: [36480, 0, 86400],
    };
    const normal = P.sunInfo(daily, 0);
    T.eq(normal.polar, null); T.eq(normal.rise, '07:10'); T.eq(normal.set, '17:18');
    T.eq(P.sunInfo(daily, 1).polar, 'night');
    T.eq(P.sunInfo(daily, 1).rise, 'None', 'polar night must not show 00:00');
    T.eq(P.sunInfo(daily, 2).polar, 'day');
    T.eq(P.sunInfo(daily, 2).note, 'Midnight sun');
  });

  await T.test('air-quality bands (European AQI)', () => {
    T.eq(P.aqiBand(0).label, 'Good'); T.eq(P.aqiBand(20).label, 'Good'); T.eq(P.aqiBand(20.1).label, 'Fair');
    T.eq(P.aqiBand(60).label, 'Moderate'); T.eq(P.aqiBand(100).label, 'Very poor'); T.eq(P.aqiBand(140).label, 'Extremely poor');
    T.eq(P.aqiBand(null), null);
  });

  await T.test('pollen levels', () => {
    T.eq(P.pollenLevel(5), 'low'); T.eq(P.pollenLevel(10), 'moderate'); T.eq(P.pollenLevel(60), 'high'); T.eq(P.pollenLevel(250), 'very high');
  });

  await T.test('hour ranges, argmax/argmin, sum/avg with gaps', () => {
    const hours = ['00:00', '01:00', '02:00', '03:00', '04:00'];
    T.eq(JSON.stringify(P.rangeText(hours, [0, 60, 70, 0, 55], (v) => v >= 50)), JSON.stringify(['01:00–02:59', '04:00–04:59']));
    T.eq(P.argMax([null, 3, 9, NaN, 2]), 2); T.eq(P.argMin([null, 3, 9, NaN, 2]), 4); T.eq(P.argMax([null, null]), -1);
    T.eq(P.sum([1, null, 2]), 3); T.eq(P.avg([2, null, 4]), 3); T.eq(P.avg([null]), null);
  });

  await T.test('daily means from hourly values', () => {
    const hourly = { time: ['2026-11-16T00:00', '2026-11-16T01:00', '2026-11-17T00:00'], relative_humidity_2m: [60, 80, 50], cloud_cover: [10, 30, 100] };
    const m = P.dailyMeans(hourly, ['2026-11-16', '2026-11-17', '2026-11-18']);
    T.eq(m[0].hum, 70); T.eq(m[0].cloud, 20); T.eq(m[1].cloud, 100); T.eq(m[2].hum, null);
  });

  await T.test('air series aligned to weather hours; worst daily AQI', () => {
    const air = { hourly: { time: ['2026-11-16T00:00', '2026-11-16T01:00'], european_aqi: [30, 55] } };
    air.index = new Map(air.hourly.time.map((t, k) => [t, k]));
    T.eq(JSON.stringify(P.airSeries(air, ['2026-11-16T01:00', '2026-11-16T05:00'], 'european_aqi')), JSON.stringify([55, null]));
    T.eq(P.dailyWorstAqi(air, '2026-11-16'), 55); T.eq(P.dailyWorstAqi(air, '2026-11-17'), null); T.eq(P.dailyWorstAqi(null, '2026-11-16'), null);
  });

  await T.test('name normalisation (accents, punctuation, admin words)', () => {
    T.eq(P.normName('São Paulo'), ' sao paulo ');
    T.eq(P.normName('Pante-Macassar'), ' pante macassar ');
    T.eq(P.coreName('Municipal Unit of Lerna'), 'lerna');
    T.eq(P.coreName('Tazhong Town'), 'tazhong');
    T.eq(P.coreName('New York City'), 'new york');
    T.eq(P.coreName('Мамско-Чуйский район'), P.coreName('Мамско Чуйский район'));
  });

  await T.test('great-circle distance', () => {
    T.near(P.distanceM(0, 0, 0, 1), 111195, 50, '1° of longitude at the equator');
    T.near(P.distanceM(51.5074, -0.1278, 48.8566, 2.3522), 343500, 1500, 'London–Paris');
  });

  await T.test('Wikidata: newest statement wins, preferred breaks ties', () => {
    const claim = (amount, time, rank = 'normal') => ({ rank, mainsnak: { datavalue: { value: { amount } } }, qualifiers: time ? { P585: [{ datavalue: { value: { time } } }] } : undefined });
    const e = { claims: { P1082: [claim('+311760', '+2018-01-01T00:00:00Z', 'preferred'), claim('+355443', '+2021-00-00T00:00:00Z'), claim('+1', null, 'deprecated')] } };
    T.eq(P.bestClaim(e, 'P1082').mainsnak.datavalue.value.amount, '+355443');
    T.eq(P.bestClaim(e, 'P9999'), null);
  });

  await T.test('Wikidata facts: population year, elevation in metres or feet, photo', () => {
    const snak = (value, extra = {}) => ({ rank: 'normal', mainsnak: { datavalue: { value } }, ...extra });
    const facts = P.entityFacts({ claims: {
      P1082: [snak({ amount: '+1000' }, { qualifiers: { P585: [{ datavalue: { value: { time: '+2020-01-01T00:00:00Z' } } }] } })],
      P2044: [snak({ amount: '+1000', unit: 'http://www.wikidata.org/entity/Q3710' })],
      P18: [snak('Example.jpg')],
    } });
    T.eq(facts.population, 1000); T.eq(facts.populationYear, '2020'); T.near(facts.elevationM, 304.8, 0.01); T.eq(facts.image, 'Example.jpg');
    T.eq(JSON.stringify(P.entityFacts(null)), '{}');
  });

  await T.test('map lookups: place types, coarse regions, Wikipedia tags', () => {
    const village = P.placeTags({ addresstype: 'village', name: 'Andritsa', extratags: { wikidata: 'Q21590091', wikipedia: 'el:Ανδρίτσα' }, namedetails: { 'name:en': 'Andritsa' } });
    T.eq(village.coarse, false); T.eq(village.qid, 'Q21590091'); T.eq(village.wikiLang, 'el');
    T.eq(P.placeTags({ addresstype: 'road', name: 'Main St' }), null, 'a road is not a place');
    T.eq(P.placeTags({ addresstype: 'territory', name: 'Northern Territory' }).coarse, true);
    T.eq(P.placeTags({ addresstype: 'city', name: 'X', extratags: { wikidata: 'not-a-qid' } }).qid, null);
    T.eq(P.lookupZoomFor(10), 10); T.eq(P.lookupZoomFor(11), 14);
    T.near(P.extentKm(['23.0', '26.2', '7.5', '12.0']), 455, 2, 'a desert municipality: ~455 km wide');
    T.near(P.extentKm(['55.5', '55.94', '37.3', '37.97']), 49, 1, 'Moscow: ~49 km tall');
    T.eq(P.extentKm(undefined), 0, 'no box');
  });

  await T.test('features: inside an outline (holes, multi-part, across 180°)', () => {
    const square = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
    const lake = { type: 'Polygon', coordinates: [square(0, 0, 10, 10), square(4, 4, 6, 6)] }; // with an island
    T.assert(P.inGeometry(2, 2, lake), 'in the lake');
    T.assert(!P.inGeometry(5, 5, lake), 'on the island in the lake (a hole) is outside');
    T.assert(!P.inGeometry(20, 2, lake), 'beyond the shore');
    const twoIslands = { type: 'MultiPolygon', coordinates: [[square(0, 0, 1, 1)], [square(5, 5, 6, 6)]] };
    T.assert(P.inGeometry(5.5, 5.5, twoIslands) && !P.inGeometry(3, 3, twoIslands), 'either part of a multi-part shape, not between');
    const wrangel = { type: 'Polygon', coordinates: [[[178, 70], [-178, 70], [-178, 72], [178, 72], [178, 70]]] };
    T.assert(P.inGeometry(71, 179.5, wrangel) && P.inGeometry(71, -179.5, wrangel), 'a shape across the 180° meridian');
    T.assert(!P.inGeometry(71, 0, wrangel), '...but not the far side of the world');
    T.assert(!P.inGeometry(1, 1, { type: 'Point', coordinates: [1, 1] }) && !P.inGeometry(1, 1, null), 'points and nothing contain nothing');
  });

  await T.test('features: distance to a river line; place names with the feature', () => {
    const river = { type: 'LineString', coordinates: [[10, 50], [10.1, 50]] };
    T.near(P.distanceToLineM(50.001, 10.05, river), 111, 2, '~111 m north of the line');
    T.near(P.distanceToLineM(50, 10.2, river), 7160, 60, 'past the end: distance to the end point');
    T.eq(P.distanceToLineM(50, 10, { type: 'Polygon', coordinates: [] }), Infinity);
    const geo = { label: 'Taymyrsky Dolgano-Nenetsky District, Krasnoyarsk Krai, Russia' };
    T.eq(P.featureLabel({ name: 'October Revolution Island' }, geo), `October Revolution Island, ${geo.label}`);
    T.eq(P.featureLabel({ name: 'Kara Sea' }, null), 'Kara Sea', 'open sea: just the sea');
    T.eq(P.featureLabel({ name: 'Tikopia' }, { label: 'Tikopia, Temotu, Solomon Islands' }), 'Tikopia, Temotu, Solomon Islands', 'no repeat');
    T.eq(P.featureLabel({ name: 'Taklamakan Desert' }, { label: 'Tazhong Town, Xinjiang, China', place: { type: 'town' } }),
      'Tazhong Town, Xinjiang, China', 'a town keeps its own name');
    T.eq(P.featureLabel({ name: 'Sahara', rough: true }, geo), geo.label, 'a rough match stays out of the name');
    T.eq(P.featureLabel({ name: 'Pigeon Island', apart: true }, { label: 'Charles Brook, Newfoundland and Labrador, Canada', place: { type: 'hamlet' } }),
      'Pigeon Island, Charles Brook, Newfoundland and Labrador, Canada', 'an islet filed under a mainland village leads');
  });

  await T.test('"also in this area": no repeats, nothing the heading names, approximate last, at most 4', () => {
    const art = (title) => ({ lang: 'en', title });
    const entry = (name, rough = false) => ({ name, type: 'island', rough, article: art(name) });
    const pick = { lang: 'en', title: 'Hooker Island', context: { name: 'Primorsky District', article: art('Primorsky District') } };
    const geo = { label: 'Hooker Island, Primorsky District, Arkhangelsk Oblast, Russia' };
    const list = (lost, around) => P.alsoList(pick, lost, around, geo).map((e) => e.name);
    T.eq(JSON.stringify(list(null, [entry('Sahara', true), entry('Franz Josef Land'), entry('Russian Arctic National Park')])),
      JSON.stringify(['Franz Josef Land', 'Russian Arctic National Park', 'Sahara']), 'approximate entries go last');
    T.eq(JSON.stringify(list(null, [entry('Hooker Island'), entry('Primorsky District'), entry('Arkhangelsk Oblast'), entry('Franz Josef Land')])),
      JSON.stringify(['Franz Josef Land']), 'the main article, the district tag and names in the heading are left out');
    T.eq(JSON.stringify(list(entry('Rub‘ al Khali'), [entry('Franz Josef Land'), entry('Franz Josef Land')])),
      JSON.stringify(['Rub‘ al Khali', 'Franz Josef Land']), 'the feature that lost comes first; duplicates once');
    T.eq(list(null, ['A', 'B', 'C', 'D', 'E'].map((n) => entry(`Isle ${n}`))).length, 4, 'capped at 4');
    T.eq(list(null, []).length, 0, 'nothing around: empty');
  });

  await T.test('Wikidata area in any unit -> km²', () => {
    const area = (amount, unit) => P.entityFacts({ claims: { P2046: [{ rank: 'normal', mainsnak: { datavalue: { value: { amount, unit: `http://www.wikidata.org/entity/${unit}` } } } }] } }).areaKm2;
    T.eq(area('+14204', 'Q712226'), 14204, 'km²');
    T.near(area('+2500000', 'Q25343'), 2.5, 1e-9, 'm²');
    T.near(area('+300', 'Q35852'), 3, 1e-9, 'hectares');
    T.near(area('+10', 'Q232291'), 25.89988, 1e-6, 'square miles');
    T.eq(area('+5', 'Q11573'), undefined, 'not an area unit');
  });

  await T.test('satellite: enlarging a lower-zoom tile to stand in for a missing one', () => {
    T.eq(JSON.stringify(P.ancestorCrop(19, 202285, 296697, 0)), JSON.stringify({ z: 19, y: 202285, x: 296697, size: 256, offsetX: -0, offsetY: -0 }), 'k=0: the tile itself');
    const c = P.ancestorCrop(16, 5 * 8 + 3, 7 * 8 + 6, 3); // 3 levels up: 8x larger
    T.eq(c.z, 13); T.eq(c.y, 5); T.eq(c.x, 7);
    T.eq(c.size, 2048, 'drawn 8 times larger');
    T.eq(c.offsetX, -6 * 256, 'shifted to the 7th of 8 columns');
    T.eq(c.offsetY, -3 * 256, 'shifted to the 4th of 8 rows');
    T.eq(P.ancestorCrop(1, 1, 0, 1).size, 512);
  });

  await T.test('surprise me: kinds weighted as listed, sensible zooms, valid fallback places', () => {
    const kinds = P.SURPRISE_KINDS;
    T.eq(P.pickKind(0), kinds[0], 'the start of the range picks the first kind');
    T.eq(P.pickKind(0.999999), kinds[kinds.length - 1], 'the end of the range picks the last kind');
    const total = kinds.reduce((s, k) => s + k[3], 0);
    const counts = new Map();
    for (let i = 0; i < total * 100; i++) {
      const k = P.pickKind(i / (total * 100));
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    for (const k of kinds) T.near(counts.get(k), k[3] * 100, 1, `${k[1]}: picked in proportion to its weight`); // ±1: rounding at the edges
    for (const [infobox, what, zoom, weight] of kinds) {
      T.assert(/^Infobox /.test(infobox) && what && zoom >= 5 && zoom <= 16 && weight > 0, `kind ${infobox}`);
    }
    for (const [title, what, lat, lon, zoom] of P.FALLBACK_PLACES) {
      T.assert(title && what && Math.abs(lat) <= 85 && Math.abs(lon) <= 180 && zoom >= 5 && zoom <= 16, `fallback ${title}`);
    }
  });

  await T.test('links: a spot to the address and back; anything invalid is ignored', () => {
    T.eq(P.spotToHash({ lat: 79.4, lon: 97, zoom: 10 }), '#lat=79.4000&lon=97.0000&z=10');
    T.eq(JSON.stringify(P.hashToSpot('#lat=79.4000&lon=97.0000&z=10')), JSON.stringify({ lat: 79.4, lon: 97, zoom: 10, surprise: null }));
    const tricky = { title: "Lānaʻi & Co's <b>bold</b>?#=", what: 'island' };
    const back = P.hashToSpot(P.spotToHash({ lat: 20.825, lon: -156.92, zoom: 10, surprise: tricky }));
    T.eq(JSON.stringify(back.surprise), JSON.stringify(tricky), 'titles survive any characters');
    T.eq(back.lat, 20.825); T.eq(back.lon, -156.92);
    for (const bad of ['', '#', '#lat=abc&lon=1', '#lat=91&lon=0', '#lat=1', '#lat=1e3&lon=2', '#lat=1&lon=2;alert(1)', '#lat=&lon=']) {
      T.eq(P.hashToSpot(bad), null, `"${bad}" is not a spot`);
    }
    T.eq(P.hashToSpot('#lat=10&lon=190').lon, -170, 'longitude wraps');
    T.eq(P.hashToSpot('#lat=10&lon=180').lon, -180, '180 = -180');
    T.eq(P.hashToSpot('#lat=10&lon=20&z=40').zoom, 19, 'zoom clamped to the map');
    T.eq(P.hashToSpot('#lat=10&lon=20&z=0').zoom, 2);
    T.eq(P.hashToSpot('#lat=10&lon=20').zoom, 10, 'no zoom: a default');
    T.eq(P.hashToSpot('#lat=1&lon=2&pick=Anything&kind=evil').surprise, null, 'unknown kinds are dropped');
    T.eq(P.hashToSpot(`#lat=1&lon=2&pick=${'x'.repeat(201)}&kind=island`).surprise, null, 'overlong titles are dropped');
    T.eq(P.hashToSpot('#lat=1&lon=2&pick=Uluru&kind=rock%20formation').surprise.title, 'Uluru', 'built-in kinds are fine');
  });

  await T.test('clouds: the last 10 UTC days, date labels, "no data" black made transparent', () => {
    const dates = P.cloudDates(new Date('2026-03-02T05:00:00Z'));
    T.eq(dates.length, 10);
    T.eq(dates[9], '2026-03-02', 'today (UTC) last');
    T.eq(dates[0], '2026-02-21', 'across the month end');
    T.eq(P.dayLabel('2026-11-23'), 'Mon, Nov 23');
    const px = new Uint8ClampedArray([
      0, 0, 0, 255, // no data
      3, 4, 2, 255, // JPEG noise on no data
      8, 8, 8, 255, // the rim: half faded
      13, 20, 40, 255, // dark ocean: kept
      200, 210, 220, 255, // cloud: kept
    ]);
    P.clearNoData(px);
    T.eq([px[3], px[7], px[11], px[15], px[19]].join(','), '0,0,113,255,255');
    T.eq(P.cloudOpacity(5), 1, 'fully shown up to its real detail');
    T.eq(P.cloudOpacity(8), 1);
    T.assert(P.cloudOpacity(10) < P.cloudOpacity(9) && P.cloudOpacity(9) < 1, 'fading past zoom 9');
    T.near(P.cloudOpacity(12), 0.35, 1e-9, 'a light veil when zoomed in');
    T.near(P.cloudOpacity(19), 0.35, 1e-9);
  });

  await T.test('nearby places: nearest first, no events/countries/regions, nothing already on the card, at most 8', () => {
    const hit = (title, dist, extra = {}) => ({ title, dist, lang: 'en', lat: 0, lon: 0, ...extra });
    const hits = [
      hit('Hellenic Parliament', 271), hit('Syntagma Square', 74), hit('Athens', 30),
      hit('2017 Times Square car attack', 6, { type: 'event' }),
      hit('Despotate of the Morea', 500, { type: 'country' }),
      hit('Attica', 800, { type: 'adm1st' }),
      hit('Syr-Darya Oblast', 276, { dim: '1000000' }),
      hit('Syntagma Square', 74), // the same article twice
    ];
    const names = P.pickNearby(hits, ['Athens', null]).map((h) => h.title);
    T.eq(JSON.stringify(names), JSON.stringify(['Syntagma Square', 'Hellenic Parliament']));
    const many = Array.from({ length: 12 }, (_, i) => hit(`Place ${i}`, 100 * (12 - i)));
    const eight = P.pickNearby(many);
    T.eq(eight.length, 8, 'at most 8');
    T.assert(eight.every((h, i) => i === 0 || h.dist >= eight[i - 1].dist), 'nearest first');
    T.eq(P.pickNearby([]).length, 0);
  });

  await T.test('distances for people: m/km, or ft/mi', () => {
    T.eq(P.distanceText(74), '74 m');
    T.eq(P.distanceText(1234), '1.2 km');
    T.eq(P.distanceText(74, false), '240 ft', 'short: feet, to 10 ft');
    T.eq(P.distanceText(1609.344 * 3.26, false), '3.3 mi');
    T.eq(P.distanceText(150, false), '490 ft', '150 m is under a tenth of a mile');
    T.eq(P.distanceText(170, false), '0.1 mi', 'from a tenth of a mile: miles');
  });

  await T.test('videos: the name people film (city, village, surprise, island), never open water', () => {
    const V = P.videoPlace;
    T.eq(V({ geo: { inCity: true, parentNames: ['Athens'], place: { type: 'suburb', name: 'Kolonaki' }, country: 'Greece' } }), 'Athens, Greece', 'a district click: the city');
    T.eq(V({ geo: { place: { type: 'village', name: 'Achladokampos' }, country: 'Greece' } }), 'Achladokampos, Greece', 'a village');
    T.eq(V({ surprise: { title: 'Necker Island (British Virgin Islands)' }, geo: { country: 'British Virgin Islands' } }),
      'Necker Island, British Virgin Islands', 'a surprise, without its "(…)"');
    T.eq(V({ geo: { place: { type: 'county', name: 'Taymyrsky District' }, country: 'Russia' }, feature: { name: 'October Revolution Island' } }),
      'October Revolution Island, Russia', 'an island rather than its district');
    T.eq(V({ geo: null, feature: { name: 'Kara Sea', water: true, type: 'sea' } }), null, 'open sea: no videos');
    T.eq(V({ geo: { country: 'Canada' }, feature: { name: 'Gulf of Boothia', water: true, type: 'bay' } }), null, 'a bay outside a town: none');
    T.eq(V({ geo: { place: { type: 'town', name: 'Thonon-les-Bains' }, country: 'France' }, feature: { name: 'Lake Geneva', water: true, type: 'lake', qid: 'Q6403' } }),
      'Lake Geneva, France', 'a well-known lake: lakeside walks and drives');
    T.eq(V({ geo: { place: { type: 'island', name: 'Tikopia' }, country: 'Solomon Islands' }, feature: { name: 'Te Roto', water: true, type: 'lake' } }),
      'Tikopia, Solomon Islands', 'a small lake without an article: the place around it');
    T.eq(V({ geo: { inSettlement: true, inCity: true, parentNames: ['Geneva'], country: 'Switzerland' }, feature: { name: 'Lake Geneva', water: true, type: 'lake', qid: 'Q6403' } }),
      'Geneva, Switzerland', 'a lake inside a city: the city');
    T.eq(V({ geo: { inSettlement: true, place: { type: 'village', name: 'Merikarvia' }, country: 'Finland' }, feature: { name: 'Gulf of Bothnia', water: true, type: 'bay' } }),
      'Merikarvia, Finland', 'the sea inside a town boundary: the town');
    T.eq(V({ geo: { place: { type: 'city', name: 'Monaco' }, country: 'Monaco' } }), 'Monaco', 'the country is not repeated');
    T.eq(V({ geo: null, place: null }), null, 'no name at all');
    const s = P.videoSearch({ geo: { place: { type: 'city', name: 'Tōkyō & Co' }, country: 'Japan' } });
    T.eq(s.place, 'Tōkyō & Co, Japan');
    T.eq(s.walk, 'https://www.youtube.com/results?search_query=' + encodeURIComponent('Tōkyō & Co Japan 4K walking tour'));
    T.eq(s.drive, 'https://www.youtube.com/results?search_query=' + encodeURIComponent('Tōkyō & Co Japan 4K drive'));
  });

  await T.test('radio: only https, non-HLS, natively playable stations', () => {
    const ok = { lastcheckok: 1, hls: 0, codec: 'MP3', url_resolved: 'https://example.org/stream' };
    T.assert(P.playableStation(ok), 'a normal https MP3 station is playable');
    T.assert(!P.playableStation({ ...ok, url_resolved: 'http://example.org/stream' }), 'plain http is rejected');
    T.assert(!P.playableStation({ ...ok, hls: 1 }), 'HLS is rejected');
    T.assert(!P.playableStation({ ...ok, codec: 'AAC,H.264' }), 'video codecs are rejected');
    T.assert(!P.playableStation({ ...ok, lastcheckok: 0 }), 'stations failing their last check are rejected');
    T.eq(P.stationWhere({ state: ' London ', country: 'UK' }), 'London, UK');
    T.eq(P.stationTags({ tags: 'pop, rock,, jazz' }), 'pop · rock');
    T.eq(P.languageName('ru'), 'Russian');
  });

  await T.test('day/night line at fixed dates', () => {
    const at = (iso) => T.app.nightPolygon(new Date(iso));
    const eq = at('2026-03-20T12:00:00Z');
    T.assert(!T.inPolygon(0, 0, eq), 'equinox noon UTC: 0°E is in daylight');
    T.assert(T.inPolygon(0, 180, eq), 'equinox noon UTC: 180° is in night');
    const june = at('2026-06-21T12:00:00Z');
    T.assert(!T.inPolygon(80, 0, june) && !T.inPolygon(80, 180, june), 'June solstice: the Arctic has midnight sun');
    T.assert(T.inPolygon(-80, 0, june), 'June solstice: Antarctica is dark');
    const dec = at('2026-12-21T00:00:00Z');
    T.assert(T.inPolygon(80, 0, dec) && !T.inPolygon(-80, 0, dec), 'December solstice: reversed');
  });
});
