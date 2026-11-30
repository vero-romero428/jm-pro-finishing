#!/usr/bin/env python3
"""Build apps/timesheet/dist/Index.html from the parts in apps/timesheet/src/.

Apps Script serves a single HTML file, so this stitches the page together:
  src/index.html   page shell (%%CSS%% and %%JS%% mark where the parts go)
  src/styles.css   all styles
  src/js/*.js      app code, joined in name order (01-core.js, 02-pdf.js, ...)
and embeds the logos as data URIs.

Run from the repo root:  python3 scripts/build_timesheet.py
Then paste dist/Index.html into the Apps Script "Index" file (or push it with clasp).
"""
import base64, pathlib, struct

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "apps/timesheet/src"
OUT = ROOT / "apps/timesheet/dist/Index.html"
DARK = ROOT / "brand/logo-horizontal-on-navy.png"
WHITE = ROOT / "brand/logo-horizontal-on-white.png"

def data_uri(p):
    return "data:image/png;base64," + base64.b64encode(p.read_bytes()).decode()

def png_ratio(p):
    w, h = struct.unpack(">II", p.read_bytes()[16:24])
    return round(h / w, 4)

parts = sorted((SRC / "js").glob("*.js"))
js = "\n".join(f"// ---- {p.name} ----\n{p.read_text()}" for p in parts)
css = (SRC / "styles.css").read_text()

html = (SRC / "index.html").read_text()
html = html.replace("%%CSS%%", css).replace("%%JS%%", js)
html = (html.replace("%%LOGO_DARK%%", data_uri(DARK))
            .replace("%%LOGO_WHITE%%", data_uri(WHITE))
            .replace("%%LOGO_RATIO%%", str(png_ratio(WHITE))))
assert "%%" not in html, "unreplaced placeholder left in the page"
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(html)
print(f"wrote {OUT.relative_to(ROOT)} ({len(html)//1024} KB) from {len(parts)} script parts")
