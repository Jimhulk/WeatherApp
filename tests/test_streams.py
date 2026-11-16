"""Live check that https radio streams from the directory deliver real audio.

Downloads a few seconds of each stream and looks for MP3/AAC/Ogg frame markers,
which is more reliable than a headless browser (it can't play audio).
"""
import json
import shutil
import subprocess
import time
import urllib.error
import urllib.request

UA = {"User-Agent": "WorldWeather-tests/1.0"}
COUNTRIES = ["GB", "UZ", "JP", "BR", "KE", "AR"]
SERVERS = ["de1.api.radio-browser.info", "de2.api.radio-browser.info"]


def _stations(cc):
    for host in SERVERS:
        try:
            url = f"https://{host}/json/stations/search?countrycode={cc}&hidebroken=true&limit=40&order=clickcount&reverse=true"
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
                data = json.load(r)
            return [s for s in data if s["url_resolved"].startswith("https://") and not s["hls"]
                    and s["codec"] in ("MP3", "AAC", "AAC+", "OGG") and s["lastcheckok"] == 1]
        except Exception:  # noqa: BLE001 - try the other mirror
            continue
    raise RuntimeError("Radio Browser unreachable")


def _audio_frames(data):
    if b"OggS" in data:
        return 1000
    frames = 0
    for i in range(len(data) - 1):
        if data[i] == 0xFF and (data[i + 1] & 0xE0) == 0xE0:
            frames += 1
    return frames


def _sample(url, seconds=4):
    t0, data = time.time(), b""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={**UA, "Icy-MetaData": "0"}), timeout=10) as r:
            ctype = r.headers.get("Content-Type", "")
            while time.time() - t0 < seconds and len(data) < 300_000:
                chunk = r.read(8192)
                if not chunk:
                    break
                data += chunk
        return ctype, data
    except urllib.error.URLError as err:
        # Python rejects servers that omit an intermediate certificate, which
        # browsers (and curl) fetch automatically — re-check those with curl.
        if "CERTIFICATE_VERIFY_FAILED" not in str(err) or not shutil.which("curl"):
            raise
        out = subprocess.run(["curl", "-s", "--max-time", str(seconds), url], capture_output=True)
        return "checked with curl", out.stdout


def run():
    results, tried, good = [], 0, 0
    lines = []
    for cc in COUNTRIES:
        try:
            station = _stations(cc)[0]
        except Exception as err:  # noqa: BLE001
            lines.append(f"{cc}: no station ({err})")
            continue
        tried += 1
        try:
            ctype, data = _sample(station["url_resolved"])
            ok = len(data) > 15000 and _audio_frames(data[:60000]) > 20
        except Exception as err:  # noqa: BLE001
            ok, ctype, data = False, str(err)[:40], b""
        good += ok
        lines.append(f"{cc} {station['name'].strip()[:30]}: {'audio' if ok else 'NO AUDIO'} ({len(data) // 1024} KB, {ctype})")
    # Stations come and go; allow one dead stream, but most must deliver audio.
    passed = tried >= 4 and good >= tried - 1
    results.append(("https radio streams deliver real audio", passed, f"{good}/{tried} — " + "; ".join(lines)))
    return results


if __name__ == "__main__":
    for name, ok, detail in run():
        print("PASS" if ok else "FAIL", name, "-", detail)
