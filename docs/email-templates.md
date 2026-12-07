# Client email templates (approved Nov 30, 2026)

The app will create these as **Gmail drafts in his Gmail**, with the PDF attached. He reads them and taps Send.
They will be stored in Notion Settings so the wording can change without code. `{…}` is filled in by the app:

- `{client}`: client name (Clients database)
- `{number}`: invoice number
- `{week}`: Monday of the week, e.g. Nov 23
- `{dates}`: Monday to Friday, e.g. Nov 30 – Dec 4
- `{etransfer}`: the e-transfer email (Notion Settings "How to pay")
- `{first_name}`: his first name (a new Notion Setting, "Email signature")

The **To** address is the client's email from the Clients database. The new-invoice form needs an Email field for one-off clients.

## Weekly invoice (hourly client)
**Subject:** Invoice #{number} for the week of {week}

Hi {client},

Here's the invoice for the week of {dates}.

Please send an e-transfer to {etransfer}.

Thanks,
{first_name}

## Job invoice (one-off)
**Subject:** Your invoice from JM Pro Finishing

Hi {client},

Here's the invoice for the job. You can send me an e-transfer to {etransfer}.

If you have any questions, feel free to reply to this email.

Thanks,
{first_name}

## Estimate
**Subject:** Your estimate from JM Pro Finishing

Hi {client},

Thank you for the opportunity to come take a look at the job. Here's the estimate for the project.

If you have any questions or want to go over any part of it, just let me know. I'm happy to walk you through it or make changes.

Looking forward to working with you,
{first_name}

## Later: friendly reminder (overdue invoice, when he taps "Send reminder")
**Subject:** Quick reminder about your invoice

Hi {client},

Just checking in on the invoice for the job. I've attached it again in case it got buried. Whenever you get a chance, you can send an e-transfer to {etransfer}.

Thanks,
{first_name}

## Later: thank-you (job invoice marked paid)
**Subject:** Thank you!

Hi {client},

Got your payment, thank you. It was great working with you. If you ever need anything else done, you know where to find me.

Thanks again,
{first_name}
