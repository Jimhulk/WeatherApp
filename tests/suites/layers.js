// Map layer tests: day/night shading (checked against the weather service's
// own day/night flag), clicks through the shade, toggles, rain radar playback.
T.suite(async (T) => {
  const A = T.app;
  const D = () => T.doc;

  await T.test('day/night line agrees with Open-Meteo is_day at 40 random points', async () => {
    const rnd = T.mulberry32(99);
    const pts = Array.from({ length: 40 }, () => [+(Math.asin(2 * rnd() - 1) * 180 / Math.PI).toFixed(2), +(-180 + rnd() * 360).toFixed(2)]);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${pts.map((p) => p[0])}&longitude=${pts.map((p) => p[1])}&current=is_day&forecast_days=1`;
    const api = await (await fetch(url)).json();
    const poly = A.nightPolygon(new Date());
    let agree = 0; const off = [];
    pts.forEach(([lat, lng], k) => {
      const night = T.inPolygon(lat, lng, poly);
      // within ~5° of the line the service's 15-minute rounding can differ
      const nearLine = [-5, 5].some((d) => T.inPolygon(lat, lng + d, poly) !== night);
      if (night === (api[k].current.is_day === 0)) agree++;
      else if (!nearLine) off.push(`${lat},${lng}`);
    });
    T.assert(!off.length, 'disagreements far from the line: ' + off.join(' '));
    return `${agree}/40 agree`;
  });

  await T.test('clicks reach the map through the night shade (night and day points)', async () => {
    A.map.setView([20, 0], 2);
    await T.wait(500);
    const poly = A.nightPolygon();
    const rect = A.map.getContainer().getBoundingClientRect();
    let night = 0, day = 0;
    for (const lng of [-170, -120, -60, 0, 60, 120, 170]) {
      const p = A.map.latLngToContainerPoint([10, lng]);
      const x = rect.left + p.x, y = rect.top + p.y;
      const target = D().elementFromPoint(x, y);
      let got = null;
      const h = (e) => { got = e.latlng; };
      A.map.on('click', h);
      for (const type of ['mousedown', 'mouseup', 'click']) target.dispatchEvent(new T.win.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
      A.map.off('click', h);
      T.assert(got, `click at lng ${lng} did not reach the map`);
      T.assert(!target.closest('.leaflet-night-pane'), `click at lng ${lng} hit the shade itself`);
      if (T.inPolygon(10, lng, poly)) night++; else day++;
    }
    T.assert(night > 0 && day > 0, 'test needs both night and day points');
    return `${night} night + ${day} day points`;
  });

  await T.test('day/night toggle removes and restores the shade', () => {
    const btn = D().querySelector('[data-layer=night]');
    const drawn = () => !!A.map.getPane('night').querySelector('path');
    T.assert(drawn(), 'shade on by default');
    btn.click(); T.assert(!drawn() && btn.getAttribute('aria-pressed') === 'false', 'turned off');
    btn.click(); T.assert(drawn() && btn.getAttribute('aria-pressed') === 'true', 'turned back on');
  });

  await T.test('rain radar: loads 13 frames, plays, pauses on newest, turns off cleanly', async () => {
    const btn = D().querySelector('[data-layer=radar]');
    btn.click();
    T.assert(await T.waitFor(() => A.radar.frames.length && A.radar.layers.filter(Boolean).length, 20000), 'radar frames did not load');
    T.assert(!A.radarBar.hidden, 'radar bar visible');
    T.eq(A.radar.index, A.radar.frames.length - 1, 'starts on the newest frame');
    T.assert(/ago|just now/.test(A.radarBar.querySelector('.radar-time').textContent), 'frame age shown');
    A.radarBar.querySelector('.radar-play').click();
    const seen = new Set();
    for (let k = 0; k < 8; k++) { seen.add(A.radar.index); await T.wait(500); }
    T.assert(seen.size >= 4, `animation did not advance (${seen.size} frames seen)`);
    T.eq(A.radar.layers.filter(Boolean).length, A.radar.frames.length, 'all frames preloaded');
    A.radarBar.querySelector('.radar-play').click();
    T.eq(A.radar.index, A.radar.frames.length - 1, 'pause returns to the newest frame');
    T.eq(A.radar.layers.filter((l) => l && l.options.opacity > 0).length, 1, 'exactly one frame visible');
    btn.click();
    T.assert(A.radarBar.hidden && A.radar.layers.length === 0, 'radar off removes everything');
    T.eq(A.map.getPane('radar').querySelectorAll('img').length, 0, 'no radar tiles left');
    return `${A.radar.frames.length} frames`;
  });

  await T.test('radar never requests tiles beyond zoom 7 (they do not exist)', async () => {
    const btn = D().querySelector('[data-layer=radar]');
    A.map.setView([45.3, 22.6], 10);
    btn.click();
    T.assert(await T.waitFor(() => A.map.getPane('radar').querySelectorAll('img').length, 20000), 'no radar tiles');
    const zooms = [...A.map.getPane('radar').querySelectorAll('img')].map((img) => Number(img.src.match(/\/256\/(\d+)\//)?.[1]));
    btn.click();
    A.map.setView([20, 0], 2);
    T.assert(zooms.every((z) => z <= 7), 'tile zooms requested: ' + [...new Set(zooms)].join(','));
  });

  // ---------- Satellite ----------
  const satButton = () => D().querySelector('[data-layer=satellite]');
  const credits = () => T.text('.leaflet-control-attribution');
  // Shows a spot in satellite view and returns the zoom level each visible tile
  // was taken from (a lower one where Esri has no close-up imagery).
  async function satelliteLevels(lat, lng, z) {
    const loaded = new Promise((resolve) => A.satelliteLayer.once('load', resolve));
    A.map.setView([lat, lng], z, { animate: false });
    await Promise.race([loaded, T.wait(30000)]);
    await T.wait(600); // let Leaflet drop the previous zoom's tiles
    const tiles = [...A.satelliteLayer.getContainer().querySelectorAll('div[data-level]')];
    T.assert(tiles.length, `no satellite tiles at ${lat},${lng} z${z}`);
    T.assert(tiles.every((t) => /^url\(/.test(t.style.backgroundImage)), 'every tile shows a picture');
    return tiles.map((t) => Number(t.dataset.level));
  }

  await T.test('satellite: swaps the street map for imagery + labels and back, with the right credits', () => {
    T.assert(/OpenStreetMap/.test(credits()) && !/Esri/.test(credits()), 'street map credits at start: ' + credits());
    satButton().click();
    T.eq(satButton().getAttribute('aria-pressed'), 'true');
    T.assert(A.map.hasLayer(A.satelliteLayer) && A.map.hasLayer(A.labelsLayer) && !A.map.hasLayer(A.streetLayer), 'imagery + labels instead of the street map');
    T.assert(/Imagery: Esri/.test(credits()) && /Labels: Esri/.test(credits()), 'Esri credited: ' + credits());
    satButton().click();
    T.assert(!A.map.hasLayer(A.satelliteLayer) && !A.map.hasLayer(A.labelsLayer) && A.map.hasLayer(A.streetLayer), 'back to the street map');
    T.assert(!/Esri/.test(credits()), 'Esri credits removed: ' + credits());
  });

  await T.test('satellite: real close-ups in a city; never the grey "not available" tile on ice or remote islands', async () => {
    satButton().click();
    try {
      const athens = await satelliteLevels(37.9715, 23.7257, 18);
      T.assert(athens.every((l) => l === 18), `Athens z18 should be all real close-ups: ${[...new Set(athens)]}`);
      const ice = await satelliteLevels(75, -40, 16); // Greenland ice sheet: imagery stops at 13
      T.assert(ice.every((l) => l <= 13), `ice sheet z16 must fall back to <= 13: ${[...new Set(ice)]}`);
      const island = await satelliteLevels(79.4, 97.0, 19); // October Revolution Island: stops at 17
      T.assert(island.every((l) => l <= 17) && island.some((l) => l >= 16), `Arctic island z19 should use 16-17: ${[...new Set(island)]}`);
      return `Athens ${[...new Set(athens)]}, ice ${[...new Set(ice)]}, island ${[...new Set(island)]}`;
    } finally {
      satButton().click();
      A.map.setView([20, 0], 2, { animate: false });
    }
  });

  // ---------- Daily clouds (NASA) ----------
  const cloudsButton = () => D().querySelector('[data-layer=clouds]');
  // Shows a view with the clouds on and returns its tile canvases once drawn.
  async function cloudTiles(lat, lng, z) {
    const loaded = new Promise((resolve) => A.cloudsLayer.once('load', resolve));
    A.map.setView([lat, lng], z, { animate: false });
    await Promise.race([loaded, T.wait(30000)]);
    await T.wait(600);
    return [...A.cloudsLayer.getContainer().querySelectorAll('canvas[data-level]')];
  }
  const visibleShare = (canvas) => {
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n / (d.length / 4);
  };

  await T.test('clouds: on/off, starts on yesterday, steps through 10 days, credits NASA', async () => {
    const dates = A.pure.cloudDates();
    const bar = A.cloudsBar;
    T.assert(bar.hidden, 'bar hidden while off');
    cloudsButton().click();
    try {
      T.eq(cloudsButton().getAttribute('aria-pressed'), 'true');
      T.assert(!bar.hidden && A.map.hasLayer(A.cloudsLayer), 'layer and bar on');
      T.eq(A.cloudsDate(), dates[8], 'starts on yesterday, the latest complete day');
      T.assert(T.text('.clouds-date').includes(A.pure.dayLabel(dates[8])), 'date shown');
      T.assert(/NASA EOSDIS GIBS/.test(credits()), 'NASA credited: ' + credits());
      const next = bar.querySelector('[data-step="1"]'), prev = bar.querySelector('[data-step="-1"]');
      next.click();
      T.eq(A.cloudsDate(), dates[9]);
      T.assert(/today, filling in/.test(T.text('.clouds-date')) && next.disabled, 'today is the last day');
      for (let i = 0; i < 12; i++) prev.click();
      T.eq(A.cloudsDate(), dates[0], 'goes back 10 days, no further');
      T.assert(prev.disabled, 'no step before the first day');
      const tiles = await cloudTiles(30, 20, 3);
      T.assert(tiles.length && tiles.some((t) => visibleShare(t) > 0.5), 'the photo is drawn');
    } finally {
      cloudsButton().click();
    }
    T.assert(bar.hidden && !A.map.hasLayer(A.cloudsLayer), 'off again');
    T.assert(!/NASA EOSDIS/.test(credits()), 'credit removed');
  });

  await T.test('clouds: real detail up to zoom 9, enlarged beyond; polar night is see-through', async () => {
    cloudsButton().click();
    try {
      const athens = await cloudTiles(37.97, 23.72, 12);
      T.assert(athens.length && athens.every((t) => t.dataset.level === '9'), `zoom 12 must use zoom-9 tiles: ${[...new Set(athens.map((t) => t.dataset.level))]}`);
      T.assert(athens.some((t) => visibleShare(t) > 0.9), 'Athens is drawn (daylight)');
      T.near(Number(A.cloudsLayer.getContainer().style.opacity), 0.35, 0.01, 'zoomed in: faded to a veil over the map');
      // In polar night the satellite sees nothing: those black pixels must not hide the map.
      const arctic = await cloudTiles(84, 60, 4);
      const shares = arctic.map(visibleShare);
      T.assert(shares.some((s) => s < 0.05), `an Arctic tile in polar night should be see-through: ${shares.map((s) => s.toFixed(2))}`);
      T.eq(A.map.getPane('clouds').style.pointerEvents, 'none', 'clicks pass through to the map');
      return `Arctic tiles visible: ${shares.map((s) => Math.round(s * 100) + '%').join(' ')}`;
    } finally {
      cloudsButton().click();
      A.map.setView([20, 0], 2, { animate: false });
    }
  });

  await T.test('satellite: clicks reach the map through the place-name labels', async () => {
    satButton().click();
    try {
      A.map.setView([48.85, 2.35], 6, { animate: false });
      await T.wait(1500);
      const rect = A.map.getContainer().getBoundingClientRect();
      const p = A.map.latLngToContainerPoint([48.85, 2.35]);
      const x = rect.left + p.x, y = rect.top + p.y;
      const target = D().elementFromPoint(x, y);
      T.assert(!A.map.getPane('labels').contains(target), 'the label layer must not catch clicks');
      let got = null;
      const h = (e) => { got = e.latlng; };
      A.map.on('click', h);
      for (const type of ['mousedown', 'mouseup', 'click']) target.dispatchEvent(new T.win.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
      A.map.off('click', h);
      T.assert(got && Math.abs(got.lat - 48.85) < 0.5, 'the click did not reach the map');
    } finally {
      satButton().click();
      A.map.setView([20, 0], 2, { animate: false });
    }
  });
});
