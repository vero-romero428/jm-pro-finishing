# All-in-one app plan (draft, Nov 26 2026)

Decided so far by Veronica. Open items are at the bottom.

## Three ways the owner gets paid

A week can mix any of these.

### 1. Hourly work (Stipple Be Gone)
1. **Hours tab:** log hours Mon–Fri (works as today).
2. **End of week:** tap *Send invoice*. The app builds the invoice and puts it in his Gmail as a draft, addressed to the client with the PDF attached. He checks it and taps Send in Gmail.
3. **When the money arrives:** tap *Got paid* on the invoice and pick the date.

### 2. His own job, no estimate
1. **Invoices tab → + New invoice.**
2. Pick or add the client (name, email, job address).
3. Add lines: service + short description + either a flat price or qty × price (e.g. "Flat ceiling – living room, $1,200").
4. Tap *Make invoice*. It lands in his Gmail drafts to check and send.
5. *Got paid* when it comes in.

### 3. His own job, with an estimate
1. **Estimates tab → + New estimate.** Same line format. Later, the estimating tool fills the lines (e.g. sq ft × $3.75).
2. Tap *Make estimate*. It lands in his Gmail drafts to check and send.
3. Mark *Accepted* or *Declined*.
4. From an accepted estimate, tap *Make invoice*. The lines are copied and can be adjusted before sending.

**Deposits:** one invoice for the whole job, no separate deposit invoice. The owner agrees the deposit amount and payment dates with the client himself, by text or email. Because a client may pay in parts, *Got paid* records an amount + date, and the invoice shows what's been paid and what's still owed. It turns Paid when the balance reaches $0.

**Estimate payment terms** still mention a deposit, for consistency, without fixing a percentage: e.g. "Deposit to start the job; amount and payment schedule as agreed."

**HST:** estimates show 13% HST in the total, like invoices. The HST number stays on invoices only.

The Hours tab is for hourly clients. Own jobs are billed by price, not hours.

## Screens
- **Home** (suggested): what needs doing now. This week's hours to send, invoices waiting for payment (overdue first), estimates waiting for an answer.
- **Hours**: as today, plus a small *+ Add Saturday* / *+ Add Sunday* button under Friday for the rare weekend day. Once a weekend day has hours, it shows like any other day for that week. (Today the app only knows Mon–Fri, and saving a week deletes any weekend rows added in Notion by hand, so this is a fix as well as a feature.)
- **Invoices**: Unpaid / Paid / All, grouped by month, filter by client, tap one to see its lines, PDF, *Open in Gmail* / sent status, *Got paid*. *+ New invoice* button.
- **Estimates**: same layout. *+ New estimate*.
- Later: **Receipts**, then the in-house **estimating tool**.

## Shared building block: line items
Invoices and estimates both hold lines: service, description, qty, unit (hrs / sq ft / each / flat), unit price, amount. One PDF design, one invoice number series (next #162), estimates get their own series (E-001…).

Notion changes. These only add things and rename nothing:
- Invoices: + Type (Weekly hours / One-off / From estimate), + Estimate relation, + Sent to / Sent on, + Amount paid / Balance. Status gets "Part paid". Week of becomes optional.
- New **Payments** database (amount, date, method, invoice) so each deposit or part payment is its own row. Amount paid on the invoice is a rollup of these.
- New **Line Items** database (relation to Invoice or Estimate).
- New **Estimates** database: number, client, job address, date, valid until, status (Draft / Sent / Accepted / Declined), totals, deposit, PDF, invoices.

## Sending: Gmail drafts he reviews first
Today: the script runs as Veronica, PDFs go to her Drive, and the email comes from her address to the owner, who then has to download and re-attach it.

Plan:
1. In the app he taps **Make invoice** (or **Send invoice** on the Hours tab, or the estimate equivalent).
2. The app creates a **Gmail draft in the owner's Gmail**: To = the client's email (from Clients), subject "Invoice #162 from JM Pro Finishing", a short ready-written message, PDF attached.
3. The app shows **Open in Gmail**. He opens Drafts, checks the PDF, edits the message if he wants, and taps **Send** himself. Nothing goes to a client without him pressing Send.
4. Next time the app opens, it checks Gmail: if the draft was sent, the invoice is marked **Sent** with the date. Until then it shows **Draft – not sent yet**.
5. Changed hours or lines → the app replaces the old draft (or, if already sent, makes a new draft marked "Updated").

**Requirement:** Apps Script can only create drafts in the Google account the app *runs as*. So the app (script + PDF folder) has to move to the Gmail account the owner uses on his phone, either:
- his own existing Gmail (simplest for him, and clients reply to the address he's paid at), or
- a new JM Pro Gmail that he adds to the Gmail app on his phone.
Veronica keeps edit access by having the project shared with her. Deploys are done while signed in as that account. The first run asks for Gmail permission once.

Extra: a **Text a link** option (opens Messages with the PDF link) for clients who prefer texts.

## Build order
Status Nov 26: steps 2 (minus Gmail), 3, 4 and 5 are built and tested locally, not deployed (see `docs/upgrade-estimates.md`). Step 1: test harness done; git and clasp wait for the account move.

1. Setup work: git, test harness with fake Notion, clasp deploy, split the HTML into parts.
2. Invoices cleanup (filters, detail view, *Got paid* with amount + date, text written for the owner, speed) + weekend days on Hours + **Gmail drafts** (needs the account move first).
3. One-off invoices (line items).
4. Estimates + *Make invoice*.
5. Home screen.
6. Later: receipts, estimating tool.

## Open items
- Which Gmail does the app move to: the owner's own Gmail or a new JM Pro Gmail?
- Platform for this round: stay on Apps Script (recommended; Gmail drafts work well from Apps Script).

## Where things stand (Nov 30, 2026)

Built and tested locally, **not live yet**: Hours and Invoices redesign, one-off invoices, Created → Sent → Paid, payments, numbering from Notion. Live is still the older version.

Today the pieces live in Veronica's accounts:
- **App code** runs as Veronica's Google account (Apps Script).
- **PDF copies** go to a Google Drive folder in that account, and every PDF is also attached to its invoice row in Notion.
- **Phone icon** is a small Netlify site on a custom domain on Veronica's website.

### What's left, in order
1. **Pick the Google account the app runs as** (the owner's Gmail, or a new business Google account). Gmail drafts can only be made in that account's Gmail.
2. **Move the app there and go live**: copy the script, run setup/upgrade against the same Notion, deploy, set up `clasp` so code goes from GitHub to Apps Script without copy-paste.
3. **Gmail drafts**: when an invoice PDF is made, create a draft in his Gmail addressed to the client, with the PDF attached and text from templates kept in Notion Settings (subject and body, with the invoice number, client, total and due date filled in). He checks it and taps Send. The app can then mark the invoice Sent by itself. Needs a client email field on the new-invoice form.
4. **Move the phone icon to his domain** (e.g. `app.` on his domain, on Cloudflare Pages), and keep the old address redirecting so his installed icon keeps working.
5. **Marketing site to Cloudflare Pages** (free for business use; Vercel's free plan is non-commercial only).
6. **Redesign the remaining tabs**: Home, Estimates.
7. Later: expenses and receipts (gas, materials), estimating tool, job photos.

### Where invoice PDFs can live
- **Notion** (already happening): each PDF is attached to its invoice row. This is the record to use for taxes.
- **Google Drive of the account the app runs as**: built in, free, nothing extra to set up. After the move this would be his Drive.
- **The shared Dropbox**: possible through Dropbox's API with an access token stored in the script. Works, but it's one more connection to keep alive, and the files sit in Veronica's account.

**Decision (Nov 30, 2026):** PDFs stay in Veronica's paid Google Drive. After the app moves to his Google account, Veronica shares the "JM Pro Finishing - Invoices" folder with his account (Editor), and the app saves into that shared folder. Both see the same folder. (Files in a shared My Drive folder count against the storage of whoever creates them, so his free 15 GB; a year of PDFs is a few MB.)

**Client email templates** (Gmail drafts): drafted in the visual copy editor, screens 9–12: weekly invoice, job invoice, estimate, and later an overdue reminder and a payment thank-you. They'll live in Notion Settings so they can be changed without code.
