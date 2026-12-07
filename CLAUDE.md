# JM Pro Finishing — business tools

Internal tools for **JM Pro Finishing**, a one-person construction business in Orléans (Ottawa, Ontario) run by its owner. Services: stipple removal / flat ceilings, taping, drywall repairs, interior painting. Estimates are always free.

Veronica (a product designer / design-ops lead) builds and maintains these tools. The owner is the day-to-day user, on a **Google Pixel (Android, Chrome)**. Write UI copy for him: plain, short, big tap targets, usable with dusty hands on a job site.

## Goal of this repo

Grow the existing timesheet + invoicing app into one app for running the business: hours, invoices, estimates, clients, getting paid, and later things like expenses and job photos. The architecture for that bigger app is **not decided yet** — see "Open questions" before building anything large.

## What exists today (live)

| Piece | Where it runs | Source |
|---|---|---|
| Business app (Home, Hours, Invoices, Estimates tabs) | Google Apps Script web app, "Execute as me / Anyone", PIN-gated | `apps/timesheet/Code.gs` (server), `apps/timesheet/src/` (page: `index.html`, `styles.css`, `js/*.js`) |
| Data | Notion page "JM Pro Finishing" → databases Time Entries, Invoices, Clients, Settings, Estimates, Line Items, Payments | schema in `docs/notion-schema.md` |
| Invoice & estimate PDFs | Built in the browser with jsPDF, attached in Notion, copied to Google Drive folder "JM Pro Finishing - Invoices", emailed to "Email invoices to" | `src/js/02-pdf.js`, `attachPdf()` in Code.gs |
| Installable phone app | Static launcher (iframe → Apps Script URL, manifest, service worker) on Netlify project `jmprofinishing`, a custom domain on Veronica's website for now (CNAME at DreamHost; will move to his own domain) | `apps/launcher/` |

Cost today: $0 (replaced Harvest at $20/month). Keeping it free or near-free matters.

> **Status (Dec 7, 2026):** live. The app (Home/Hours/Invoices/Estimates, Gmail drafts) runs as an Apps Script web app in **his own Google account** (project "JM Pro Finishing"), deployed Dec 1, 2026 following `docs/move-to-his-account.md`. To update it: paste `Code.gs` and/or `dist/Index.html` into his project (copy with `LANG=en_US.UTF-8 pbcopy < file`, or emoji and dashes get scrambled), then **Deploy → Manage deployments → pencil → New version**. The phone icon (Netlify launcher) points at his deployment; the built launcher folder is `apps/launcher/build/` (not in git, it holds the live URL). Veronica's old project is a backup until archived. `apps/timesheet/Index.src.html` is obsolete.

### How a week works
The owner logs hours Mon–Fri, plus Saturday/Sunday via "+ Add Saturday/Sunday" (job and hours; extra job lines per day allowed). Edits autosave to Notion Time Entries. The Hours tab is **one client per week**: Stipple Be Gone, the hourly client (decided Nov 27, 2026; no split weeks). Work for any other client goes on a one-off invoice. At the end of the week he taps **Create invoice** → one invoice, numbered from Settings "Next invoice #", entries linked to it, PDF attached + emailed, status **Created**. The app opens that invoice; he checks it, sends it, taps **Mark as sent** (status Sent), then **Got paid** (Part paid / Paid). The Hours tab stays on the week, locked, showing the invoice card. Sent weeks are locked; **Change hours** + resubmit keeps the same invoice number and replaces the PDF.

### Gmail drafts (built Nov 30, 2026; switched on after the move)
Decided: the app moves to **his own Gmail** account. When a PDF is made, `attachPdf` → `makeDraft_` creates a Gmail draft to the client (email from Clients) with the PDF attached, using templates in Notion Settings ("Email: …" rows; `{client} {number} {week} {etransfer} {first_name}`; approved wording in `docs/email-templates.md`). The draft id + thread id are stored on the invoice ("Gmail draft"); `syncSent_` marks a Created invoice Sent (with the send date) once the thread has a sent message. Off until Settings "Gmail drafts" = On. PDFs stay in Veronica's Drive folder, shared with his account. Move steps: `docs/move-to-his-account.md`.

### Build & deploy (timesheet)
- `python3 scripts/build_timesheet.py` → `apps/timesheet/dist/Index.html` (joins `src/index.html` + `styles.css` + `js/*.js` in name order, inlines logos; Apps Script needs one HTML file). The JS parts share one scope.
- Tests: `node --test tests/server.test.js` runs Code.gs against a fake Notion + fake Apps Script services (`tests/harness/fake-gas.js`), including an upgrade from the live code. `node tests/harness/serve.js` → http://localhost:8787 (PIN 1234) serves the built page against the fake, for clicking through. The desktop preview launcher couldn't start it from this folder (curly apostrophe in the path?), so run it from a terminal.
- Phone demo with pretend data: `python3 scripts/build_demo.py` → `apps/timesheet/dist/demo.html` (runs Code.gs + the fake Notion in the browser; nothing saved). Published as a private Claude artifact: https://claude.ai/artifact/1gNPehvgHtdPYZf9PS36aA — republish after UI changes.
- Paste `Code.gs` and `dist/Index.html` into his Apps Script project "JM Pro Finishing" (or set up `clasp` — not done yet).
- Then **Deploy → Manage deployments → pencil → New version → Deploy** so the URL stays the same.
- Script properties: `NOTION_TOKEN`, `NOTION_PAGE` (set by Veronica); `DS_SETTINGS`, `DS_CLIENTS`, `DS_INVOICES`, `DS_TIME`, `FOLDER_ID` (set by `setup()`); `DS_ESTIMATES`, `DS_LINES`, `DS_PAYMENTS`, `SCHEMA` (set by `upgrade()`). Never commit the token.
- One-time functions: `setup()` (creates databases; idempotent; calls `upgrade()`), `upgrade()` (adds estimates/line items/payments + new columns/settings; only adds, idempotent), `clearOldInvoices()` (destructive — trashes all invoices + billed entries + PDFs, resets numbering to 162; do not run again without Veronica asking).

### Notion API notes
- Uses `Notion-Version: 2026-03-11` (data sources model). Query: `POST /v1/data_sources/{id}/query`. Create page parent: `{type: "data_source_id", data_source_id}`. Trash: `{in_trash: true}` (not `archived`). Files: `/v1/file_uploads` then `/send` (multipart field `file`).
- Rate limit ~3 req/s; `notion_()` retries on 429/5xx. Settings are cached in CacheService for 10 min (fresh read on app open and when numbering).
- Renaming Notion columns or Setting names the app reads will break it.

## Business rules (from Veronica)

**Invoices**
- Hourly rate $35 (Settings). HST 13% (Ontario), HST number (kept in Notion Settings) shown in the invoice Notes.
- Net 30: show issue date + due date at top; no "Terms" row, no repeated Net 30 wording.
- Lines grouped **by service**, not by day; no person's name on lines.
- From block: logo (white-background version) → "JM Pro Finishing" → business address (kept in Notion Settings). Address appears once (not in the footer).
- Footer: "Thank you for choosing JM Pro Finishing."
- Payment: Interac e-Transfer to the owner's email (value lives in Notion Settings "How to pay"; keep personal emails out of the repo).
- No late-interest line on invoices. Interest terms go in estimates for new clients instead (Canada's criminal interest limit is 35%/yr; 1.5%/month = 18%/yr was the softer wording discussed).
- Invoice numbering restarted at **#158** (Oct 31, 2026); next number set to **#162** (Nov 26, 2026). Since Nov 30, 2026 the app numbers invoices (and estimates) from Notion itself: one more than the highest Number in the Invoices database. Settings "Next invoice #" is only a floor (to start at a number or skip ahead); the app keeps it updated, nobody edits it by hand.
- Payments: "Got paid" assumes paid in full; "Part payment" is a dropdown option for deposits. How they paid (Method) is optional and not asked. Every payment is a row in the Payments database (amount + date), which is what tax totals come from.
- Visual: no heavy filled blocks for table header or total; larger, darker text with navy rules instead.

**Estimates** (not built yet — likely next)
- Prices include labour and materials.
- Painting: $3.75 / sq ft, walls only; trim, doors and ceilings priced separately.
- Payment terms: the estimate mentions a deposit (no fixed %), e.g. "Deposit to start the job; amount and payment schedule as agreed." The actual amount and dates are agreed with the client directly (text/email). No separate deposit invoice: one invoice for the whole job, and part payments are recorded against it.
- Totals include 13% HST (same as invoices). Minimal, styled like the invoice; no signature line; HST number only on invoices, not estimates.
- Include late-payment interest terms for new clients.

**Clients**
- Main client: **Stipple Be Gone** (hourly). Default client in the app.
- Services list: Flat ceiling, Taping, Painting, Drywall repairs (Settings → Services).

## Brand

- Logo files in `brand/` (horizontal on navy, horizontal on white, app icon). Wordmark "JM PRO / FINISHING" in a wide geometric sans.
- Colours: navy `#0e3440`, green `#33b468`, bright green `#35eb7d`, white. Light UI background `#eef3f3`.
- UI type (Nov 27, 2026 redesign): Inter for text and buttons; Archivo at normal width only for screen titles and big numbers. No stretched uppercase headings.
- Look: navy-to-green gradient header with a soft lime glow, white cards on `#f3f6f5`, main buttons in a green-to-lime gradient, floating pill tab bar with icons. Design mockups live in `design/concepts/` (v4 is the chosen Hours layout). Job icons are placeholders (coloured letter tiles) until custom ones are drawn.
- Support light and dark mode via CSS tokens.

## Working conventions

- Veronica is a designer, not a developer: explain steps in plain language, say where to click, and give her copy-paste-ready output. Ask before anything destructive to real data (Notion, Drive).
- Test changes before handing them over. The previous build was tested in headless Chromium against stand-in Notion and Apps Script services (not included in this repo — rebuilding a small test harness is a good early task).
- Keep data in Notion unless Veronica decides otherwise.

## Open questions for the "all-in-one" app

Current plan, workflows and decisions: `docs/app-plan.md` (read it before building).

1. **Platform**: keep Apps Script + Notion (free, already live, but Apps Script UI runs inside a Google iframe and has quirks — e.g. "Service unavailable" when the browser is signed into several Google accounts), or move to a real web app (e.g. a framework app on Netlify/Vercel/Cloudflare with serverless functions calling Notion), which allows proper PWA, offline support and no Google banner?
2. **Data**: Notion stays the system of record? (Veronica chose Notion "to do more with the data".)
3. **Scope & order**: estimates → clients/jobs → payments/reminders → expenses/receipts → job photos for the Facebook page?
4. **Users**: still just the owner + Veronica, PIN login, or real accounts?
5. **Migration**: keep his installed icon working when the app moves from Veronica's custom domain to his own (planned).
