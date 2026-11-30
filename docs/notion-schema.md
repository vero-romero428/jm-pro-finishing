# Notion schema

All databases live inside the Notion page **JM Pro Finishing**. `setup()` in `apps/timesheet/Code.gs` creates the first four; `upgrade()` adds Estimates, Line Items, Payments and the columns marked *(upgrade)*. The app reads these exact column and setting names. Adding columns or views is safe; renaming or deleting these breaks the app.

## Time Entries
| Column | Type | Notes |
|---|---|---|
| Entry | title | e.g. "Mon Oct 26 · Taping" |
| Date | date | the day worked |
| Week of | date | Monday of that week |
| Client | relation → Clients | |
| Service | select | Flat ceiling, Taping, Painting, Drywall repairs |
| Hours | number | |
| Invoice | relation → Invoices | empty until the week is submitted |

One row per day + client + service. Rows with Hours > 0 and no Invoice are "unsubmitted" (the app opens on the oldest such week).

## Invoices
| Column | Type | Notes |
|---|---|---|
| Invoice | title | "Invoice 158" |
| Number | number | |
| Client | relation → Clients | |
| Week of | date | |
| Issue date / Due date | date | due = issue + Payment terms (days) |
| Hours, Rate | number | rate copied at submit time |
| Subtotal, HST, Total | number (Canadian dollar) | |
| Status | select | Created → Sent → Part paid → Paid. New invoices start as Created; "Mark as sent" sets Sent; payments set Part paid / Paid. Old "Unpaid" rows are read as Sent. |
| Sent on *(upgrade)* | date | when he marked it sent |
| Paid on | date | |
| PDF | files | uploaded via Notion file upload API |
| PDF link | url | Google Drive copy (shareable, opens on phone) |
| Payment | formula | Open / Overdue / Paid |
| Time entries | relation (reverse) | |
| Type *(upgrade)* | select | Weekly hours / One-off / From estimate (blank = Weekly hours if Week of is set) |
| Job address *(upgrade)* | text | one-off / estimate jobs |
| Notes *(upgrade)* | text | printed in the PDF Notes |
| Amount paid *(upgrade)* | number (Canadian dollar) | sum of Payments; an old invoice marked Paid with no payments counts as fully paid |
| Estimate *(upgrade)* | relation → Estimates | |
| Line items, Payments *(upgrade)* | relation (reverse) | |

Week of is only set on weekly hours invoices.

## Clients
Name (title), Email, Phone, Address, Notes, **Billing** *(upgrade)*: Hourly / By the job (blank = Hourly; only Hourly clients show on the Hours tab), plus reverse relations Invoices, Time entries, Estimates.

## Estimates *(upgrade)*
| Column | Type | Notes |
|---|---|---|
| Estimate | title | "Estimate E-001" |
| Number | number | shown as E-001 |
| Client | relation → Clients | |
| Job address, Notes | text | |
| Issue date, Valid until | date | valid = issue + "Estimate valid (days)" |
| Status | select | Draft / Sent / Accepted / Declined |
| Subtotal, HST, Total | number (Canadian dollar) | HST included in total; no HST number on estimates |
| Late terms | checkbox | prints "Estimate late payment note" (on by default for new clients) |
| PDF, PDF link | files, url | |
| Invoices | relation (reverse of Invoices → Estimate) | |

## Line Items *(upgrade)*
One row per line on an invoice or estimate.

| Column | Type | Notes |
|---|---|---|
| Line | title | description (or service) |
| Service | select | |
| Qty | number | 1 for Flat |
| Unit | select | Flat / Hours / Sq ft / Each |
| Unit price, Amount | number (Canadian dollar) | |
| Order | number | position on the document |
| Invoice / Estimate | relation | one of the two |

## Payments *(upgrade)*
| Column | Type | Notes |
|---|---|---|
| Payment | title | "Invoice 162 · $500.00" |
| Amount | number (Canadian dollar) | |
| Date | date | |
| Method | select | e-Transfer / Cheque / Cash / Other |
| Invoice | relation → Invoices | |

## Settings
Rows of **Setting** (title) / **Value** (text):

| Setting | Example |
|---|---|
| Business name | JM Pro Finishing |
| Address | Business street address / city (kept in Notion only) |
| Hourly rate | 35 |
| HST % | 13 |
| HST number | (kept in Notion only) |
| Next invoice # | 162 (the app keeps this updated: next number = highest invoice in Notion + 1; this is only the lowest it can be) |
| Payment terms (days) | 30 |
| How to pay | e-Transfer details (kept in Notion only) |
| Late payment note | blank (interest terms go in estimates) |
| Services | Flat ceiling, Taping, Painting, Drywall repairs |
| Email invoices to | the owner's email (+ Veronica's) |
| App PIN | 4 digits |
| Next estimate # *(upgrade)* | 1 |
| Estimate valid (days) *(upgrade)* | 30 |
| Estimate terms *(upgrade)* | Prices include labour and materials. A deposit is due to start the job; the amount and payment schedule are as agreed. |
| Estimate late payment note *(upgrade)* | Overdue balances are charged interest at 1.5% per month (18% per year). |
| Painting price per sq ft *(upgrade)* | 3.75 |

## Gmail drafts (added by `upgrade()`, Nov 30, 2026)

- Invoices and Estimates get a **Gmail draft** column (text): the Gmail draft id and thread id, so the app can replace the draft and notice when it was sent.
- New Settings rows: **Gmail drafts** (Off/On), **E-transfer email**, **Email signature** (his first name), and the templates **Email: weekly invoice subject/message**, **Email: job invoice subject/message**, **Email: estimate subject/message**. In the templates, `{client}`, `{number}`, `{week}`, `{etransfer}` and `{first_name}` are filled in.
