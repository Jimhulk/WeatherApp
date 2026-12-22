"""Static checks on the source: nothing unused, nothing missing, nothing insecure."""
import glob
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def _app_js_files():
    files = sorted(glob.glob(os.path.join(ROOT, "js", "**", "*.js"), recursive=True))
    single = os.path.join(ROOT, "app.js")
    if os.path.exists(single):
        files.append(single)
    return files


def run():
    results = []
    js_files = _app_js_files()
    js = "\n".join(_read(f) for f in js_files)
    css = _read(os.path.join(ROOT, "style.css"))
    html = _read(os.path.join(ROOT, "index.html"))
    css_nocomments = re.sub(r"/\*.*?\*/", "", css, flags=re.S)

    def check(name, ok, detail=""):
        results.append((name, ok, detail))

    # 1. Every declared function / constant / variable is used somewhere.
    names = set(re.findall(r"\b(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)", js))
    unused = sorted(n for n in names if len(re.findall(r"(?<![\w$.])" + re.escape(n) + r"(?![\w$])", js)) < 2)
    check("no unused JavaScript functions or variables", not unused, ", ".join(unused) or f"{len(names)} names, all used")

    # 2. Every CSS class is used by the HTML or the JavaScript.
    classes = set(re.findall(r"\.([a-zA-Z][\w-]*)", css_nocomments))
    # (Leaflet's own classes, e.g. leaflet-control-attribution, are styled but set by Leaflet.)
    unused_css = sorted(c for c in classes if not c.startswith("leaflet-")
                        and not re.search(r"(?<![\w-])" + re.escape(c) + r"(?![\w-])", js + html))
    check("no unused CSS classes", not unused_css, ", ".join(unused_css) or f"{len(classes)} classes, all used")

    # 3. Every CSS custom property that is defined is also used.
    defined = set(re.findall(r"(--[\w-]+)\s*:", css_nocomments))
    used = set(re.findall(r"var\((--[\w-]+)\)", css_nocomments)) | set(re.findall(r"cssVar\('(--[\w-]+)'\)", js))
    check("no unused CSS colour variables", not (defined - used), ", ".join(sorted(defined - used)) or f"{len(defined)} variables")

    # 4. Every weather field requested from the API is read somewhere.
    unused_fields = []
    for m in re.finditer(r"\b(current|hourly|daily): '([a-z0-9_,]+)'", js):
        for field in m.group(2).split(","):
            if len(re.findall(r"\b" + field + r"\b", js)) < 2:
                unused_fields.append(f"{m.group(1)}.{field}")
    check("no weather fields requested but unused", not unused_fields, ", ".join(unused_fields) or "all used")

    # 5. Local files referenced by index.html exist.
    refs = re.findall(r'(?:src|href)="([^"#:]+?)"', html)
    missing = [r for r in refs if not r.startswith("//") and not os.path.exists(os.path.join(ROOT, r))]
    check("index.html references only existing local files", not missing, ", ".join(missing) or ", ".join(refs))

    # 6. No plain-http URLs in the app code (everything external is https).
    insecure = re.findall(r"""['"`]http://[^'"`\s]+""", js)
    check("app code uses https only", not insecure, ", ".join(insecure) or "no http:// URLs")

    # 7. The test handle the test suites rely on is present.
    check("test handle present", "WorldWeatherTest" in js, "")

    # 8. Outside libraries are pinned with an integrity fingerprint.
    outside = re.findall(r'<(?:script|link)\b[^>]*(?:src|href)="https://[^"]+"[^>]*>', html)
    unpinned = [t for t in outside if "integrity=" not in t or 'crossorigin="anonymous"' not in t]
    check("outside libraries pinned (integrity)", outside and not unpinned,
          "; ".join(re.search(r'(?:src|href)="([^"]+)"', t).group(1) for t in unpinned) or f"{len(outside)} pinned")

    # 9. No inline scripts: the Content-Security-Policy allows none.
    inline = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>", html)
    check("no inline scripts in index.html", not inline, ", ".join(inline) or "none")

    # 10. Every outside site the code loads from is allowed by the policy.
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html)
    allowed = re.findall(r"https://([*a-z0-9.-]+)", csp.group(1)) if csp else []
    # Sites the code only links to (opened by the user, not loaded by the page).
    links_only = {
        "www.youtube.com": "videos.js: search links",
        "en.wikipedia.org": "panel.js: the surprise article link",
        "www.openstreetmap.org": "map.js: credit link",
        "www.rainviewer.com": "layers.js: credit link",
    }
    used = set(re.findall(r"https://([a-z0-9-]+(?:\.[a-z0-9-]+)+)", js))
    used |= set(re.findall(r"'([a-z0-9]+\.api\.radio-browser\.info)'", js))  # radio servers, listed bare
    if re.search(r"https://\$\{[a-z]+\}\.wikipedia\.org", js):
        used.add("any.wikipedia.org")  # https://${lang}.wikipedia.org

    def is_allowed(host):
        return any(host == a or (a.startswith("*.") and host.endswith(a[1:])) for a in allowed)
    missing = sorted(h for h in used - set(links_only) if not is_allowed(h))
    check("every outside site the code uses is allowed by the security policy", csp and not missing,
          ", ".join(missing) or f"{len(used - set(links_only))} sites, all allowed")
    return results


if __name__ == "__main__":
    for name, ok, detail in run():
        print("PASS" if ok else "FAIL", name, "-", detail)
