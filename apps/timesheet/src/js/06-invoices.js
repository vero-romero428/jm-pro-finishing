// Invoices tab: list (filters, by month), one invoice (lines, payments), and the new/change form.

let invView = { name: "list" };          // list | detail {id} | edit {draft, key}
let invFilter = lsGet("jmpro:invFilter") || "unpaid";
let invDetail = null;                    // { invoice, lines, payments, estimate } for the open invoice
let invMsg = "";                         // green banner after making/changing an invoice
let pay = null;                          // open "Got paid" form: { amount, date, method }
let unpayConfirm = false;
let invBusy = false;

function renderInvoices() {
  const box = $("tab-invoices");
  box.innerHTML = "";
  if (invView.name === "detail") renderInvoiceDetail(box);
  else if (invView.name === "edit") (invView.simple ? renderSimpleEditor : renderInvoiceEditor)(box);
  else renderInvoiceList(box);
}
// Gradient header + the rounded sheet the screen sits on. Returns the sheet.
function screen(box, head) { box.append(hero(head)); const sh = el("div", { class: "sheet" }); box.append(sh); return sh; }
const backToList = () => { invView = { name: "list" }; invMsg = ""; renderInvoices(); toTop(); };

// ---------- shared bits ----------
// Created → Sent → Paid (Part paid in between when he gets a deposit).
function isSent(i) { return i.status !== "Created"; }
function statusPill(i) {
  if (i.balance <= 0.004) return el("span", { class: "pill paid" }, "Paid" + (i.paidOn ? " " + fmtShort(fromIso(i.paidOn)) : ""));
  if (i.amountPaid > 0) return el("span", { class: "pill part" + (isLate(i) ? " late" : "") }, money(i.balance) + " left");
  if (!isSent(i)) return el("span", { class: "pill created" }, "Created");
  if (isLate(i)) return el("span", { class: "pill late" }, "Overdue");
  return el("span", { class: "pill sent" }, "Sent" + (i.due ? " · due " + fmtShort(fromIso(i.due)) : ""));
}
// Three steps across the top of an invoice: Created, Sent, Paid.
function statusTrack(i) {
  const paid = i.balance <= 0.004, part = !paid && i.amountPaid > 0;
  const steps = [
    { label: "Created", on: true, when: i.issued },
    { label: "Sent", on: isSent(i), when: i.sentOn },
    { label: part ? "Part paid" : "Paid", on: paid || part, when: paid ? i.paidOn : "" }
  ];
  const cur = steps.filter(x => x.on).length - 1;
  return el("ol", { class: "track", "aria-label": "Invoice status" }, steps.map((x, n) =>
    el("li", { class: (x.on ? "on" : "") + (n === cur ? " cur" : ""), "aria-current": n === cur ? "step" : false },
      el("span", { class: "dot", "aria-hidden": "true" }, x.on ? "✓" : ""),
      el("b", {}, x.label), el("small", {}, x.when ? fmtShort(fromIso(x.when)) : "\u00a0"))));
}
function invoiceSub(i) {
  if (i.type === "Weekly hours") return ["Week of " + fmtShort(fromIso(i.weekOf)), i.hours ? fmtHrs(i.hours) + " hrs" : ""].filter(Boolean).join(" · ");
  return i.jobAddress || (i.type === "From estimate" ? "From an estimate" : "Job") ;
}
function invoiceRow(i) {
  return el("button", { type: "button", class: "item rowbtn", onclick: () => openInvoice(i.id) },
    el("span", { class: "rowtop" }, el("span", { class: "no" }, "#" + i.number + " · " + i.client), el("span", { class: "amt" }, money(i.total))),
    el("span", { class: "rowbot" }, el("span", { class: "sub" }, invoiceSub(i)), statusPill(i)));
}

// ---------- list ----------
function renderInvoiceList(box) {
  const due = owing(), owed = cents(due.reduce((a, i) => a + i.balance, 0)), late = due.filter(isLate).length;
  const sh = screen(box, { eyebrow: "Invoices", title: due.length ? money(owed) : "All paid up",
    sub: due.length ? "Owed to you" + (late ? " · " + late + " overdue" : "") : "Nothing waiting to be paid" });
  sh.append(el("button", { type: "button", class: "btn go wide", onclick: () => openInvoiceEditor() }, "+ New invoice"));

  sh.append(seg([
    { v: "unpaid", label: "Unpaid" + (due.length ? " (" + due.length + ")" : "") },
    { v: "paid", label: "Paid" },
    { v: "all", label: "All" }
  ], invFilter, (v) => { invFilter = v; lsSet("jmpro:invFilter", v); renderInvoices(); }, "Show invoices"));

  let list = invoices.slice();
  if (invFilter === "unpaid") list = list.filter(i => i.balance > 0.004);
  if (invFilter === "paid") list = list.filter(i => i.balance <= 0.004);
  list.sort((a, b) => b.number - a.number);

  if (!invoices.length) { sh.append(el("p", { class: "empty card" }, "No invoices yet. Create one from the Hours tab, or tap + New invoice for a job.")); return; }
  if (!list.length) { sh.append(el("p", { class: "empty card" }, invFilter === "unpaid" ? "Nothing waiting to be paid." : "No invoices here.")); return; }
  // Grouped by the month it was issued.
  const monthOf = (x) => x.issued ? fmtMonth(fromIso(x.issued)) : "No date";
  let cur = null, card = null;
  list.forEach(i => {
    const m = monthOf(i);
    if (m !== cur) {
      cur = m;
      const inMonth = list.filter(x => monthOf(x) === m);
      sh.append(el("div", { class: "grouplabel" }, el("span", {}, m), el("span", {}, money(cents(inMonth.reduce((a, x) => a + x.total, 0))))));
      card = el("div", { class: "rowcard" }); sh.append(card);
    }
    card.append(invoiceRow(i));
  });
}

async function openInvoice(id, msg, openPay) {
  if (tab === "hours") await flush();
  invView = { name: "detail", id };
  invDetail = null; pay = null; unpayConfirm = false; invMsg = msg || "";
  if (tab !== "invoices") showTab("invoices"); else { renderInvoices(); toTop(); }
  try {
    const d = await run("getInvoice", pin, id);
    if (invView.name !== "detail" || invView.id !== id) return;
    invDetail = d; upsert(invoices, d.invoice); renderBadges();
    if (openPay && d.invoice.balance > 0.004) pay = { full: true, amount: "", date: iso(new Date()) };
    renderInvoices();
  } catch (e) { showNotice(errText(e)); }
}

function renderInvoiceDetail(outer) {
  const inv = invDetail ? invDetail.invoice : invoiceById(invView.id);
  const box = screen(outer, { back: { label: "Invoices", onclick: backToList },
    title: inv ? "Invoice #" + inv.number : "Invoice", sub: inv ? [inv.client, money(inv.total)].filter(Boolean).join(" · ") : "" });
  if (!inv) { box.append(el("div", { class: "notice" }, "Loading…")); return; }
  if (invMsg) box.append(el("div", { class: "banner done" }, el("b", {}, invMsg)));
  box.append(statusTrack(inv));
  // Next step: send the Gmail draft (or send it another way and mark it), then get paid.
  if (!isSent(inv) && inv.balance > 0.004 && hasDraft(inv)) {
    const c = clientInfo(inv.client);
    box.append(el("section", { class: "panel nextstep" },
      el("p", { class: "hint" }, "Your email to " + (inv.client || "the client") + " is in Gmail drafts with the PDF attached. Check it and tap Send. This page updates to Sent on its own."),
      c && c.email ? null : el("p", { class: "msg warn" }, "There's no email for " + (inv.client || "this client") + " in Notion yet, so add it in the draft's To line."),
      el("a", { class: "btn go wide", href: GMAIL_DRAFTS, target: "_blank", rel: "noopener" }, "Open Gmail"),
      el("button", { type: "button", class: "btn soft wide", disabled: invBusy, onclick: () => payAction("markSent", inv.id, iso(new Date())) }, invBusy ? "Saving…" : "Sent it another way? Mark as sent")));
  } else if (!isSent(inv) && inv.balance > 0.004) {
    box.append(el("section", { class: "panel nextstep" },
      el("p", { class: "hint" }, "Check the invoice, send the PDF to " + (inv.client || "the client") + ", then tap below."),
      inv.pdf ? el("a", { class: "btn soft wide", href: inv.pdf, target: "_blank", rel: "noopener" }, "Open the PDF") : null,
      el("button", { type: "button", class: "btn go wide", disabled: invBusy, onclick: () => payAction("markSent", inv.id, iso(new Date())) }, invBusy ? "Saving…" : "Mark as sent")));
  }
  // Sent and still owed: getting paid is the main thing.
  if (isSent(inv) && inv.balance > 0.004 && invDetail && !pay) {
    box.append(el("section", { class: "panel nextstep" },
      el("div", { class: "owedline", style: "padding:0" }, el("div", {}, el("span", {}, "Owed")), el("b", {}, money(inv.balance))),
      el("button", { type: "button", class: "btn go wide", onclick: () => {
        pay = { full: true, amount: "", date: iso(new Date()) }; renderInvoices();
        setTimeout(() => { const f = $("tab-invoices").querySelector(".confirm"); f && f.scrollIntoView({ block: "center" }); }, 0);
      } }, "Mark payment")));
  }

  box.append(el("section", { class: "panel facts" },
    el("div", { class: "fact" }, el("span", {}, "Client"), el("b", {}, inv.client || "—")),
    inv.type !== "Weekly hours" && inv.jobAddress ? el("div", { class: "fact" }, el("span", {}, "Address"), el("b", {}, inv.jobAddress)) : null,
    el("div", { class: "fact" }, el("span", {}, "Issued"), el("b", {}, inv.issued ? fmtMed(fromIso(inv.issued)) : "—")),
    el("div", { class: "fact" }, el("span", {}, "Due"), el("b", {}, inv.due ? fmtMed(fromIso(inv.due)) : "—")),
    el("div", { class: "fact" }, el("span", {}, "Status"), statusPill(inv))));

  const linesPanel = el("section", { class: "panel" }, el("h2", {}, inv.type === "Weekly hours" ? "Week of " + fmtShort(fromIso(inv.weekOf)) : "What's billed"));
  linesPanel.append(invDetail ? linesTable(invDetail.lines, inv) : el("p", { class: "empty" }, "Loading the details…"));
  if (inv.notes) linesPanel.append(el("p", { class: "hint" }, inv.notes));
  box.append(linesPanel);

  box.append(paymentsPanel(inv));

  const acts = el("div", { class: "actions" });
  if (inv.pdf) acts.append(el("a", { class: "btn ghost", href: inv.pdf, target: "_blank", rel: "noopener" }, "View PDF"));
  if (inv.type === "Weekly hours") acts.append(el("button", { type: "button", class: "btn ghost", onclick: () => openWeek(inv.weekOf) }, "See the hours"));
  else if (invDetail) acts.append(el("button", { type: "button", class: "btn ghost", onclick: () => openInvoiceEditor(draftFromRecord(inv, invDetail.lines)) }, "Change invoice"));
  if (invDetail && invDetail.estimate) acts.append(el("button", { type: "button", class: "btn ghost", onclick: () => openEstimate(invDetail.estimate.id) }, "Estimate " + invDetail.estimate.label));
  if (inv.url) acts.append(el("a", { class: "btn ghost", href: inv.url, target: "_blank", rel: "noopener" }, "Open in Notion"));
  box.append(acts);
  box.append(el("div", { class: "msg", id: "invmsg", "aria-live": "polite" }));
}

function paymentsPanel(inv) {
  const p = el("section", { class: "panel" },
    el("div", { class: "loghead" }, el("h2", {}, "Payments"),
      el("span", { class: "owing" }, inv.balance > 0.004 ? ["Still owed: ", el("b", {}, money(inv.balance))] : "Paid in full")));
  const pays = invDetail ? invDetail.payments : [];
  if (pays.length) {
    const tb = el("tbody");
    pays.forEach(x => tb.append(el("tr", {},
      el("td", {}, fmtShort(fromIso(x.date))),
      el("td", {}, money(x.amount), " ", el("button", { type: "button", class: "linkbtn muted", disabled: invBusy, onclick: () => payAction("removePayment", inv.id, x.id), "aria-label": "Remove payment of " + money(x.amount) }, "Remove")))));
    p.append(el("table", {}, tb));
  } else if (inv.paid) {
    p.append(el("p", { class: "empty" }, "Marked paid" + (inv.paidOn ? " on " + fmtMed(fromIso(inv.paidOn)) : "") + "."));
  } else if (invDetail) {
    p.append(el("p", { class: "empty" }, "No payments yet."));
  }

  if (inv.balance > 0.004 && invDetail && !isSent(inv)) p.append(el("p", { class: "hint" }, "Once it's sent, you can record payments here."));
  if (inv.balance > 0.004 && invDetail && isSent(inv)) {
    if (!pay) {
      // the Got paid button sits at the top of the screen
    } else {
      // Assume paid in full; "Part payment" is there for deposits.
      const how = el("select", { onchange: (e) => { pay.full = e.target.value === "full"; renderInvoices(); } },
        el("option", { value: "full", selected: pay.full }, "Paid in full (" + money(inv.balance) + ")"),
        el("option", { value: "part", selected: !pay.full }, "Part payment"));
      const amt = el("input", { type: "text", inputmode: "decimal", value: pay.amount, placeholder: "$0.00", class: "numin", oninput: (e) => { pay.amount = e.target.value; } });
      const date = el("input", { type: "date", value: pay.date, max: iso(new Date()), oninput: (e) => { pay.date = e.target.value; } });
      p.append(el("div", { class: "confirm" },
        field("How much", how),
        pay.full ? null : field("Amount", amt),
        field("Date paid", date),
        el("div", { class: "row" },
          el("button", { type: "button", class: "btn ghost", onclick: () => { pay = null; renderInvoices(); } }, "Cancel"),
          el("button", { type: "button", class: "btn go", style: "height:52px", disabled: invBusy, onclick: () => {
            const a = pay.full ? inv.balance : num(pay.amount);
            if (!(a > 0)) { say("Enter how much you got paid.", true); return; }
            if (a > inv.balance + 0.005) { say("That's more than what's owed (" + money(inv.balance) + "). Check the amount.", true); return; }
            payAction("addPayment", inv.id, a, pay.date || iso(new Date()), "");
          } }, invBusy ? "Saving…" : "Save"))));
      if (!pay.full) setTimeout(() => amt.focus(), 0);
    }
  }
  if (isSent(inv) && !(inv.amountPaid > 0) && !inv.paid && invDetail) {
    p.append(el("button", { type: "button", class: "linkbtn muted", disabled: invBusy, onclick: () => payAction("markNotSent", inv.id) }, "Not sent yet? Undo"));
  }
  if ((inv.amountPaid > 0 || inv.paid) && invDetail) {
    if (!unpayConfirm) p.append(el("button", { type: "button", class: "linkbtn muted", onclick: () => { unpayConfirm = true; renderInvoices(); } }, "Mark as not paid"));
    else p.append(el("div", { class: "confirm" },
      el("div", {}, "Mark invoice #" + inv.number + " as not paid? The payments recorded on it are removed (they stay in Notion's trash for 30 days)."),
      el("div", { class: "row" },
        el("button", { type: "button", class: "btn ghost", onclick: () => { unpayConfirm = false; renderInvoices(); } }, "Cancel"),
        el("button", { type: "button", class: "btn", disabled: invBusy, onclick: () => payAction("markUnpaid", inv.id) }, "Yes, not paid"))));
  }
  return p;
}

function say(t, warn) { const m = $("tab-" + tab).querySelector("#invmsg, #edmsg, #estmsg"); if (m) { m.textContent = t; m.className = "msg" + (warn ? " warn" : ""); } }

async function payAction(fn, ...args) {
  if (invBusy) return;
  invBusy = true; renderInvoices();
  try {
    const d = await run(fn, pin, ...args);
    invDetail = d; upsert(invoices, d.invoice);
    pay = null; unpayConfirm = false;
    invMsg = fn === "addPayment" ? (d.invoice.balance <= 0.004 ? "Paid in full. Nice." : "Payment saved. " + money(d.invoice.balance) + " still owed.")
      : fn === "markSent" ? "Marked as sent. Tap \"Mark payment\" when the money comes in." : "";
    renderBadges();
  } catch (e) { showNotice(errText(e)); }
  finally { invBusy = false; renderInvoices(); }
}

// ---------- new / change ----------
const INV_DRAFT_KEY = "jmpro:draft:invoice";

const SIMPLE_KEY = "jmpro:draft:simple";
function isSimpleDraft(d) { return !d.estimateId && d.lines.length <= 1 && (!d.lines[0] || d.lines[0].unit === "Flat"); }
function openInvoiceEditor(draft) {
  // New invoice, or changing one that's a single price: the simple form.
  if (!draft || isSimpleDraft(draft)) {
    let d, restored = false;
    if (draft) { const l = draft.lines[0] || {}; d = { id: draft.id, client: draft.client, email: (clientInfo(draft.client) || {}).email || "", jobAddress: draft.jobAddress, work: [l.service, l.desc].filter(Boolean).join(l.service && l.desc ? ": " : ""), price: l.price || "", notes: draft.notes || "" }; }
    else { const saved = readDraft(SIMPLE_KEY); if (saved) { d = saved; restored = true; } else d = { client: "", jobAddress: "", work: "", price: "", notes: "" }; }
    invView = { name: "edit", simple: true, draft: d, key: d.id ? null : SIMPLE_KEY, restored, confirm: false };
    if (tab !== "invoices") showTab("invoices"); else { renderInvoices(); toTop(); }
    return;
  }
  let d = draft, restored = false;
  if (!d) {
    const saved = readDraft(INV_DRAFT_KEY);
    if (saved && saved.lines) { d = saved; restored = true; } else d = newDraft();
  }
  invView = { name: "edit", draft: d, key: d.id || d.estimateId ? null : INV_DRAFT_KEY, restored, confirm: false };
  if (tab !== "invoices") showTab("invoices"); else { renderInvoices(); toTop(); }
}

function renderInvoiceEditor(outer) {
  const v = invView, d = v.draft, existing = d.id ? invoiceById(d.id) : null;
  const keep = () => { if (v.key) storeDraft(v.key, d); };
  const box = screen(outer, { back: { label: existing ? "Invoice #" + existing.number : "Invoices", onclick: () => existing ? openInvoice(existing.id) : backToList() },
    title: existing ? "Change invoice" : "New invoice", sub: existing ? "#" + existing.number : "Will be #" + S.nextInvoice });
  if (v.restored) box.append(el("div", { class: "banner edit" },
    el("div", {}, "Picking up where you left off."),
    el("div", { class: "row" }, el("button", { type: "button", class: "linkbtn muted", onclick: () => { storeDraft(INV_DRAFT_KEY, null); openInvoiceEditor(newDraft()); } }, "Start over"))));
  if (d.estimateId) { const e = estimateById(d.estimateId); box.append(el("div", { class: "notice" }, "From estimate " + (e ? e.label : "") + ". Change anything that's different from the estimate.")); }
  if (existing) box.append(el("div", { class: "notice" }, "Same invoice number. The PDF is replaced with the new one."));

  const totals = totalsTable();
  const problem = el("p", { class: "msg warn" });
  const changed = () => { keep(); totals.update(d.lines); problem.textContent = ""; if (v.confirm) { v.confirm = false; renderActions(); } };

  box.append(el("section", { class: "panel" }, el("h2", {}, "Client"), clientPicker(d, changed)));
  box.append(el("section", { class: "panel" }, el("h2", {}, "Work"), lineEditor(d.lines, changed)));
  box.append(el("section", { class: "panel" }, el("h2", {}, "Note on the invoice"),
    el("textarea", { rows: "2", placeholder: "Optional, e.g. Thanks for having us!", "aria-label": "Note on the invoice", oninput: (e) => { d.notes = e.target.value; keep(); } }, d.notes)));

  const act = el("div", { class: "stack" });
  const panel = el("section", { class: "panel" }, el("h2", {}, "Total"), totals, act, problem, el("div", { class: "msg", id: "edmsg", "aria-live": "polite" }));
  box.append(panel);
  totals.update(d.lines);

  function renderActions() {
    act.innerHTML = "";
    if (!v.confirm) {
      act.append(el("button", { type: "button", class: "btn wide", disabled: invBusy, onclick: () => {
        const p = draftProblem(d); if (p) { problem.textContent = p; return; }
        v.confirm = true; renderActions();
      } }, existing ? "Save changes & make new PDF" : "Make invoice #" + S.nextInvoice));
    } else {
      const t = totalsOf(d.lines);
      act.append(el("div", { class: "confirm" },
        el("div", {}, (existing ? "Update invoice #" + existing.number : "Make invoice #" + S.nextInvoice) + " for " + draftClientName(d) + ", " + money(t.total) + "? The PDF is saved and emailed to you to check."),
        el("div", { class: "row" },
          el("button", { type: "button", class: "btn ghost", onclick: () => { v.confirm = false; renderActions(); } }, "Cancel"),
          el("button", { type: "button", class: "btn", disabled: invBusy, onclick: () => submitInvoice(d) }, invBusy ? "Working…" : "Yes, make it"))));
    }
  }
  renderActions();
}

// Simple invoice: client, address, the work, one price.
function renderSimpleEditor(outer) {
  const v = invView, d = v.draft, existing = d.id ? invoiceById(d.id) : null;
  const keep = () => { if (v.key) storeDraft(v.key, d); };
  const box = screen(outer, { back: { label: existing ? "Invoice #" + existing.number : "Invoices", onclick: () => existing ? openInvoice(existing.id) : backToList() },
    title: existing ? "Change invoice" : "New invoice", sub: existing ? "#" + existing.number + " · same number, new PDF" : "Will be #" + S.nextInvoice });
  if (v.restored) box.append(el("div", { class: "banner edit" },
    el("div", {}, "Picking up where you left off."),
    el("div", { class: "row" }, el("button", { type: "button", class: "linkbtn muted", onclick: () => { storeDraft(SIMPLE_KEY, null); openInvoiceEditor(); } }, "Start over"))));

  const sums = el("div", { class: "sumcard" });
  const problem = el("p", { class: "msg warn" });
  const drawSums = () => {
    const sub = cents(num(d.price)), tax = cents(sub * S.taxRate / 100);
    sums.innerHTML = "";
    sums.append(el("div", { class: "l" }, el("span", {}, "Price"), el("b", {}, money(sub))),
      el("div", { class: "l" }, el("span", {}, "HST " + S.taxRate + "%"), el("b", {}, money(tax))),
      el("div", { class: "l total" }, el("span", {}, "Total"), el("b", {}, money(cents(sub + tax)))));
  };
  const changed = () => { keep(); drawSums(); problem.textContent = ""; if (v.confirm) { v.confirm = false; drawActions(); } };

  const names = el("datalist", { id: "clientnames" }, clients.map(c => el("option", { value: c.name })));
  const email = el("input", { type: "email", inputmode: "email", value: d.email || "", placeholder: "name@email.com", autocomplete: "off", oninput: (e) => { d.email = e.target.value; changed(); } });
  const addr = el("input", { type: "text", value: d.jobAddress, placeholder: "Street, city", autocomplete: "off", oninput: (e) => { d.jobAddress = e.target.value; changed(); } });
  const name = el("input", { type: "text", value: d.client, list: "clientnames", placeholder: "e.g. Maria Lopez", autocomplete: "off", autocapitalize: "words",
    oninput: (e) => { d.client = e.target.value; const c = clientInfo(d.client.trim()); if (c && c.address && !d.jobAddress) { d.jobAddress = c.address; addr.value = c.address; } if (c && c.email && !d.email) { d.email = c.email; email.value = c.email; } changed(); } });
  const work = el("textarea", { rows: "5", placeholder: "e.g. Removed stipple and refinished the living room and hallway ceilings. Primed and painted.", oninput: (e) => { d.work = e.target.value; changed(); } }, d.work);
  const price = el("input", { type: "text", inputmode: "decimal", value: d.price, placeholder: "$0.00", autocomplete: "off", class: "numin bignum", oninput: (e) => { d.price = e.target.value; changed(); } });

  box.append(el("section", { class: "panel form" },
    field("Client name", name), names,
    field("Client email", email),
    field("Address", addr),
    field("Work done", work),
    field("Price before HST", price)));
  box.append(el("h2", { class: "sumlabel" }, "Total"));
  box.append(sums); drawSums();

  const act = el("div", { class: "stack" });
  box.append(act, problem, el("div", { class: "msg", id: "edmsg", "aria-live": "polite" }));
  function drawActions() {
    act.innerHTML = "";
    if (!v.confirm) {
      act.append(el("button", { type: "button", class: "btn go wide", disabled: invBusy, onclick: () => {
        if (!d.client.trim()) { problem.textContent = "Add the client's name."; name.focus(); return; }
        if (!d.work.trim()) { problem.textContent = "Say what work was done."; work.focus(); return; }
        if (!(num(d.price) > 0)) { problem.textContent = "Add the price."; price.focus(); return; }
        v.confirm = true; drawActions();
      } }, existing ? "Save & make new PDF" : "Create invoice"));
    } else {
      const sub = cents(num(d.price)), total = cents(sub + cents(sub * S.taxRate / 100));
      act.append(el("div", { class: "confirm" },
        el("div", {}, (existing ? "Update invoice #" + existing.number : "Create invoice #" + S.nextInvoice) + " for " + d.client.trim() + ", " + money(total) + " with HST? The PDF is saved and emailed to you to check."),
        el("div", { class: "row" },
          el("button", { type: "button", class: "btn ghost", onclick: () => { v.confirm = false; drawActions(); } }, "Cancel"),
          el("button", { type: "button", class: "btn go", style: "height:52px", disabled: invBusy, onclick: () => submitInvoice({
            id: d.id || null, client: d.client.trim(), clientEmail: (d.email || "").trim(), newClient: null, jobAddress: d.jobAddress || "", notes: d.notes || "", lateTerms: false, estimateId: null,
            lines: [{ service: "", desc: d.work.trim(), unit: "Flat", qty: "", price: d.price }]
          }) }, invBusy ? "Working…" : (existing ? "Yes, update" : "Yes, create")))));
    }
  }
  drawActions();
}

async function submitInvoice(d) {
  if (invBusy) return;
  invBusy = true;
  const key = invView.key;
  try {
    say("Saving…");
    await saveClientIfNew(d);
    const res = await run("saveInvoice", pin, draftForServer(d), iso(new Date()));
    S = res.settings; upsert(invoices, res.invoice);
    say("Saving the PDF…");
    const r = await savePdf("invoice", res.invoice, res.lines);
    if (key) storeDraft(key, null);
    invBusy = false;
    const msg = "Invoice #" + res.invoice.number + (d.id ? " updated" : " created") + (r.draft ? ". Your email is waiting in Gmail drafts." : r.emailed ? " and the PDF emailed to you." : ".");
    loadState().catch(() => {});
    openInvoice(res.invoice.id, msg);
  } catch (e) {
    invBusy = false;
    say(errText(e) + " Nothing is lost. Try again.", true);
    if (invView.name === "edit") { invView.confirm = false; }
  }
}
