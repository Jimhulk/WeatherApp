// Fetch with one retry on a temporary failure (busy / rate-limited / network
// blip). Without it, a hiccup silently looks like "no articles here".
export async function fetchRetry(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url);
      if ((res.status === 429 || res.status >= 500) && attempt === 0) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      if (attempt > 0) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}
