// UI tests: drive the real interface (panel, hourly view, units, theme, About
// pop-up, map clicks, outage recovery). Needs the weather and place services.
T.suite(async (T) => {
  const A = T.app;
  const D = () => T.doc;
  const panelText = () => T.text('#content');
  const loaded = () => T.waitFor(() => A.state && D().querySelectorAll('#content .day').length === 7, 30000);

  await T.test('starts empty: hint shown, radio hidden, night layer on, radar off', () => {
    T.assert(/Click anywhere on the map/.test(panelText()), 'empty-state hint');
    T.assert(D().getElementById('radio').hidden, 'radio player hidden');
    T.eq(D().querySelector('[data-layer=night]').getAttribute('aria-pressed'), 'true');
    T.eq(D().querySelector('[data-layer=radar]').getAttribute('aria-pressed'), 'false');
    T.eq(D().querySelector('[data-layer=satellite]').getAttribute('aria-pressed'), 'false', 'starts on the street map');
    T.assert(A.map.hasLayer(A.streetLayer) && !A.map.hasLayer(A.satelliteLayer), 'street map shown');
  });

  await T.test('loading a place fills the panel (Athens)', async () => {
    A.loadLocation(37.98, 23.73, 10);
    T.assert(await loaded(), 'panel did not load');
    T.assert(/Athens/.test(T.text('#content h2')), `place name: ${T.text('#content h2')}`);
    T.assert(D().getElementById('about-btn') && D().getElementById('listen-btn'), 'About and Listen buttons');
    T.assert(/Humidity/.test(panelText()) && /7-day forecast/.test(panelText()), 'stats and forecast');
    T.assert(!T.BAD_TEXT.test(panelText()), 'bad text: ' + T.badSnippet(panelText()));
    return T.text('#content h2');
  });

  await T.test('every day opens an hourly view with 24 rows and charts', async () => {
    const counts = [];
    for (let d = 0; d < 7; d++) {
      D().querySelector(`#content .day[data-day="${d}"]`).click();
      const det = D().getElementById('detail');
      T.assert(!det.hidden, `day ${d}: hourly view did not open`);
      const rows = det.querySelectorAll('.hourly-table tbody tr').length;
      counts.push(rows);
      T.assert(det.querySelectorAll('canvas').length >= 5, `day ${d}: too few charts`);
      T.assert(!T.BAD_TEXT.test(det.textContent), `day ${d}: ` + T.badSnippet(det.textContent));
      T.assert(D().querySelector(`#content .day[data-day="${d}"]`).classList.contains('selected'), `day ${d}: card not highlighted`);
    }
    T.assert(counts.every((n) => n === 24), 'rows per day: ' + counts.join(','));
  });

  await T.test('hourly view: previous/next buttons and Esc', () => {
    D().querySelector('#content .day[data-day="0"]').click();
    T.assert(D().querySelector('[data-nav="-1"]').disabled, 'previous is disabled on the first day');
    T.click('[data-nav="1"]');
    T.eq(A.selectedDay, 1, 'next moves to day 2');
    T.key('Escape');
    T.assert(D().getElementById('detail').hidden && A.selectedDay == null, 'Esc closes the hourly view');
  });

  await T.test('°F / °C toggle converts the panel and the hourly view', () => {
    D().querySelector('#content .day[data-day="0"]').click();
    T.click('.unit-toggle [data-units="imperial"]');
    T.assert(/°F/.test(panelText()) && /mph/.test(panelText()), 'panel in °F / mph');
    T.assert(/°F/.test(T.text('#detail')), 'hourly view in °F');
    T.click('.unit-toggle [data-units="metric"]');
    T.assert(/°C/.test(panelText()) && !/°F/.test(panelText()), 'back to °C');
    T.key('Escape');
  });

  await T.test('theme toggle switches light/dark and redraws charts', () => {
    D().querySelector('#content .day[data-day="0"]').click();
    const btn = D().getElementById('theme-toggle');
    const before = D().documentElement.dataset.theme || '';
    btn.click();
    const after = D().documentElement.dataset.theme;
    T.assert(after && after !== before, `theme did not change (${before} -> ${after})`);
    T.eq(btn.textContent, after === 'dark' ? '☀️' : '🌙', 'button icon');
    T.assert(D().querySelectorAll('#detail canvas').length >= 5, 'charts still drawn');
    btn.click();
    T.key('Escape');
  });

  await T.test('About pop-up opens, loads and closes; Esc closes it before the hourly view', async () => {
    D().querySelector('#content .day[data-day="0"]').click();
    T.click('#about-btn');
    const modal = D().getElementById('about');
    T.assert(!modal.hidden, 'pop-up did not open');
    T.assert(await T.waitFor(() => modal.querySelector('h2'), 40000), 'pop-up never showed a title');
    const title = T.text('#about h2');
    T.assert(!T.BAD_TEXT.test(modal.textContent), T.badSnippet(modal.textContent));
    T.key('Escape');
    T.assert(modal.hidden, 'Esc closes the pop-up');
    T.assert(!D().getElementById('detail').hidden, '…but leaves the hourly view open');
    T.key('Escape');
    T.assert(D().getElementById('detail').hidden, 'second Esc closes the hourly view');
    return title;
  });

  await T.test('About: district tag and "also in this area" rows (escaped, approximate marked)', async () => {
    // A prepared answer for the loaded spot, so the layout is checked without live data.
    const s = A.state;
    const key = `${s.lat.toFixed(4)},${s.lon.toFixed(4)},${s.geo?.zoom}`;
    const article = (title) => ({ lang: 'en', title });
    A.aboutCache.set(key, Promise.resolve({
      title: 'October Revolution Island', url: 'https://en.wikipedia.org/wiki/October_Revolution_Island', lang: 'en',
      kind: 'feature', paragraphs: ['An island.'], photo: null, facts: { areaKm2: 14204 },
      context: { name: 'Taymyrsky District', article: article('Taymyrsky Dolgano-Nenetsky District') },
      also: [
        { name: 'Severnaya Zemlya', type: 'archipelago', rough: false, article: article('Severnaya Zemlya') },
        { name: 'Russian Arctic <National> Park', type: 'national_park', rough: false, article: { lang: 'ru', title: 'Русская Арктика' } },
        { name: 'Sahara', type: 'desert', rough: true, article: article('Sahara') },
      ],
    }));
    try {
      A.openAbout();
      await T.waitFor(() => D().querySelector('#about .about-also'), 5000);
      const rows = [...D().querySelectorAll('#about .about-also-item')];
      T.eq(rows.length, 3, 'one row per entry');
      T.eq(rows[1].querySelector('.about-also-name').textContent, 'Russian Arctic <National> Park', 'names are shown as text, not HTML');
      T.eq(rows[1].querySelector('.about-also-type').textContent, 'national park', 'types read as words');
      T.assert(/in Russian/.test(rows[1].textContent), 'a non-English article says so');
      T.eq(rows[2].querySelector('.about-also-type').textContent, 'desert · approximately', 'approximate entries are marked');
      T.eq(rows[0].getAttribute('href'), 'https://en.wikipedia.org/wiki/Severnaya_Zemlya', 'rows link to their article');
      T.assert(rows.every((r) => r.target === '_blank'), 'links open in a new tab');
      T.assert(/In Taymyrsky District/.test(T.text('#about .about-tags')), 'district tag');
      T.assert(/Area\s*14,204 km²/.test(T.text('#about .about-facts')), 'area fact');
    } finally {
      A.closeAbout();
      A.aboutCache.delete(key);
    }
  });

  await T.test('Surprise me: a random place with an article, pinned, and the panel says what it is', async () => {
    const btn = D().querySelector('.surprise-btn');
    T.assert(btn, 'no Surprise me button');
    T.assert(T.win.matchMedia('(prefers-reduced-motion: reduce)').matches, 'the runner asks for reduced motion (no flight animation)');
    btn.click();
    T.assert(btn.disabled, 'the button waits while a place is found');
    T.assert(await T.waitFor(() => A.state?.surprise && D().querySelector('#content .surprise-note'), 40000), 'no surprise place loaded');
    const s = A.state.surprise;
    T.assert(!s.fallback, 'Wikipedia should have answered (got a built-in place)');
    T.assert(T.text('#content .surprise-note').includes(s.title), 'the panel names the place');
    T.assert(new RegExp(`a random ${s.what}`).test(T.text('#content .surprise-note')), 'and what it is');
    const pin = A.markerLatLng();
    T.assert(pin && Math.abs(pin.lat - s.lat) < 1e-6 && Math.abs(pin.lng - s.lon) < 1e-6, 'pinned on the place');
    T.assert(await T.waitFor(() => !btn.disabled, 10000), 'the button is free again');
    const arrived = await T.waitFor(() => A.map.getCenter().distanceTo([s.lat, s.lon]) < 5000, 8000);
    T.assert(arrived, `the map did not reach ${s.title} (${s.lat},${s.lon}): centre ${A.map.getCenter().lat.toFixed(3)},${A.map.getCenter().lng.toFixed(3)} z${A.map.getZoom()}, ${Math.round(A.map.getCenter().distanceTo([s.lat, s.lon]) / 1000)} km away`);

    // About leads with the place's own article.
    A.openAbout();
    const st = A.state;
    await A.aboutCache.get(`${st.lat.toFixed(4)},${st.lon.toFixed(4)},${st.geo?.zoom}`)?.catch(() => null);
    await T.waitFor(() => D().querySelector('#about h2'), 5000);
    const shown = T.text('#about h2');
    A.closeAbout();
    T.eq(shown, s.title, 'About shows the surprise place');
    // A normal click afterwards is not a surprise any more.
    await A.loadLocation(37.9787, 23.743, 14);
    T.eq(A.state.surprise, null, 'a click clears it');
    T.assert(!D().querySelector('#content .surprise-note'), 'note gone');
    return `${s.title} (${s.what})`;
  });

  await T.test('Surprise me still works when Wikipedia is unreachable (a well-known place)', async () => {
    const realFetch = T.win.fetch;
    T.win.fetch = (url, opts) => (/wikipedia\.org\/w\/api\.php.*hastemplate/.test(decodeURIComponent(String(url)))
      ? Promise.reject(new TypeError('Failed to fetch')) : realFetch.call(T.win, url, opts));
    try {
      const { place, loaded } = await A.surpriseMe();
      await loaded;
      T.assert(place.fallback, 'expected a built-in place');
      T.assert(A.pure.FALLBACK_PLACES.some((p) => p[0] === place.title), place.title);
      T.assert(T.text('#content .surprise-note').includes(place.title), 'the panel names it');
      T.win.fetch = realFetch; // About needs Wikipedia again

      // About leads with the place's own article.
      A.openAbout();
      const st = A.state;
      await A.aboutCache.get(`${st.lat.toFixed(4)},${st.lon.toFixed(4)},${st.geo?.zoom}`)?.catch(() => null);
      await T.waitFor(() => D().querySelector('#about h2'), 5000);
      const shown = T.text('#about h2');
      A.closeAbout();
      T.eq(shown, place.title, 'About shows the built-in place (a real article title)');
      return place.title;
    } finally {
      T.win.fetch = realFetch;
    }
  });

  await T.test('Copy link: the address follows the spot, and the link goes to the clipboard', async () => {
    await A.loadLocation(37.9787, 23.743, 14);
    T.assert(await loaded(), 'Athens did not load');
    T.assert(/^#lat=37\.9787&lon=23\.7430&z=\d+$/.test(T.win.location.hash), `address: ${T.win.location.hash}`);
    const clip = T.win.navigator.clipboard;
    const realWrite = clip.writeText;
    let copied = null;
    clip.writeText = async (text) => { copied = text; };
    try {
      T.click('#share-btn');
      await T.wait(50);
      T.eq(copied, T.win.location.href, 'the whole link was copied');
      T.eq(T.text('#share-btn'), '✓ Link copied');
      // No clipboard access: the link is shown, selected, to copy by hand.
      clip.writeText = () => Promise.reject(new Error('not allowed'));
      T.click('#share-btn');
      await T.wait(50);
      const field = D().querySelector('#content .share-field');
      T.assert(field && field.value === T.win.location.href, 'link shown in a field');
      T.eq(D().activeElement, field, 'and selected');
    } finally {
      clip.writeText = realWrite;
    }
  });

  await T.test('a link pasted into the address opens that spot (a surprise too); a broken one is ignored', async () => {
    T.win.location.hash = '#lat=-25.3444&lon=131.0369&z=12&pick=Uluru&kind=rock%20formation';
    T.assert(await T.waitFor(() => A.state && Math.abs(A.state.lat + 25.3444) < 1e-6 && D().querySelectorAll('#content .day').length === 7, 30000), 'the linked spot did not load');
    T.eq(A.map.getZoom(), 12, 'at the linked zoom');
    const pin = A.markerLatLng();
    T.assert(pin && Math.abs(pin.lat + 25.3444) < 1e-6 && Math.abs(pin.lng - 131.0369) < 1e-6, 'pinned');
    T.assert(/Surprise: Uluru/.test(T.text('#content .surprise-note')), 'the surprise note');
    A.openAbout();
    const st = A.state;
    await A.aboutCache.get(`${st.lat.toFixed(4)},${st.lon.toFixed(4)},${st.geo?.zoom}`)?.catch(() => null);
    await T.waitFor(() => D().querySelector('#about h2'), 5000);
    T.eq(T.text('#about h2'), 'Uluru', 'About shows the linked surprise');
    A.closeAbout();
    const before = A.state;
    T.win.location.hash = '#lat=999&lon=0';
    await T.wait(500);
    T.eq(A.state, before, 'a broken link changes nothing');
  });

  // The map service (Nominatim) blocks clients that ask too much (429, or its
  // own 629). Its answers are simulated here; everything else is real. (A page
  // can't even construct a 629 response - browsers only allow 200-599 - and a
  // real one arrives without CORS headers, so a browser sees a network error:
  // the second test. The first uses 429, the readable kind of block.)
  const withMapService = async (answer, fn) => {
    const realFetch = T.win.fetch;
    const calls = { n: 0, urls: [] };
    T.win.fetch = (url, opts) => {
      if (!/nominatim\.openstreetmap\.org/.test(String(url))) return realFetch.call(T.win, url, opts);
      calls.n++;
      calls.urls.push(String(url));
      return answer(calls.n, () => realFetch.call(T.win, url, opts));
    };
    try {
      return await fn(calls);
    } finally {
      T.win.fetch = realFetch;
      A.nominatimPause.until = 0;
      A.nominatimPause.ms = 0;
    }
  };

  await T.test('map service busy (429): an honest note, no requests while paused, the pause grows', async () => {
    await withMapService(() => Promise.resolve(new T.win.Response('Too Many Requests', { status: 429 })), async (calls) => {
      await A.loadLocation(48.85, 2.35, 10);
      T.assert(await loaded(), 'the weather should still load');
      T.eq(T.text('#content .place h2'), 'Place name unavailable');
      T.assert(/map service is busy/.test(T.text('#content .busy-note')), 'the note says why');
      T.assert(D().getElementById('retry-place'), 'with a Try again button');
      T.eq(new Set(calls.urls).size, calls.urls.length, 'no retry after a block (no address asked twice)');
      T.assert(A.nominatimPause.until - Date.now() > 55000, 'paused for about a minute');
      const before = calls.n;
      await A.loadLocation(41.9, 12.5, 10);
      T.eq(calls.n, before, 'no requests at all while paused');
      T.eq(T.text('#content .place h2'), 'Place name unavailable');
      A.nominatimPause.until = 0; // the minute is over, but the block isn't
      await A.loadLocation(41.9, 12.5, 10);
      T.eq(A.nominatimPause.ms, 120000, 'the next pause is twice as long');
    });
    // Answering again: the escalation resets and names come back.
    await withMapService((n, real) => real(), async () => {
      A.nominatimPause.ms = 120000;
      await A.loadLocation(37.9787, 23.743, 14);
      T.assert(await loaded(), 'Athens did not load');
      T.eq(A.nominatimPause.ms, 0, 'a successful answer resets the escalation');
      T.assert(!D().querySelector('#content .busy-note'), 'no note once names are back');
    });
  });

  await T.test('map service busy as a browser sees it (a network error): one retry, then the pause', async () => {
    await withMapService(() => Promise.reject(new TypeError('Failed to fetch')), async (calls) => {
      await A.loadLocation(48.85, 2.35, 10);
      T.assert(await loaded(), 'the weather should still load');
      const paris = calls.urls.filter((u) => /lat=48\.85&/.test(u));
      T.eq(paris.length, 2, 'one retry for a possible blip');
      T.assert(A.nominatimPause.until > Date.now(), 'then paused');
      T.eq(T.text('#content .place h2'), 'Place name unavailable');
    });
  });

  await T.test('open sea is not "busy": no address there is a normal answer', async () => {
    await withMapService(() => Promise.resolve(new T.win.Response(JSON.stringify({ error: 'Unable to geocode' }), { status: 200 })), async () => {
      await A.loadLocation(-30, -140, 10);
      T.assert(await loaded(), 'did not load');
      T.assert(!D().querySelector('#content .busy-note'), 'no busy note');
      T.assert(!/Place name unavailable/.test(T.text('#content .place h2')), T.text('#content .place h2'));
    });
  });

  await T.test('About lists nearby places from Wikipedia; "Show on map" goes there', async () => {
    await A.loadLocation(37.9757, 23.7339, 14); // Syntagma, Athens
    T.assert(await loaded(), 'Athens did not load');
    A.openAbout();
    const st = A.state;
    await A.aboutCache.get(`${st.lat.toFixed(4)},${st.lon.toFixed(4)},${st.geo?.zoom}`)?.catch(() => null);
    T.assert(await T.waitFor(() => D().querySelector('#about .about-nearby'), 10000), 'no nearby section');
    const title = T.text('#about h2');
    const rows = [...D().querySelectorAll('#about .nearby-item')];
    T.assert(rows.length >= 3 && rows.length <= 8, `${rows.length} nearby places`);
    const names = rows.map((r) => r.querySelector('a').textContent);
    T.assert(!names.includes(title), 'the main article is not repeated');
    T.assert(rows.every((r) => /^https:\/\/en\.wikipedia\.org\/wiki\//.test(r.querySelector('a').href)), 'rows link to articles');
    const metres = rows.map((r) => {
      const [, n, u] = /· ([\d.]+) (m|km)/.exec(r.textContent);
      return Number(n) * (u === 'km' ? 1000 : 1);
    });
    T.assert(metres.every((m, i) => i === 0 || m >= metres[i - 1]), `nearest first: ${metres}`);
    // °F: the distances switch to feet / miles.
    T.click('.unit-toggle [data-units="imperial"]');
    await T.wait(100);
    T.assert(/ (ft|mi)/.test(T.text('#about .nearby-item')), 'imperial distances');
    T.click('.unit-toggle [data-units="metric"]');
    await T.wait(100);
    // Show on map: About closes, the pin moves there and the place loads.
    // (The unit toggle redrew the pop-up: look the rows up again.)
    const fresh = [...D().querySelectorAll('#about .nearby-item')];
    const btn = fresh[fresh.length - 1].querySelector('[data-goto]');
    const target = [Number(btn.dataset.lat), Number(btn.dataset.lon)];
    btn.click();
    T.assert(D().getElementById('about').hidden, 'About closed');
    T.assert(await T.waitFor(() => A.state && Math.abs(A.state.lat - target[0]) < 1e-9 && D().querySelectorAll('#content .day').length === 7, 30000), 'the place did not load');
    const pin = A.markerLatLng();
    T.assert(pin && Math.abs(pin.lat - target[0]) < 1e-9 && Math.abs(pin.lng - target[1]) < 1e-9, 'pinned there');
    T.assert(A.map.getZoom() >= 15 && A.state.lookupZoom === 14, 'at street zoom, village-level detail');
    return `${names.slice(0, 3).join(', ')}… → ${A.state.place}`;
  });

  await T.test('nearby list: names shown as text, a placeholder when there is no photo', async () => {
    const s = A.state;
    const key = `${s.lat.toFixed(4)},${s.lon.toFixed(4)},${s.geo?.zoom}`;
    A.aboutCache.set(key, Promise.resolve({
      title: 'Somewhere', url: 'https://en.wikipedia.org/wiki/Athens', lang: 'en', kind: 'place',
      paragraphs: ['Text.'], photo: null, facts: {}, also: [], context: null,
      nearby: [
        { title: 'Tom <b>& Jerry</b>', lang: 'en', dist: 120, lat: 1, lon: 2, description: '<img src=x onerror=alert(1)>', thumb: null },
        { title: 'Lake', lang: 'de', dist: 2500, lat: 3, lon: 4, description: '', thumb: 'https://upload.wikimedia.org/x.jpg' },
      ],
    }));
    try {
      A.openAbout();
      await T.waitFor(() => D().querySelector('#about .about-nearby'), 5000);
      const rows = [...D().querySelectorAll('#about .nearby-item')];
      T.eq(rows[0].querySelector('a').textContent, 'Tom <b>& Jerry</b>', 'title as text');
      T.eq(rows[0].querySelector('.nearby-desc').textContent, '<img src=x onerror=alert(1)>', 'description as text');
      T.assert(!D().querySelector('#about .nearby-desc img'), 'no HTML injected');
      T.eq(rows[0].querySelector('.nearby-thumb').tagName, 'SPAN', 'no photo: placeholder');
      T.eq(rows[1].querySelector('img.nearby-thumb').getAttribute('src'), 'https://upload.wikimedia.org/x.jpg');
      T.assert(rows[1].querySelector('a').href.startsWith('https://de.wikipedia.org/wiki/'), 'its own language');
      T.assert(!rows[1].querySelector('.nearby-desc'), 'no empty description line');
    } finally {
      A.closeAbout();
      A.aboutCache.delete(key);
    }
  });

  await T.test('Videos of the place: YouTube searches for walks and drives; none over open water', async () => {
    await A.loadLocation(37.9787, 23.743, 14); // Kolonaki, Athens
    T.assert(await loaded(), 'Athens did not load');
    T.assert(/Videos of Athens, Greece/.test(T.text('#content .video-links')), T.text('#content .video-links'));
    const [walk, drive] = [...D().querySelectorAll('#content .video-links a')];
    T.eq(decodeURIComponent(new URL(walk.href).searchParams.get('search_query')), 'Athens Greece 4K walking tour');
    T.eq(decodeURIComponent(new URL(drive.href).searchParams.get('search_query')), 'Athens Greece 4K drive');
    T.assert([walk, drive].every((a) => a.target === '_blank' && /noopener/.test(a.rel) && /noreferrer/.test(a.rel)), 'new tab, no referrer');
    T.assert([walk, drive].every((a) => a.href.startsWith('https://www.youtube.com/results?')), 'YouTube searches');
    await A.loadLocation(-30, -140, 10); // the South Pacific: known as water once the sea lookup is done
    T.assert(D().querySelector('#content .video-links')?.hidden, 'no videos over open water');
  });

  await T.test('map clicks load a place; zoomed in resolves to village level', async () => {
    const L = T.win.L;
    A.map.setView([37.51, 22.57], 7);
    A.map.fire('click', { latlng: L.latLng(37.51, 22.57) });
    T.assert(await loaded(), 'click did not load');
    T.eq(A.state.geo.zoom, 10, 'zoomed out -> city level');
    A.map.setView([37.51, 22.57], 13);
    A.map.fire('click', { latlng: L.latLng(37.51, 22.57) });
    T.assert(await T.waitFor(() => A.state && A.state.geo && A.state.geo.zoom === 14, 30000), 'zoomed in -> village level');
    return A.state.place;
  });

  await T.test('weather outage: error + retry, nothing stale redrawn', async () => {
    const realFetch = T.win.fetch;
    let calls = 0;
    T.win.fetch = (url, opts) => {
      if (String(url).includes('api.open-meteo.com/v1/forecast')) { calls++; return Promise.resolve(new T.win.Response('busy', { status: 503 })); }
      return realFetch.call(T.win, url, opts);
    };
    try {
      await A.loadLocation(62.03, 129.73, 10);
      T.eq(A.state, null, 'old place must be forgotten');
      T.eq(calls, 2, 'one automatic retry');
      T.assert(/Couldn't load weather/.test(panelText()), 'error message shown');
      T.assert(D().getElementById('retry-weather'), 'Try again button');
      T.click('.unit-toggle [data-units="imperial"]');
      T.assert(/Couldn't load weather/.test(panelText()), 'unit toggle must not redraw an old place');
      T.click('.unit-toggle [data-units="metric"]');
    } finally {
      T.win.fetch = realFetch;
    }
    T.click('#retry-weather');
    T.assert(await loaded(), 'Try again did not recover');
    T.assert(/Yakutsk/.test(T.text('#content h2')), 'recovered to the right place');
  });
});
