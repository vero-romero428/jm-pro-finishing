#!/usr/bin/env python3
"""Build a self-contained demo of the app that runs on any phone, with pretend data.

    python3 scripts/build_timesheet.py   (first)
    python3 scripts/build_demo.py        -> apps/timesheet/dist/demo.html

The real server code (Code.gs) and the fake Notion from tests/harness/fake-gas.js run
inside the page itself, so nothing is sent anywhere and nothing is saved: reloading
starts fresh. Published as a private Claude artifact for trying the app on a phone.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
page = (ROOT / "apps/timesheet/dist/Index.html").read_text(encoding="utf-8")
code = (ROOT / "apps/timesheet/Code.gs").read_text(encoding="utf-8")
fake = (ROOT / "tests/harness/fake-gas.js").read_text(encoding="utf-8")

# --- fake Notion + fake Google services, made browser-friendly ---------------------
fake = re.sub(r"^(const (fs|vm|crypto) = require\('[a-z]+'\);\n)", "", fake, flags=re.M)
fake = fake.replace("Buffer.from(s, 'base64')", "Uint8Array.from(atob(s), c => c.charCodeAt(0))")
fake = fake.replace("'use strict';", "")
fake = re.sub(r"/\*\* Load a Code\.gs file.*?\n}\n", "", fake, flags=re.S)        # Node-only loader
fake = re.sub(r"module\.exports = .*\n", "", fake)

# --- the real server code, wrapped in a function (no eval: the artifact CSP forbids it)
names = re.findall(r"^function\s+([A-Za-z0-9_]+)\s*\(", code, flags=re.M)
services = ["console", "PropertiesService", "CacheService", "LockService", "Logger", "Utilities",
            "UrlFetchApp", "DriveApp", "MailApp", "GmailApp", "HtmlService"]
app_fn = ("function makeApp(" + ", ".join(services) + ") {\n" + code +
          "\n;return { " + ", ".join(names) + " };\n}\n"
          "function loadScript(_file, _notion, g) { return makeApp(" +
          ", ".join("g." + s for s in services) + "); }\n")
assert "</script" not in app_fn and "</script" not in fake

demo = r"""
// Demo data: last week sent as invoice #162, this week Mon–Wed logged, one other client.
const env = freshInstall('Code.gs');
(function seed() {
  const { app, pin } = env;
  const mon = (offset) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const lastWeek = [0, 1, 2, 3, 4].map(i => ({ date: mon(-7 + i), client: 'Stipple Be Gone', service: i === 2 ? 'Painting' : 'Taping', hours: 8 }));
  app.saveWeek(pin, mon(-7), lastWeek);
  app.submitWeek(pin, mon(-7), lastWeek, mon(-3));
  app.saveWeek(pin, mon(0), [0, 1, 2].map(i => ({ date: mon(i), client: 'Stipple Be Gone', service: 'Taping', hours: 7.5 })));
  app.saveClient(pin, { name: 'Maria Lopez', email: 'maria@example.com', phone: '613-555-0142', address: '12 Elm St, Orléans' });
  // Show the Gmail-drafts version of the flow ("Open Gmail" opens the viewer's own Gmail).
  setSetting(env.notion, 'Gmail drafts', 'On');
  app.saveClient(pin, { name: 'Stipple Be Gone', email: 'billing@example.com' });
  Object.keys(env.g._cache).forEach(k => delete env.g._cache[k]);
})();
try { localStorage.setItem('jmpro:pin', '1234'); } catch (e) {}

// Stand-in for google.script.run: calls the server functions above, a moment later.
window.google = { script: { get run() {
  let ok = () => {}, fail = () => {};
  const api = new Proxy({}, { get: (_, fn) => {
    if (fn === 'withSuccessHandler') return (f) => { ok = f; return api; };
    if (fn === 'withFailureHandler') return (f) => { fail = f; return api; };
    return (...args) => setTimeout(() => {
      try {
        if (typeof env.app[fn] !== 'function' || String(fn).endsWith('_')) throw new Error('no such function: ' + fn);
        const r = env.app[fn](...JSON.parse(JSON.stringify(args)));
        ok(r === undefined ? null : JSON.parse(JSON.stringify(r)));
      } catch (e) { console.error(e); fail(e); }
    }, 150);
  } });
  return api;
} } };
"""

bar = ('<div class="demobar" role="note">Demo with pretend data. Nothing is saved; reload to start over. PIN 1234</div>\n'
       '<style>.demobar{background:var(--sunk);color:var(--muted);font:500 .75rem/1.3 var(--body);text-align:center;'
       'padding:6px max(16px, env(safe-area-inset-left, 0px));}'
       # PDFs and Notion pages don't exist in the demo, so those links are switched off.
       'a[href*="drive.google.com"],a[href*="notion.so"]{pointer-events:none;opacity:.45}</style>\n')

# --- turn the full page into artifact content (the publisher adds doctype/head/body) --
head = page[page.index("<head>") + 6:page.index("</head>")]
body = page[page.index("<body>") + 6:page.index("</body>")]
head = head.replace('<base target="_top">\n', "")
head = re.sub(r'<meta charset="utf-8">\n', "", head)
head = re.sub(r'<meta name="viewport"[^>]*>\n', "", head)
head = head.replace("<title>JM Pro Finishing</title>", "<title>JM Pro Finishing Demo</title>\n"
    '<meta name="claude:search" content="A phone-sized demo of a small contractor\'s business app with pretend data. '
    'Log weekly hours, create invoices, mark them sent and paid, and make estimates. Green gradient header, white cards, '
    'pill tab bar. Nothing is saved; reloading starts over.">')

script = "<script>\n" + fake + "\n" + app_fn + "\n" + demo + "\n</script>\n"
out = ('<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
       '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
       + head + script + '</head>\n<body>\n' + bar + body + '</body>\n</html>\n')
(ROOT / "apps/timesheet/dist/demo.html").write_text(out, encoding="utf-8")
print(f"wrote apps/timesheet/dist/demo.html ({len(out) // 1024} KB)")
