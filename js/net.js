// Fetch with one retry on a temporary failure (busy / rate-limited / network
// blip). Without it, a hiccup silently looks like "no articles here". A
// rate-limited answer is retried after the wait the server asks for (capped).
// `signal` cancels the request (e.g. a newer click); `timeoutMs` gives up on a
// server that hangs. Neither is retried.
const MAX_RETRY_WAIT_MS = 6000;
export async function fetchRetry(url, { signal, timeoutMs } = {}) {
  for (let attempt = 0; ; attempt++) {
    const signals = [signal, timeoutMs ? AbortSignal.timeout(timeoutMs) : null].filter(Boolean);
    const opts = signals.length ? { signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0] } : {};
    let waitMs = 1000;
    try {
      const res = await fetch(url, opts);
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        const asked = Number(res.headers.get('retry-after')) * 1000;
        if (asked > 0) waitMs = Math.min(asked, MAX_RETRY_WAIT_MS);
        throw new Error(`HTTP ${res.status}`);
      }
      return res;
    } catch (err) {
      if (attempt > 0 || err.name === 'AbortError' || err.name === 'TimeoutError') throw err;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    }
  }
}
