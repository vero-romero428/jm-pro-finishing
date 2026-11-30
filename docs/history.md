# How we got here (Oct–Nov 2026)

Built in Claude (Cowork) with Veronica. Each step was a decision she made; keep them unless she changes her mind.

1. **Claude artifact prototype** — weekly timesheet (client, service, hours per day, Mon–Fri) with Stipple Be Gone as default client. Quick-hour chips removed; +/− half-hour stepper kept.
2. **Branded PDF invoice** — modelled on her invoice #153 ($35/h, 13% HST, Net 30), JM Pro logo/colours, address under the company name, "Thank you for choosing JM Pro Finishing." Later simplified: grouped by service, no name on lines, no repeated Net 30 text, lighter table/total styling, HST number in Notes.
3. **Late-interest line** — first requested at 50%; flagged as over Canada's 35%/yr criminal interest limit; softened, then removed from invoices entirely. Goes in estimates for new clients instead.
4. **Off Claude, onto Google** — to avoid depending on a paid account: Apps Script web app + Google Sheet + Drive PDFs.
5. **Sheets → Notion** — Veronica wanted to do more with the data. Four linked Notion databases; PDFs attached in Notion and copied to Drive (Notion file links expire and need workspace access).
6. **Installable phone app** — Pixel/Chrome. Static launcher on Netlify (free) wrapping the Apps Script URL, JM Pro icon, offline "no signal" screen. Custom domain on Veronica's website via DreamHost CNAME → `jmprofinishing.netlify.app`. Gotchas hit: CNAME must be the full `*.netlify.app` name; Netlify projects are private by default (switched to public); Apps Script shows "Service unavailable" inside the frame when the browser is signed into multiple Google accounts (works in Incognito / on his phone).
7. **Oct 31 update** — Hours and Invoices tabs (sent invoices move to Invoices; Hours advances to next week); `clearOldInvoices()` cleanup; numbering restarts at #158.

The step-by-step setup guide Veronica followed is in `docs/setup-guide.html` (open it in a browser).
