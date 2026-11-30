# Moving the app to his Google account (and going live)

Why: Gmail drafts can only be made in the Gmail of the account the app runs as. After this, the app runs as **his** Google account, invoice emails wait in **his** Gmail drafts, and PDFs still go to **your** Google Drive folder (shared with him).

Notion doesn't change: same databases, same data, same Notion connection.

About 30–40 minutes. Do it on a computer, signed in to **his** Google account (a private/incognito window works well, so you don't mix up accounts). Pick a time when he isn't sending an invoice.

## Before you start (in your account)

1. **Copy the script properties.** In the current Apps Script project "JM Pro Timesheet" (your account): ⚙️ **Project Settings** → **Script properties**. Copy every name and value into a note: `NOTION_TOKEN`, `NOTION_PAGE`, `DS_SETTINGS`, `DS_CLIENTS`, `DS_INVOICES`, `DS_TIME`, `DS_ESTIMATES`, `DS_LINES`, `DS_PAYMENTS`, `SCHEMA`, `FOLDER_ID`. (If some DS_ ones are missing, the upgrade hasn't been run yet. That's fine.) Keep the note private and delete it when you're done: the token opens your Notion page.
2. **Share the PDF folder with him.** In your Google Drive, right-click **JM Pro Finishing - Invoices** → **Share** → add his Gmail → **Editor** → Send.

## In his account

3. **Make the project.** Go to script.google.com → **New project**. Name it **JM Pro Finishing**.
4. **Paste the code.**
   - In this project folder, run `python3 scripts/build_timesheet.py` first.
   - Replace everything in **Code.gs** with all of `apps/timesheet/Code.gs`.
   - **+** next to Files → **HTML** → name it **Index** → replace everything with all of `apps/timesheet/dist/Index.html`.
   - Save (disk icon).
5. **Add the script properties.** ⚙️ **Project Settings** → **Script properties** → add each one from step 1, same names and values.
6. **Run the upgrade once.** In the function menu next to Debug, pick **upgrade** → **Run**. Google asks for permission: allow it (Notion, Drive, Gmail, sending email). The log should end with *Upgrade done*. Running it twice is safe.
7. **Fill in the new settings in Notion** (Settings database, these rows are new):
   - **E-transfer email**: the address clients send e-transfers to.
   - **Email signature**: his first name.
   - **Gmail drafts**: change `Off` to `On`.
   - Optional: **Email invoices to**: clear it if he no longer wants a copy of each PDF by email.
   - The email wording is in the rows starting with **Email:** (weekly invoice, job invoice, estimate). Edit them there anytime. `{client}`, `{number}`, `{week}`, `{etransfer}` and `{first_name}` are filled in.
8. **Check client emails.** In the Clients database, make sure **Stipple Be Gone** has an Email. New one-off clients get theirs from the "Client email" field on the new-invoice form.
9. **Publish it.** **Deploy** → **New deployment** → ⚙️ type **Web app** → Execute as **Me** (his account) → Who has access **Anyone** → **Deploy**. Copy the **Web app URL** (ends in `/exec`).

## Point his phone icon at the new app

10. Open `docs/setup-guide.html` in a browser, go to the phone app step, paste the new Web app URL, and download the launcher. Deploy it to the same Netlify project as before (drag the folder onto **Deploys**). His installed icon keeps working, now opening the new app. (Later this moves to his own domain; see `docs/app-plan.md`.)

## Test it

11. On his phone, open the app (PIN as before). Make the next real invoice, or change and resubmit the current week's hours. Then:
    - Open Gmail → **Drafts**: the email is there, addressed to the client, with the PDF attached and the new wording.
    - Send it. Back in the app, the invoice shows **Sent** with today's date.
    - The PDF is in your shared Drive folder.

## If something goes wrong

- Nothing is lost: all data is in Notion. Your old project still works; open your old phone link or redeploy the old launcher URL to go back.
- No draft appeared: check **Gmail drafts** is `On` in Notion (changes can take up to 10 minutes to be picked up), and that step 6 asked for Gmail permission.
- Once everything has worked for a week or two, archive the old project in your account (**Deploy → Manage deployments → Archive**).
