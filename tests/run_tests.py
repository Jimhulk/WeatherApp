"""Run the World Weather test suites.

Usage (from the project folder):
    python tests/run_tests.py                 quick checks: static, serve, unit, ui, phone, link
    python tests/run_tests.py --live          + layers, radio, places, features, streams (live services)
    python tests/run_tests.py --sweep         + 100 random locations (takes ~10 minutes)
    python tests/run_tests.py --all           everything
    python tests/run_tests.py unit places     only the named groups
Options:
    --seed N             seed for the random sweep (default 4242)
    --update-baseline    save this sweep's results as the new baseline
    --browser PATH       Edge/Chrome executable (default: auto-detect, or $WW_BROWSER)

The runner starts its own temporary server and a headless browser with a
throwaway profile, and removes both when it finishes. Exit code 0 = all passed.
"""
import argparse
import difflib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)
import serve  # noqa: E402

QUICK = ["static", "serve", "unit", "ui", "phone", "link"]
LIVE = ["layers", "radio", "places", "features", "streams"]
BROWSER_SUITES = {"unit": 60_000, "ui": 240_000, "phone": 240_000, "link": 120_000, "layers": 180_000, "radio": 300_000, "places": 600_000, "features": 600_000}
# Extra page parameters per suite (the phone suite runs at phone size).
SUITE_PARAMS = {
    "phone": "&w=390&h=844",
    # the link suite opens the app from a shared link (an island, as a surprise)
    "link": "&start=" + __import__("urllib.parse").parse.quote("lat=79.4000&lon=97.0000&z=10&pick=October Revolution Island&kind=island"),
}
BROWSER_CANDIDATES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge",
]

# Windows consoles may not be UTF-8; never crash on printing a place name.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def find_browser(explicit):
    for path in [explicit, os.environ.get("WW_BROWSER")] + BROWSER_CANDIDATES:
        if path and os.path.exists(path):
            return path
    return None


def run_page(browser, profile, url, budget_ms):
    """Load a test page headlessly and return the JSON it publishes on <body data-results>."""
    cmd = [browser, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           f"--user-data-dir={profile}", "--autoplay-policy=no-user-gesture-required",
           "--window-size=1600,1000", f"--virtual-time-budget={budget_ms}",
           # Headless browsers barely run animation frames, so animated map moves
           # (flyTo) would stall: ask the app for its no-animation path instead.
           "--force-prefers-reduced-motion", "--dump-dom", url]
    try:
        out = subprocess.run(cmd, capture_output=True, timeout=budget_ms / 1000 + 600).stdout.decode("utf-8", "replace")
    except subprocess.TimeoutExpired:
        return {"done": False, "fatal": "browser timed out", "results": [], "lines": []}
    m = re.search(r'data-results="([^"]*)"', out)
    if not m:
        return {"done": False, "fatal": "the page published no results (did it crash?)", "results": [], "lines": []}
    return json.loads(html.unescape(m.group(1)))


def report(group, results):
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\n== {group}: {passed}/{len(results)} passed")
    for name, ok, detail in results:
        mark = "  ok  " if ok else "  FAIL"
        print(f"{mark} {name}" + (f"  — {detail}" if detail else ""))
    return len(results) - passed


def browser_group(browser, profile, base, suite, budget, extra=""):
    data = run_page(browser, profile, f"{base}/tests/runner.html?suite={suite}{extra}", budget)
    results = [(r["name"], r["ok"], r["detail"]) for r in data.get("results", [])]
    if data.get("fatal") or not data.get("done"):
        results.append((f"{suite} suite finished", False, data.get("fatal") or "did not finish"))
    return results, data.get("lines", [])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("groups", nargs="*", help="static serve unit ui phone link layers radio places features streams sweep")
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--sweep", action="store_true")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--update-baseline", action="store_true")
    ap.add_argument("--browser")
    args = ap.parse_args()

    groups = list(args.groups) or list(QUICK)
    if args.live or args.all:
        groups += LIVE
    if args.sweep or args.all:
        groups += ["sweep"]
    groups = list(dict.fromkeys(groups))

    failures = 0
    t0 = time.time()
    for g in groups:
        if g in ("static", "serve", "streams"):
            module = __import__({"static": "test_static", "serve": "test_serve", "streams": "test_streams"}[g])
            failures += report(g, module.run())

    browser_groups = [g for g in groups if g in BROWSER_SUITES or g == "sweep"]
    if browser_groups:
        browser = find_browser(args.browser)
        if not browser:
            print("\nNo Edge/Chrome found: set --browser or WW_BROWSER to run the browser tests.")
            return 1
        server = serve.create_server(ports=[0])
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_address[1]}"
        profile = tempfile.mkdtemp(prefix="ww-tests-")
        try:
            for g in browser_groups:
                if g != "sweep":
                    results, _ = browser_group(browser, profile, base, g, BROWSER_SUITES[g], SUITE_PARAMS.get(g, ""))
                    failures += report(g, results)
                    continue
                lines, results = [], []
                for start in range(0, 100, 25):
                    r, ln = browser_group(browser, profile, base, "sweep", 900_000, f"&seed={args.seed}&start={start}&count=25")
                    results += r
                    lines += ln
                failures += report(f"sweep (seed {args.seed})", results)
                baseline = os.path.join(HERE, "baselines", f"sweep-{args.seed}.txt")
                if args.update_baseline or not os.path.exists(baseline):
                    os.makedirs(os.path.dirname(baseline), exist_ok=True)
                    with open(baseline, "w", encoding="utf-8") as f:
                        f.write("\n".join(lines) + "\n")
                    print(f"  baseline saved: {os.path.relpath(baseline, ROOT)} ({len(lines)} places)")
                else:
                    with open(baseline, encoding="utf-8") as f:
                        old = f.read().splitlines()
                    diff = list(difflib.unified_diff(old, lines, "baseline", "this run", lineterm="", n=0))
                    if diff:
                        print("  changes vs baseline (review: data on Wikipedia/OSM/Radio Browser changes over time):")
                        for d in diff[2:]:
                            print("   ", d)
                    else:
                        print("  identical to the baseline")
        finally:
            server.shutdown()
            server.server_close()
            shutil.rmtree(profile, ignore_errors=True)

    print(f"\n{'ALL PASSED' if not failures else f'{failures} FAILED'} in {time.time() - t0:.0f}s")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
