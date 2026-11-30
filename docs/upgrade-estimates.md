# Upgrade: Home, one-off invoices, estimates, payments, weekends

How to put the new version live. About 15 minutes. Do it when the owner isn't in the middle of submitting a week.

## What changes for the owner

- **4 tabs:** Home · Hours · Invoices · Estimates.
- **Home** shows what needs doing: hours not sent yet, who owes money (overdue first), estimates waiting for an answer, and buttons for + New invoice / + New estimate.
- **Hours** works like before. Under Friday there are **+ Add Saturday** and **+ Add Sunday** buttons.
- **Invoices**: Unpaid / Paid / All, grouped by month, filter by client. Tap an invoice to see what's on it, with a Created → Sent → Paid tracker.
  - **Create invoice** on the Hours tab now opens the new invoice (status Created). He checks it, sends the PDF, and taps **Mark as sent**. Then **Got paid** when the money comes in.
  - **Got paid** asks for the amount and date, so deposits and part payments work. It shows what's still owed.
  - **+ New invoice** for his own jobs: client name, address, what work was done, and one price. HST is added. Invoices made from an estimate keep their separate lines.
  - **Got paid** only shows once the invoice is marked as sent.
- **Estimates**: + New estimate (same lines, Painting defaults to $3.75/sq ft), save a draft or make the PDF, then **Yes, accepted** / **No, declined**, then **Make the invoice** from it.
- PDFs still go to Drive + Notion and are emailed to "Email invoices to". (Gmail drafts to clients come next, after the account move.)

## What changes in Notion (only additions, nothing renamed or deleted)

- New databases on the JM Pro Finishing page: **Estimates**, **Line Items**, **Payments**.
- **Invoices** gets new columns: Type, Job address, Notes, Amount paid, Estimate, Sent on. Status now goes **Created → Sent → Part paid → Paid**. Invoices already marked "Unpaid" show as Sent (they were already sent). You can leave the old "Unpaid" option in Notion.
- **Clients** gets a Billing column (Hourly / By the job). Existing clients count as Hourly.
- **Settings** gets new rows: Next estimate #, Estimate valid (days), Estimate terms, Estimate late payment note, Painting price per sq ft. You can change any of these in Notion.
- Old invoices keep working. Ones already marked Paid stay paid.

## Steps

1. **Check the invoice number.** In Notion, open **Settings** and look at **Next invoice #**. It should be **162** (or higher if 162+ already went out).

2. **Build the page.** In Terminal, in the project folder:
   ```bash
   python3 scripts/build_timesheet.py
   ```

3. **Paste the new code** into the Apps Script project "JM Pro Timesheet":
   - Open **Code.gs**, select everything, delete, and paste in all of `apps/timesheet/Code.gs`.
   - Open **Index**, select everything, delete, and paste in all of `apps/timesheet/dist/Index.html`.
   - Press **Save** (the disk icon).

4. **Run the upgrade once.** In the function menu at the top (next to Debug), choose **upgrade**, then press **Run**.
   - If Google asks for permission, allow it. It's the same account.
   - Wait for "Execution completed". The log should say *Upgrade done: Estimates, Line Items and Payments are in Notion.*
   - Running it twice is safe.

5. **Publish:** **Deploy → Manage deployments → pencil icon → Version: New version → Deploy.** The URL stays the same, so his phone icon keeps working.

6. **Check on the phone.** Open the app. You should see the Home tab. Open Invoices and tap the latest invoice to see its lines.

## If something goes wrong

- The app says "choose upgrade in the function menu…" → step 4 didn't run. Run it.
- To go back: **Deploy → Manage deployments → pencil → pick the previous version → Deploy.** The new Notion columns and databases don't bother the old version.

## Testing it yourself first (optional)

The new version runs on this Mac against a pretend Notion, no real data involved:

```bash
node tests/harness/serve.js
```

Then open http://localhost:8787 and use PIN **1234**. Automated checks:

```bash
node --test tests/server.test.js
```
