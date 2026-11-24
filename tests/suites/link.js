// Opening the app from a shared link: run_tests.py starts it with
// #lat=79.4000&lon=97.0000&z=10&pick=October Revolution Island&kind=island.
T.suite(async (T) => {
  const A = T.app;
  const D = () => T.doc;
  await T.test('the linked spot loads by itself, at the linked zoom, as the linked surprise', async () => {
    T.assert(await T.waitFor(() => A.state && D().querySelectorAll('#content .day').length === 7, 30000), 'nothing loaded from the link');
    T.assert(Math.abs(A.state.lat - 79.4) < 1e-6 && Math.abs(A.state.lon - 97) < 1e-6, `loaded ${A.state.lat},${A.state.lon}`);
    T.eq(A.map.getZoom(), 10, 'map zoom from the link');
    T.eq(A.state.lookupZoom, 10, 'same detail as the original click (map zoom 10 -> lookup zoom 10)');
    const pin = A.markerLatLng();
    T.assert(pin && Math.abs(pin.lat - 79.4) < 1e-6, 'pinned');
    T.assert(/Surprise: October Revolution Island/.test(T.text('#content .surprise-note')), 'the surprise note');
    T.eq(T.win.location.hash, '#lat=79.4000&lon=97.0000&z=10&pick=October+Revolution+Island&kind=island', 'the address keeps the link');
    return A.state.place;
  });
});
