// Estimates tab: list, one estimate (yes/no, make invoice), and the new/change form.

let estView = { name: "list" };          // list | detail {id} | edit {draft, key}
let estFilter = lsGet("jmpro:estFilter") || "open";
let estDetail = null;                    // { estimate, lines, invoices }
let estMsg = "";
let estBusy = false;

function renderEstimates() {
  const box = $("tab-estimates");
  box.innerHTML = "";
  if (estView.name === "detail") renderEstimateDetail(box);
  else if (estView.name === "edit") renderEstimateEditor(box);
  else renderEstimateList(box);
}

function estExpired(e) { return e.status === "Sent" && e.validUntil && today0() > fromIso(e.validUntil); }
function estPill(e) {
  if (e.status === "Accepted") return el("span", { class: "pill paid" }, "Accepted");
  if (e.status === "Declined") return el("span", { class: "pill" }, "Declined");
  if (e.status === "Draft") return el("span", { class: "pill draft" }, "Draft");
  if (estExpired(e)) return el("span", { class: "pill late" }, "Expired");
  return el("span", { class: "pill" }, "Waiting");
}
function estimateRow(e) {
  return el("button", { type: "button", class: "item", onclick: () => openEstimate(e.id) },
    el("span", { class: "rowtop" }, el("span", { class: "no" }, e.label + " · " + e.client), el("span", { class: "amt" }, money(e.total))),
    el("span", { class: "rowbot" }, el("span", { class: "sub" }, [e.jobAddress, e.issued ? (e.status === "Draft" ? "Started " : "Sent ") + fmtShort(fromIso(e.issued)) : ""].filter(Boolean).join(" · ")), estPill(e)));
}

// ---------- list ----------
function renderEstimateList(box) {
  const open = estimates.filter(e => e.status === "Draft" || e.status === "Sent");
  box.append(pagehead("Estimates", el("span", { class: "owing" }, open.length ? open.length + " open" : "")));
  box.append(el("button", { type: "button", class: "btn wide", onclick: () => openEstimateEditor() }, "+ New estimate"));
  box.append(seg([
    { v: "open", label: "Open" + (open.length ? " (" + open.length + ")" : "") },
    { v: "accepted", label: "Accepted" },
    { v: "all", label: "All" }
  ], estFilter, (v) => { estFilter = v; lsSet("jmpro:estFilter", v); renderEstimates(); }, "Show estimates"));

  let list = estimates.slice();
  if (estFilter === "open") list = open.slice();
  if (estFilter === "accepted") list = list.filter(e => e.status === "Accepted");
  list.sort((a, b) => b.number - a.number);

  const panel = el("section", { class: "panel", "aria-label": "Estimates" });
  if (!estimates.length) panel.append(el("p", { class: "empty" }, "No estimates yet. Tap + New estimate to price a job. Prices include labour and materials."));
  else if (!list.length) panel.append(el("p", { class: "empty" }, estFilter === "open" ? "Nothing waiting on an answer." : "No estimates here."));
  else { const ul = el("div", { class: "list" }); list.forEach(e => ul.append(estimateRow(e))); panel.append(ul); }
  box.append(panel);
}

// ---------- one estimate ----------
async function openEstimate(id, msg) {
  if (tab === "hours") await flush();
  estView = { name: "detail", id };
  estDetail = null; estMsg = msg || "";
  if (tab !== "estimates") showTab("estimates"); else { renderEstimates(); toTop(); }
  try {
    const d = await run("getEstimate", pin, id);
    if (estView.name !== "detail" || estView.id !== id) return;
    estDetail = d; upsert(estimates, d.estimate);
    renderEstimates();
  } catch (e) { showNotice(errText(e)); }
}

function renderEstimateDetail(box) {
  box.append(backLink("All estimates", () => { estView = { name: "list" }; estMsg = ""; renderEstimates(); toTop(); }));
  const est = estDetail ? estDetail.estimate : estimateById(estView.id);
  if (!est) { box.append(el("div", { class: "notice" }, "Loading…")); return; }
  if (estMsg) box.append(el("div", { class: "banner done" }, el("b", {}, estMsg)));

  box.append(el("div", { class: "dethead" }, el("h1", {}, "Estimate " + est.label), estPill(est)));
  box.append(el("p", { class: "detsub" }, [est.client, est.issued ? fmtShort(fromIso(est.issued)) : "", est.validUntil && est.status !== "Draft" ? "Valid until " + fmtMed(fromIso(est.validUntil)) : ""].filter(Boolean).join(" · ")));
  if (est.jobAddress) box.append(el("p", { class: "detsub" }, est.jobAddress));

  // What happens next
  const next = el("section", { class: "panel" });
  const lines = estDetail ? estDetail.lines : null;
  if (est.status === "Draft") {
    next.append(el("h2", {}, "Not sent yet"),
      el("p", { class: "empty" }, "Finish it, then make the PDF to send to the client."),
      el("button", { type: "button", class: "btn wide", disabled: !lines, onclick: () => openEstimateEditor(draftFromRecord(est, lines)) }, "Finish estimate"));
  } else if (est.status === "Sent") {
    next.append(el("h2", {}, "Did the client say yes?"));
    if (estExpired(est)) next.append(el("p", { class: "hint" }, "This estimate is past its valid-until date."));
    next.append(
      el("div", { class: "row2b" },
        el("button", { type: "button", class: "btn", disabled: estBusy, onclick: () => setEstStatus(est.id, "Accepted") }, "Yes, accepted"),
        el("button", { type: "button", class: "btn ghost", disabled: estBusy, onclick: () => setEstStatus(est.id, "Declined") }, "No, declined")));
  } else if (est.status === "Accepted") {
    const invs = estDetail ? estDetail.invoices : [];
    next.append(el("h2", {}, "Accepted"));
    if (invs.length) next.append(el("div", { class: "list" }, invs.map(i => { const s = invoiceById(i.id); return s ? invoiceRow(s) : el("button", { type: "button", class: "item", onclick: () => openInvoice(i.id) }, "Invoice #" + i.number); })));
    next.append(el("button", { type: "button", class: invs.length ? "btn ghost wide" : "btn wide", disabled: !lines, onclick: () => makeInvoiceFrom(est, lines) },
      invs.length ? "Make another invoice" : "Make the invoice"));
    if (!invs.length) next.append(el("p", { class: "hint" }, "When the job's done. The lines are copied over and you can change anything first."));
  } else {
    next.append(el("h2", {}, "Declined"),
      el("button", { type: "button", class: "linkbtn muted", disabled: estBusy, onclick: () => setEstStatus(est.id, "Sent") }, "They changed their mind — reopen"));
  }
  box.append(next);

  const lp = el("section", { class: "panel" }, el("h2", {}, "Priced"));
  lp.append(lines ? linesTable(lines, est) : el("p", { class: "empty" }, "Loading the details…"));
  if (est.notes) lp.append(el("p", { class: "hint" }, est.notes));
  box.append(lp);

  const acts = el("div", { class: "actions" });
  if (est.pdf) acts.append(el("a", { class: "btn ghost", href: est.pdf, target: "_blank", rel: "noopener" }, "View PDF"));
  if (lines && est.status !== "Draft") acts.append(el("button", { type: "button", class: "btn ghost", onclick: () => openEstimateEditor(draftFromRecord(est, lines)) }, "Change estimate"));
  if (est.url) acts.append(el("a", { class: "btn ghost", href: est.url, target: "_blank", rel: "noopener" }, "Open in Notion"));
  box.append(acts);
  box.append(el("div", { class: "msg", id: "estmsg", "aria-live": "polite" }));
}

async function setEstStatus(id, status) {
  if (estBusy) return;
  estBusy = true; renderEstimates();
  try {
    const d = await run("setEstimateStatus", pin, id, status);
    estDetail = d; upsert(estimates, d.estimate);
    estMsg = status === "Accepted" ? "Great — marked accepted. Make the invoice when the job's done." : "";
  } catch (e) { showNotice(errText(e)); }
  finally { estBusy = false; renderEstimates(); }
}

function makeInvoiceFrom(est, lines) {
  const d = draftFromRecord(est, lines);
  delete d.id;
  d.estimateId = est.id; d.notes = "";
  openInvoiceEditor(d);
}

// ---------- new / change ----------
const EST_DRAFT_KEY = "jmpro:draft:estimate";

function openEstimateEditor(draft) {
  let d = draft, restored = false;
  if (!d) {
    const saved = readDraft(EST_DRAFT_KEY);
    if (saved && saved.lines) { d = saved; restored = true; } else d = newDraft();
  }
  estView = { name: "edit", draft: d, key: d.id ? null : EST_DRAFT_KEY, restored, lateTouched: !!d.id };
  if (tab !== "estimates") showTab("estimates"); else { renderEstimates(); toTop(); }
}

function renderEstimateEditor(box) {
  const v = estView, d = v.draft, existing = d.id ? estimateById(d.id) : null;
  const isDraft = !existing || existing.status === "Draft";
  const keep = () => { if (v.key) storeDraft(v.key, d); };
  box.append(backLink(existing ? "Back to estimate" : "Back", () => {
    if (existing) openEstimate(existing.id); else { estView = { name: "list" }; renderEstimates(); toTop(); }
  }));
  box.append(pagehead(existing ? (isDraft ? "Finish " : "Change ") + "estimate " + existing.label : "New estimate",
    existing ? null : el("span", { class: "owing" }, "Will be " + "E-" + String(S.nextEstimate).padStart(3, "0"))));
  if (v.restored) box.append(el("div", { class: "banner edit" },
    el("div", {}, "Picking up where you left off."),
    el("div", { class: "row" }, el("button", { type: "button", class: "linkbtn muted", onclick: () => { storeDraft(EST_DRAFT_KEY, null); openEstimateEditor(newDraft()); } }, "Start over"))));

  const totals = totalsTable();
  const problem = el("p", { class: "msg warn" });
  const late = el("input", { type: "checkbox", id: "lateterms", onchange: (e) => { d.lateTerms = e.target.checked; v.lateTouched = true; keep(); } });
  late.checked = !!d.lateTerms;
  const changed = (what) => {
    if (what === "client" || what === "newclient") {
      if (!v.lateTouched) { d.lateTerms = !!d.newClient || isNewCustomer(draftClientName(d)); late.checked = d.lateTerms; }
    }
    keep(); totals.update(d.lines); problem.textContent = "";
  };

  box.append(el("section", { class: "panel" }, el("h2", {}, "Client"), clientPicker(d, changed)));
  box.append(el("section", { class: "panel" }, el("h2", {}, "Job"),
    el("p", { class: "hint" }, "Prices include labour and materials. Painting is " + money(S.sqftPaint) + " / sq ft, walls only — price trim, doors and ceilings as their own lines."),
    lineEditor(d.lines, changed)));
  box.append(el("section", { class: "panel" }, el("h2", {}, "Note on the estimate"),
    el("textarea", { rows: "2", placeholder: "Optional, e.g. Two coats, client picks colours", "aria-label": "Note on the estimate", oninput: (e) => { d.notes = e.target.value; keep(); } }, d.notes),
    el("label", { class: "check", for: "lateterms" }, late, el("span", {}, "Add late-payment terms", el("small", {}, "For new clients: " + (S.estimateLate || "interest on overdue balances") )))));

  const act = el("div", { class: "stack" });
  box.append(el("section", { class: "panel" }, el("h2", {}, "Total"), totals, act, problem, el("div", { class: "msg", id: "estmsg", "aria-live": "polite" })));
  totals.update(d.lines);

  act.append(el("button", { type: "button", class: "btn wide", disabled: estBusy, onclick: () => {
    const p = draftProblem(d); if (p) { problem.textContent = p; return; }
    submitEstimate(d, "Sent");
  } }, isDraft ? "Make estimate PDF" : "Save changes & make new PDF"));
  if (isDraft) act.append(el("button", { type: "button", class: "btn ghost wide", disabled: estBusy, onclick: () => {
    if (!draftClientName(d)) { problem.textContent = "Pick a client first, then you can save the draft."; return; }
    submitEstimate(d, "Draft");
  } }, "Save draft for later"));
}

async function submitEstimate(d, status) {
  if (estBusy) return;
  estBusy = true;
  const key = estView.key;
  const sayE = (t, warn) => { const m = $("estmsg"); if (m) { m.textContent = t; m.className = "msg" + (warn ? " warn" : ""); } };
  try {
    sayE("Saving…");
    await saveClientIfNew(d);
    const res = await run("saveEstimate", pin, draftForServer(d), iso(new Date()), status);
    S = res.settings; upsert(estimates, res.estimate);
    let msg = "Draft " + res.estimate.label + " saved.";
    if (status === "Sent") {
      sayE("Saving the PDF…");
      const r = await savePdf("estimate", res.estimate, res.lines);
      msg = "Estimate " + res.estimate.label + " made" + (r.draft ? ". Your email is waiting in Gmail drafts." : r.emailed ? " and emailed to you to send on." : ".");
    }
    if (key) storeDraft(key, null);
    estBusy = false;
    loadState().catch(() => {});
    openEstimate(res.estimate.id, msg);
  } catch (e) {
    estBusy = false;
    sayE(errText(e) + " Nothing is lost. Try again.", true);
  }
}
