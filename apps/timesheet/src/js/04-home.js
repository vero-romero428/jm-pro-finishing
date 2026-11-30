// Home: what needs doing now.

function renderHome() {
  const box = $("tab-home");
  box.innerHTML = "";
  const now = new Date();
  box.append(pagehead(now.toLocaleDateString("en-CA", { weekday: "long" }), el("span", { class: "owing" }, fmtMed(now))));

  // Quick actions
  box.append(el("div", { class: "quick" },
    el("button", { type: "button", class: "btn", onclick: () => { showTab("hours"); } }, "Log hours"),
    el("button", { type: "button", class: "btn ghost", onclick: () => openInvoiceEditor() }, "+ New invoice"),
    el("button", { type: "button", class: "btn ghost", onclick: () => openEstimateEditor() }, "+ New estimate")));

  // Hours
  const thisMon = iso(mondayOf(now));
  const behind = draftWeeks.filter(w => w < thisMon && !invoices.some(i => i.weekOf === w && i.type === "Weekly hours"));
  const hoursCard = el("section", { class: "panel" }, el("h2", {}, "Hours"));
  if (behind.length) {
    hoursCard.append(el("div", { class: "banner edit" },
      el("div", {}, el("b", {}, "Week of " + fmtShort(fromIso(behind[0])) + " isn't sent yet. "), "Submit it so the invoice goes out."),
      el("div", { class: "row" }, el("button", { type: "button", class: "linkbtn", onclick: () => openWeek(behind[0]) }, "Open that week"))));
  } else {
    const sent = invoices.some(i => i.weekOf === thisMon && i.type === "Weekly hours");
    hoursCard.append(el("p", { class: "empty" }, sent ? "This week is sent. You're on next week." : "Add your hours each day. Submit at the end of the week."));
    hoursCard.append(el("button", { type: "button", class: "linkbtn", onclick: () => showTab("hours") }, "Go to hours"));
  }
  box.append(hoursCard);

  // Money owed
  const list = owing().sort((a, b) => (isLate(b) - isLate(a)) || String(a.due).localeCompare(String(b.due)));
  const late = list.filter(isLate);
  const owed = cents(list.reduce((s, i) => s + i.balance, 0));
  const money_ = el("section", { class: "panel" },
    el("div", { class: "loghead" }, el("h2", {}, "Owed to you"), el("span", { class: "big" }, money(owed))));
  if (!list.length) money_.append(el("p", { class: "empty" }, "All paid up."));
  else {
    money_.append(el("p", { class: "hint" }, list.length + (list.length === 1 ? " invoice" : " invoices") + (late.length ? " · " + late.length + " overdue" : "")));
    const ul = el("div", { class: "list" });
    list.slice(0, 4).forEach(i => ul.append(invoiceRow(i)));
    money_.append(ul);
    money_.append(el("button", { type: "button", class: "linkbtn", onclick: () => { invFilter = "unpaid"; invView = { name: "list" }; showTab("invoices"); } }, "See all unpaid"));
  }
  box.append(money_);

  // Estimates waiting on an answer
  const waiting = estimates.filter(e => e.status === "Sent").sort((a, b) => String(a.issued).localeCompare(String(b.issued)));
  const drafts = estimates.filter(e => e.status === "Draft");
  if (waiting.length || drafts.length) {
    const est = el("section", { class: "panel" }, el("h2", {}, "Estimates"));
    if (waiting.length) {
      est.append(el("p", { class: "hint" }, waiting.length + " waiting for an answer"));
      const ul = el("div", { class: "list" });
      waiting.slice(0, 4).forEach(e => ul.append(estimateRow(e)));
      est.append(ul);
    }
    if (drafts.length) est.append(el("button", { type: "button", class: "linkbtn", onclick: () => { estFilter = "open"; estView = { name: "list" }; showTab("estimates"); } },
      drafts.length + (drafts.length === 1 ? " draft" : " drafts") + " not finished"));
    box.append(est);
  }
}
