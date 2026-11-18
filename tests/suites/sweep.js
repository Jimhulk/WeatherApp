// Random sweep: seeded random places (70% on land, 30% anywhere) through the
// whole app. Fails on broken invariants; the per-place result lines are
// compared with tests/baselines/ by run_tests.py to spot unexpected changes.
T.suite(async (T) => {
  const A = T.app;
  const D = () => T.doc;
  const seed = Number(T.params.get('seed') || 4242);
  const start = Number(T.params.get('start') || 0);
  const count = Number(T.params.get('count') || 25);
  const LAND = [[36, 70, -10, 40], [10, 55, 60, 140], [55, 72, 60, 170], [-34, 35, -17, 50], [25, 65, -125, -65],
    [-50, 10, -80, -35], [-38, -12, 114, 153], [-10, 10, 95, 150], [15, 38, 35, 60], [8, 25, -105, -77]];
  const rnd = T.mulberry32(seed);
  const spots = [];
  for (let i = 0; i < 100; i++) {
    let lat, lon;
    if (i % 10 < 7) { const b = LAND[Math.floor(rnd() * LAND.length)]; lat = b[0] + rnd() * (b[1] - b[0]); lon = b[2] + rnd() * (b[3] - b[2]); }
    else { lat = Math.asin(2 * rnd() - 1) * 180 / Math.PI; lon = -180 + rnd() * 360; }
    spots.push([i, +lat.toFixed(3), +lon.toFixed(3), rnd() < 0.5 ? 10 : 14]);
  }
  const unit = (u) => T.click(`.unit-toggle [data-units="${u}"]`);

  for (const [i, lat, lon, z] of spots.slice(start, start + count)) {
    await T.test(`#${i} (${lat},${lon}) z${z}`, async () => {
      unit('metric');
      await A.loadLocation(lat, lon, z);
      // The weather service rate-limits long runs ("503 busy"): give it a
      // moment and retry, so the sweep tests the app rather than the service.
      for (let attempt = 0; attempt < 2 && /returned (503|429)/.test(T.text('#content')); attempt++) {
        await T.wait(15000);
        await A.loadLocation(lat, lon, z);
      }
      if (/Couldn't load weather/.test(T.text('#content'))) throw new Error('weather failed: ' + T.text('#content').slice(0, 100));
      T.assert(A.state, 'no state after loading');
      const panel = D().getElementById('content').textContent;
      T.assert(!T.BAD_TEXT.test(panel), 'panel: ' + T.badSnippet(panel));
      for (let d = 0; d < 7; d++) {
        A.openDay(d);
        const det = D().getElementById('detail');
        T.eq(det.querySelectorAll('.hourly-table tbody tr').length, 24, `day ${d} rows`);
        T.assert(det.querySelector('canvas'), `day ${d}: no charts`);
        T.assert(!T.BAD_TEXT.test(det.textContent), `day ${d}: ` + T.badSnippet(det.textContent));
      }
      unit('imperial');
      const imp = D().getElementById('content').textContent + D().getElementById('detail').textContent;
      T.assert(/°F/.test(imp) && !T.BAD_TEXT.test(imp), 'imperial view');
      unit('metric');
      A.closeDay();
      A.openAbout();
      const key = `${A.state.lat.toFixed(4)},${A.state.lon.toFixed(4)},${A.state.geo?.zoom}`;
      await A.aboutCache.get(key)?.catch(() => null);
      await T.wait(30);
      const dlg = D().querySelector('#about .modal-dialog');
      T.assert(!/Couldn't load information/.test(dlg.textContent), 'About failed');
      T.assert(!T.BAD_TEXT.test(dlg.textContent), 'About: ' + T.badSnippet(dlg.textContent));
      const title = dlg.querySelector('h2')?.textContent || '(no title)';
      const tags = [...dlg.querySelectorAll('.badge')].map((b) => b.textContent.trim());
      // "Also in this area" rows, written as the tag the first one once was,
      // so baselines stay comparable.
      for (const row of dlg.querySelectorAll('.about-also-item')) {
        const rough = /approximately/.test(row.querySelector('.about-also-type')?.textContent || '') ? ' (approximately)' : '';
        tags.push(`🧭 Also here: ${row.querySelector('.about-also-name').textContent}${rough} · read about it`);
      }
      A.closeAbout();
      const radio = await A.findStations(A.state.lat.toFixed(4), A.state.lon.toFixed(4), A.state.geo?.cc);
      T.assert(radio.stations.every((s) => s.url_resolved.startsWith('https://')), 'radio returned a non-https station');
      T.line(`#${String(i).padStart(2)} (${lat},${lon}) z${z} | ${A.state.place || '(unnamed)'} | about: ${title}${tags.length ? ' [' + tags.join(' | ') + ']' : ''} | radio: ${radio.scope}`);
    });
  }
});
