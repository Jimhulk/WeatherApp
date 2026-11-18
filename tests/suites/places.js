// Live checks for "About this place" and place names: known places with known
// answers, each one a case we fixed at some point. Wikipedia changes over time,
// so expectations are kept loose (title patterns, not exact text).
T.suite(async (T) => {
  const A = T.app;
  const cases = [
    // [name, lat, lon, lookup zoom, { title, kind, lang, notTitle, label, sub }]
    ['Tashkent district click -> the city, district linked', 41.30, 69.27, 14, { title: /^Tashkent$/, kind: 'city', sub: /Mirabad/ }],
    ['Kolonaki -> Athens', 37.9787, 23.7430, 14, { title: /^Athens$/, kind: 'city' }],
    ['Achladokampos village', 37.51, 22.57, 14, { title: /^Achladokampos$/ }],
    ['Florencia (no Wikidata link, name search)', 1.793, -75.635, 14, { title: /^Florencia/ }],
    ['Tazhong Town (admin word stripped)', 38.979, 84.174, 10, { title: /^Tazhong$/ }],
    ['Everest (biggest feature, not the expedition)', 27.988, 86.925, 14, { title: /^Mount Everest$/ }],
    ['McMurdo (nearest station, not a festival)', -77.846, 166.676, 14, { title: /^McMurdo Station$/ }],
    ['Tikopia (island, not the language)', -12.30, 168.83, 14, { title: /^Tikopia$/ }],
    ['Yakutsk zoomed out', 62.027, 129.732, 10, { title: /^Yakutsk$/ }],
    ['Pante-Macassar (broken map link skipped)', -9.25, 124.433, 10, { title: /^Pante Macassar$/ }],
    ['Tesker (wrong map link rejected)', 16.202, 11.387, 14, { notTitle: /Dakoro/ }],
    ['Mayak Veprevskiy (Russian, not Tajik)', 65.625, 39.87, 14, { lang: 'ru' }],
    ['Hanoi (English version of a local pick)', 21.024, 105.7916, 10, { title: /^Hanoi$/ }],
    ['Warsaw (not the 1975 voivodeship)', 52.2448, 21.0361, 14, { title: /^Warsaw$/ }],
    ['Longyearbyen neighbourhood -> the town', 78.223, 15.646, 14, { title: /^Longyearbyen$/ }],
    ['Moscow ("18" is not a name)', 55.752, 37.617, 14, { label: /^Moscow, Russia$/ }],
    ['Cairo (no repeated names)', 30.044, 31.236, 10, { label: /^Cairo, Egypt$/ }],
    ['Northern Territory (territory = region)', -22.714, 130.175, 10, { label: /Northern Territory/, kind: 'region' }],
    ['Tissi in Chad (same-name place across the border rejected)', 10.939, 22.787, 14, { title: /^Tissi, Chad$/ }],
    ['Open Pacific -> the ocean', -30, -140, 10, { title: /^Pacific Ocean$/, kind: 'feature' }],
  ];
  for (const [name, lat, lon, z, expect] of cases) {
    await T.test(name, async () => {
      // The whole path the app takes: place name, the feature there, then the article.
      await A.loadLocation(lat, lon, z);
      T.assert(A.state, 'the spot did not load (weather failed?)');
      const { geo, feature } = A.state;
      const r = await A.fetchAbout(lat, lon, geo, feature);
      const got = r ? `${r.title} [${r.lang}, ${r.kind}${r.subName ? `, in ${r.subName}` : ''}]` : '(nothing)';
      if (expect.label) T.assert(expect.label.test(geo?.label || ''), `label "${geo?.label}"`);
      if (expect.title === null) T.eq(r, null, 'expected no article');
      if (expect.title) T.assert(r && expect.title.test(r.title), `got ${got}`);
      if (expect.notTitle) T.assert(!r || !expect.notTitle.test(r.title), `got ${got}`);
      if (expect.kind) T.assert(r && r.kind === expect.kind, `got ${got}, expected kind ${expect.kind}`);
      if (expect.lang) T.assert(r && r.lang === expect.lang, `got ${got}, expected language ${expect.lang}`);
      if (expect.sub) T.assert(r && expect.sub.test(r.subName || ''), `got ${got}`);
      if (r) T.assert(r.paragraphs.length && !r.paragraphs.some((p) => /\(\s*\)/.test(p)), 'text missing or has empty brackets');
      return `${geo?.label || '(no name)'} -> ${got}`;
    });
  }
});
