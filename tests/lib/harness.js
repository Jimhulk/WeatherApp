// Test harness: loads the real app (index.html) in an iframe, runs one suite
// against it and publishes the results on <body data-results> for
// tests/run_tests.py to collect. Suites live in tests/suites/*.js and register
// themselves with T.suite(async (T) => { ... }).
'use strict';

(() => {
  const params = new URLSearchParams(location.search);
  const results = [];
  const lines = [];
  let suiteFn = null;

  const T = {
    params,
    app: null,   // window.WorldWeatherTest inside the app
    win: null,   // the app's window
    doc: null,   // the app's document
    errors: [],  // uncaught errors raised inside the app

    suite(fn) { suiteFn = fn; },

    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

    async waitFor(cond, timeout = 20000, step = 100) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { if (cond()) return true; } catch (_) { /* not ready yet */ }
        await T.wait(step);
      }
      return false;
    },

    async test(name, fn) {
      const before = T.errors.length;
      try {
        const detail = await fn();
        if (T.errors.length > before) throw new Error('app raised: ' + T.errors.slice(before).join(' ; '));
        results.push({ name, ok: true, detail: detail == null ? '' : String(detail) });
      } catch (err) {
        results.push({ name, ok: false, detail: (err && err.message) || String(err) });
      }
    },

    assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); },
    eq(actual, expected, msg) {
      if (actual !== expected) throw new Error(`${msg || 'not equal'}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    },
    near(actual, expected, tol, msg) {
      if (!(Math.abs(actual - expected) <= tol)) throw new Error(`${msg || 'not close'}: got ${actual}, expected ${expected} ± ${tol}`);
    },

    line(text) { lines.push(text); },

    // Text that should never reach the screen.
    BAD_TEXT: /\bundefined\b|\bNaN\b|\bnull\b|\[object/,
    badSnippet(text) {
      const m = text.match(new RegExp('.{0,40}(' + T.BAD_TEXT.source + ').{0,40}'));
      return m ? m[0] : '';
    },

    // Ray-casting point-in-polygon on [lat, lng] pairs.
    inPolygon(lat, lng, poly) {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [yi, xi] = poly[i], [yj, xj] = poly[j];
        if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
      }
      return inside;
    },

    // Seeded random numbers, so a "random" sweep visits the same places each run.
    mulberry32(a) {
      return () => {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
    },

    click(selector) {
      const el = T.doc.querySelector(selector);
      T.assert(el, `nothing matches ${selector}`);
      el.click();
      return el;
    },
    key(name) {
      T.doc.dispatchEvent(new T.win.KeyboardEvent('keydown', { key: name, bubbles: true }));
    },
    text(selector) { return T.doc.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() || ''; },
  };

  async function boot() {
    const frame = document.createElement('iframe');
    // Desktop size by default; ?w=390&h=844 runs a suite at phone size.
    const w = Number(params.get('w')) || 1500, h = Number(params.get('h')) || 900;
    frame.style.cssText = `width:${w}px;height:${h}px;border:0`;
    // ?start=<address fragment> opens the app from a link (e.g. lat=..&lon=..&z=..).
    frame.src = '../index.html' + (params.get('start') ? `#${params.get('start')}` : '');
    document.body.appendChild(frame);
    await new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
    T.win = frame.contentWindow;
    T.doc = frame.contentDocument;
    T.win.addEventListener('error', (e) => T.errors.push(e.message));
    T.win.addEventListener('unhandledrejection', (e) => T.errors.push(String(e.reason)));
    // Anything the page's Content-Security-Policy blocks is a failure: a site
    // the app needs is missing from the policy in index.html.
    T.doc.addEventListener('securitypolicyviolation', (e) => {
      T.errors.push(`blocked by the Content-Security-Policy: ${e.blockedURI || '(inline)'} (${e.effectiveDirective})`);
    });
    const ready = await T.waitFor(() => T.win.WorldWeatherTest, 20000);
    if (!ready) throw new Error('the app did not start (no WorldWeatherTest handle)');
    T.app = T.win.WorldWeatherTest;
  }

  function publish(done, fatal) {
    document.body.dataset.results = JSON.stringify({
      suite: params.get('suite'), done, fatal: fatal || null, results, lines, errors: T.errors,
    });
  }

  window.T = T;
  window.addEventListener('load', async () => {
    try {
      if (!suiteFn) throw new Error(`suite "${params.get('suite')}" did not register`);
      await boot();
      await suiteFn(T);
      publish(true);
    } catch (err) {
      publish(true, (err && err.stack) || String(err));
    }
  });
})();
