// Phone-size layout checks: run_tests.py loads the app in a 390 x 844 frame
// (a typical phone). Desktop layout is covered by the ui suite.
T.suite(async (T) => {
  const A = T.app;
  const D = () => T.doc;
  const vw = () => D().documentElement.clientWidth;
  const rect = (sel) => D().querySelector(sel).getBoundingClientRect();
  const loaded = () => T.waitFor(() => A.state && D().querySelectorAll('#content .day').length === 7, 30000);
  // Elements sticking out past the right edge of the screen, apart from those
  // inside things meant to scroll sideways (the map, hour strip, hourly table).
  const tooWide = (root) => [...root.querySelectorAll('*')]
    .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > vw() + 1
      && !el.closest('.leaflet-container, .hour-strip, .table-wrap'))
    .slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`);

  await T.test('one column: the map on top, the panel below it', () => {
    T.eq(vw(), 390, 'phone-width frame');
    T.assert(rect('#map').bottom <= rect('.panel').top + 1, 'panel below the map');
    T.assert(rect('.panel').bottom >= D().documentElement.clientHeight - 1, 'the panel reaches the bottom of the screen (no empty strip)');
  });

  await T.test('a loaded place fits the screen width', async () => {
    await A.loadLocation(37.9787, 23.743, 14);
    T.assert(await loaded(), 'Athens did not load');
    T.eq(tooWide(D().getElementById('content')).join(', '), '', 'wider than the screen');
    return A.state.place;
  });

  await T.test('hourly view: full screen, fits, time column pinned, swipe hint shown', async () => {
    A.openDay(0);
    await T.wait(300);
    const det = D().getElementById('detail');
    T.near(det.getBoundingClientRect().width, vw(), 1, 'full width');
    T.eq(tooWide(det).join(', '), '', 'wider than the screen');
    const wrap = det.querySelector('.table-wrap');
    T.assert(wrap.scrollWidth > wrap.clientWidth, 'the table is wider than a phone (it scrolls sideways)');
    T.assert(!det.querySelector('.table-hint').hidden, 'the swipe hint is shown');
    T.eq(T.win.getComputedStyle(det.querySelector('.hourly-table td')).position, 'sticky', 'the time column stays in view');
    A.closeDay();
  });

  await T.test('About: the close button stays in reach after scrolling down', async () => {
    const s = A.state;
    const key = `${s.lat.toFixed(4)},${s.lon.toFixed(4)},${s.geo?.zoom}`;
    A.aboutCache.set(key, Promise.resolve({
      title: 'A long article', url: 'https://en.wikipedia.org/wiki/Athens', lang: 'en', kind: 'place',
      // (About shortens its text, but always shows the first paragraph whole.)
      paragraphs: ['A long paragraph. '.repeat(150)], photo: null, facts: {}, also: [], context: null,
      nearby: [
        { title: 'Monument to the Unknown Soldier and Very Long Name Indeed', lang: 'en', dist: 120, lat: 1, lon: 2,
          description: 'A_very_long_unbroken_description_word_that_must_not_push_the_layout_wider_than_the_screen', thumb: null },
        { title: 'Lake', lang: 'en', dist: 2500, lat: 3, lon: 4, description: 'Lake in Greece', thumb: null },
      ],
    }));
    try {
      A.openAbout();
      await T.waitFor(() => D().querySelector('#about h2'), 5000);
      const dlg = D().querySelector('#about .modal-dialog');
      T.assert(dlg.scrollHeight > dlg.clientHeight, 'the article is taller than the screen');
      T.eq(tooWide(dlg).join(', '), '', 'wider than the screen');
      dlg.scrollTop = dlg.scrollHeight;
      await T.wait(100);
      const close = D().querySelector('#about .modal-close').getBoundingClientRect();
      T.assert(close.top >= 0 && close.bottom <= 120 && close.right <= vw(), `close button out of reach: top ${Math.round(close.top)}`);
      D().querySelector('#about .modal-close').click();
      T.assert(D().getElementById('about').hidden, 'it closes');
    } finally {
      A.closeAbout();
      A.aboutCache.delete(key);
    }
  });

  await T.test('the radar and clouds bars stay clear of the map credits (satellite + radar + clouds on)', async () => {
    const sat = D().querySelector('[data-layer=satellite]'), radarBtn = D().querySelector('[data-layer=radar]');
    const cloudsBtn = D().querySelector('[data-layer=clouds]');
    sat.click(); radarBtn.click(); cloudsBtn.click();
    try {
      T.assert(await T.waitFor(() => A.radar.frames.length, 20000), 'radar frames did not load');
      await T.wait(500);
      const credits = rect('.leaflet-control-attribution');
      for (const [name, el] of [['radar', A.radarBar], ['clouds', A.cloudsBar]]) {
        const bar = el.getBoundingClientRect();
        const overlap = bar.left < credits.right && credits.left < bar.right && bar.top < credits.bottom && credits.top < bar.bottom;
        T.assert(!overlap, `${name} bar ${Math.round(bar.top)}-${Math.round(bar.bottom)} overlaps the credits ${Math.round(credits.top)}-${Math.round(credits.bottom)}`);
        T.assert(bar.top >= rect('#map').top, `the ${name} bar is still on the map`);
      }
    } finally {
      radarBtn.click(); sat.click(); cloudsBtn.click();
    }
  });

  await T.test('no radio volume slider on a phone (phones have volume buttons)', () => {
    const probe = D().createElement('label');
    probe.className = 'radio-volume';
    D().body.appendChild(probe);
    const display = T.win.getComputedStyle(probe).display;
    probe.remove();
    T.eq(display, 'none');
  });
});
