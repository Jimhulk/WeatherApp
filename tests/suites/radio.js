// Radio tests: real station searches (Radio Browser), simulated playback
// (headless browsers can't play audio, so the audio element's events are faked).
T.suite(async (T) => {
  const A = T.app;
  const D = () => T.doc;
  const radioEl = () => D().getElementById('radio');

  await T.test('station search: nearby / country / none, and https-only everywhere', async () => {
    const cases = [
      ['London', 51.507, -0.128, 'gb', ['nearby']],
      ['Tashkent (stations have no coordinates)', 41.30, 69.27, 'uz', ['country', 'region', 'nearby']],
      ['Open ocean (no country)', -30, -140, '', ['none']],
    ];
    const out = [];
    for (const [name, lat, lon, cc, scopes] of cases) {
      const r = await A.findStations(lat, lon, cc);
      T.assert(scopes.includes(r.scope), `${name}: scope ${r.scope}, expected ${scopes.join('/')}`);
      const bad = r.stations.filter((s) => !s.url_resolved.startsWith('https://') || s.hls || !A.RADIO_CODECS.has(s.codec));
      T.eq(bad.length, 0, `${name}: non-https or unsupported stations`);
      T.assert(r.stations.length <= 6, `${name}: at most 6 stations`);
      out.push(`${name}: ${r.scope} ${r.stations.length}`);
    }
    return out.join(' | ');
  });

  // Fake audio element state and events.
  let paused = true, ready = 0;
  Object.defineProperty(A.radioAudio, 'paused', { get: () => paused });
  Object.defineProperty(A.radioAudio, 'readyState', { get: () => ready });
  A.radioAudio.play = () => Promise.resolve();
  A.radioAudio.pause = () => { paused = true; A.radioAudio.dispatchEvent(new T.win.Event('pause')); };
  // like a real browser, load() on a playing element fires 'pause'
  A.radioAudio.load = () => { if (!paused) { paused = true; A.radioAudio.dispatchEvent(new T.win.Event('pause')); } ready = 0; };
  const started = () => { paused = false; ready = 4; A.radioAudio.dispatchEvent(new T.win.Event('playing')); };
  const fails = () => { paused = true; ready = 0; A.radioAudio.dispatchEvent(new T.win.Event('error')); };
  const src = () => A.radioAudio.getAttribute('src');
  const loaded = () => T.waitFor(() => A.state && D().getElementById('listen-btn'), 30000);
  const listen = async () => { T.click('#listen-btn'); await T.waitFor(() => !A.radioState.loading, 30000); };

  await T.test('Listen opens the docked player on a nearby https station (London)', async () => {
    A.loadLocation(51.507, -0.128, 10);
    T.assert(await loaded(), 'London did not load');
    T.assert(radioEl().hidden, 'player hidden before Listen');
    await listen();
    T.assert(!radioEl().hidden, 'player visible');
    T.assert(src() && src().startsWith('https://'), 'playing an https stream');
    T.assert(/Stations near/.test(T.text('#radio .radio-list summary')), 'scope note');
    started();
    T.assert(/Now playing/.test(T.text('#radio .radio-title')) && T.text('#radio .radio-play') === '⏸', 'now playing + pause button');
    return T.text('#radio .radio-name');
  });

  await T.test('station list stays open across redraws', () => {
    D().querySelector('#radio .radio-list').open = true;
    started();
    T.assert(D().querySelector('#radio .radio-list').open, 'list closed itself');
  });

  await T.test('a failing stream is skipped automatically, with a message', () => {
    const first = src();
    fails();
    T.assert(src() && src() !== first, 'did not switch station');
    T.assert(/couldn't be played/.test(T.text('#radio .radio-message')), 'message');
    T.eq(D().querySelectorAll('#radio .radio-list button.failed').length, 1, 'failed station marked');
    started();
  });

  await T.test('next, pick from list (incl. retrying a failed one), pause', () => {
    const s = src();
    T.click('#radio [data-radio=next]');
    T.assert(src() !== s, 'next did not change station');
    started();
    T.click('#radio [data-radio=pick][data-k="0"]');
    T.eq(A.radioState.index, 0, 'picked station 1');
    started();
    T.click('#radio [data-radio=toggle]');
    T.assert(/Paused/.test(T.text('#radio .radio-title')) && T.text('#radio .radio-play') === '▶', 'paused state');
    started();
  });

  await T.test('keeps playing while exploring; Listen elsewhere switches', async () => {
    const before = src();
    A.loadLocation(41.30, 69.27, 10);
    T.assert(await loaded(), 'Tashkent did not load');
    T.assert(src() === before && !paused && !radioEl().hidden, 'radio stopped when the map moved');
    await listen();
    started();
    T.assert(src() !== before, 'Listen in Tashkent did not switch');
    return T.text('#radio .radio-list summary') || T.text('#radio .radio-name');
  });

  await T.test('when every station fails: clean message, survives the pause redraw', () => {
    for (let k = 0; k < 10; k++) { started(); fails(); }
    T.assert(/None of these stations could be played/.test(T.text('#radio .radio-status')), 'message: ' + T.text('#radio'));
    T.assert(!D().querySelector('#radio .radio-name'), 'still claims a station');
    T.assert(!src(), 'source cleared');
  });

  await T.test('nothing found at sea: plain message', async () => {
    A.loadLocation(-30, -140, 10);
    T.assert(await loaded(), 'ocean spot did not load');
    await listen();
    T.assert(/No radio stations found/.test(T.text('#radio')), T.text('#radio'));
  });

  await T.test('close stops and hides the player', () => {
    T.click('#radio [data-radio=close]');
    T.assert(radioEl().hidden && !src(), 'still open or playing');
  });
});
