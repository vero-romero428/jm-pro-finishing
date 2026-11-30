# JM Pro Finishing — business tools

Timesheet, invoicing and (soon) estimates for JM Pro Finishing.

- `CLAUDE.md` — everything Claude Code needs to know: the business, rules, brand, how the current app works, open questions.
- `apps/timesheet/` — the Google Apps Script app: `Code.gs` (server) and `src/` (page parts). Build with `python3 scripts/build_timesheet.py`. To put a new version live, follow `docs/upgrade-estimates.md`.
- `tests/` — automated checks against a fake Notion (`node --test tests/server.test.js`) and a local preview (`node tests/harness/serve.js`, PIN 1234).
- `apps/launcher/` — the installable phone wrapper hosted on Netlify (`%%APP_URL%%` in `index.html` is replaced with the Apps Script `/exec` URL before uploading).
- `brand/` — logos and app icon.
- `docs/` — plan (`app-plan.md`), upgrade steps, Notion schema, project history, and the original setup guide.

Secrets (Notion token, PIN, e-Transfer email) live in Apps Script properties and Notion — never in this repo.
