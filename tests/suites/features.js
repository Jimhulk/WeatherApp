// Live checks for "what's physically here": islands, lakes, seas, deserts,
// glaciers — and that towns and cities still come first. Each case loads the
// spot through the app (weather, place name, feature) and then asks for the
// "About this place" article. Expectations are loose patterns: map and
// Wikipedia data change over time.
T.suite(async (T) => {
  const A = T.app;
  const cases = [
    // [name, lat, lon, lookup zoom, { feature, water, label, title, context, also, kind }]
    // context: the district tag ("In Taymyrsky District"); also: any "also in this area" entry
    ['Arctic island shown as its district on the map', 79.4, 97.0, 10,
      { feature: /^October Revolution Island$/, water: false, label: /^October Revolution Island, .*Russia$/, title: /^October Revolution Island$/, context: /Taymyr/ }],
    ['the second big island next to it', 78.8, 102.5, 10, { feature: /^Bolshevik Island$/, title: /^Bolshevik Island$/ }],
    // Small islands the map has but Wikidata doesn't (or without a recorded area).
    ['Pigeon Island, Newfoundland (no Wikidata entry)', 49.3549, -55.309, 14, { feature: /^Pigeon Island$/, label: /^Pigeon Island, / }],
    ['a village on an island still comes first (Oia, Santorini)', 36.4618, 25.3753, 14, { feature: null, label: /Ia Municipal Unit/ }],
    ['a city on an island still comes first (Midtown Manhattan)', 40.758, -73.9855, 14, { feature: null, title: /New York City|Manhattan/ }],
    ['Slityy, west of Komsomolets Island', 80.3895, 91.6243, 10, { feature: /^Slityy$/, label: /^Slityy, / }],
    ['Strela, Sedov Archipelago', 79.4402, 91.7285, 10, { feature: /^(Strela|Стрела)$/ }],
    ['Sredny Island, Sedov Archipelago', 79.4939, 91.3609, 10, { feature: /^Sredny Island$/ }],
    ['May Island, an islet in Franz Josef Land', 80.0856, 52.7478, 14, { feature: /^May Island$/ }],
    ['Hooker Island, Franz Josef Land', 80.261, 53.18, 10, { feature: /^Hooker Island$/, title: /^Hooker Island$/ }],
    ['Lake Baikal', 53.5, 108.0, 10, { feature: /Baikal/, water: true, title: /^Lake Baikal$/ }],
    ['Lake Geneva, inside a town boundary: the lake wins', 46.45, 6.55, 14,
      { feature: /^Lake Geneva$/, water: true, label: /^Lake Geneva, /, title: /^Lake Geneva$/ }],
    ['Kara Sea (open water, no address)', 76, 70, 10, { feature: /^Kara Sea$/, water: true, title: /^Kara Sea$/ }],
    ['mid-Atlantic', 30, -40, 10, { feature: /Atlantic/, water: true, label: /Atlantic/, title: /Atlantic/ }],
    ['Gulf of Mexico', 25, -90, 10, { feature: /^Gulf of Mexico$/, water: true, title: /^Gulf of Mexico$/ }],
    ['North Pacific: no article of its own -> the Pacific Ocean', 35.248, 160.17, 14, { feature: /^North Pacific Ocean$/, title: /^Pacific Ocean$/ }],
    ['sea names in plain English (IHO: "Andaman or Burma Sea")', 7.877, 97.433, 10, { label: /^Andaman Sea/, title: /^Andaman Sea$/ }],
    ['sea inside a coastal municipality: named in the heading too', 61.876, 20.931, 14,
      { feature: /^Gulf of Bothnia$/, label: /^Gulf of Bothnia, Merikarvia/, title: /^Gulf of Bothnia$/ }],
    ['Greenland ice sheet', 75, -40, 10, { feature: /Greenland ice sheet/i, water: false, title: /Greenland ice sheet/i }],
    ['ice sheet inside a municipality: the ice wins', 65.541, -42.37, 10, { feature: /Greenland ice sheet/i, title: /Greenland ice sheet/i, context: /Sermersooq/ }],
    ['middle of the Sahara', 23, 10, 10, { feature: /^Sahara$/, either: /^Sahara$/ }],
    ['interior of Antarctica (no address, no outline)', -83.382, 114.812, 10, { feature: /^Antarctica$/, label: /^Antarctica$/, title: /^Antarctica$/ }],
    ['Everest summit: the mountain, not the park around it', 27.988, 86.925, 14, { title: /^Mount Everest$/ }],
    ['McMurdo: the station, not the island it stands on', -77.846, 166.676, 14, { title: /^McMurdo Station$/ }],
    ['Venice: the city, not the Adriatic', 45.4375, 12.3358, 14, { feature: null, label: /Venice/, title: /^Venice$/ }],
    ['Athens: a city click is unchanged', 37.9787, 23.7430, 14, { feature: null, title: /^Athens$/ }],
    // The spot is in Te Roto, the island's crater lake: the lake is named, the
    // island's article is shown (the lake has none).
    ['Tikopia: a lake on the island', -12.30, 168.83, 14, { feature: /^Te Roto$/, water: true, label: /^Te Roto, Tikopia, /, title: /^Tikopia$/ }],
  ];
  for (const [name, lat, lon, z, expect] of cases) {
    await T.test(name, async () => {
      await A.loadLocation(lat, lon, z);
      T.assert(A.state, 'the spot did not load (weather failed?)');
      const { geo, feature, place } = A.state;
      const r = await A.fetchAbout(lat, lon, geo, feature);
      const f = feature ? `${feature.name} [${feature.source}${feature.water ? ', water' : ''}${feature.rough ? ', rough' : ''}]` : '-';
      const got = r ? `${r.title} [${r.kind}${r.context ? `, in ${r.context.name}` : ''}${r.also.length ? `, also: ${r.also.map((a) => `${a.name}${a.type ? ` (${a.type})` : ''}`).join('; ')}` : ''}]` : '(nothing)';
      const detail = `${place || '(unnamed)'} | feature ${f} | about ${got}`;
      const shown = T.text('#content .place h2');
      T.eq(shown, place || 'Unnamed location', 'panel heading');
      if (expect.feature === null) T.eq(feature, null, `no feature expected (${detail})`);
      if (expect.feature) T.assert(feature && expect.feature.test(feature.name), detail);
      if ('water' in expect) T.assert(feature && feature.water === expect.water, `water=${expect.water} expected (${detail})`);
      if (expect.label) T.assert(expect.label.test(place || ''), detail);
      if (expect.title) T.assert(r && expect.title.test(r.title), detail);
      if (expect.context) T.assert(r?.context && expect.context.test(r.context.name), detail);
      if (expect.also) T.assert(r?.also.some((a) => expect.also.test(a.name)), detail);
      if (expect.either) T.assert(r && (expect.either.test(r.title) || r.also.some((a) => expect.either.test(a.name))), detail);
      if (r) T.assert(r.paragraphs.length, 'article text missing');
      return detail;
    });
  }

  await T.test('the heading sharpens without redrawing the panel', async () => {
    await A.loadLocation(79.4, 97.0, 10);
    T.assert(/^October Revolution Island/.test(T.text('#content .place h2')), T.text('#content .place h2'));
    T.assert(T.doc.querySelectorAll('#content .day.selectable').length === 7, 'forecast still shown');
  });
});
