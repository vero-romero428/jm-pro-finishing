// Shared form parts for invoices and estimates: client picker, line editor, totals.
// A draft looks like:
// { id?, client, newClient: null | {name, email, phone}, jobAddress, notes, lateTerms,
//   estimateId?, lines: [{ service, desc, unit, qty, price }] }

function blankLine(service) { return { service: service || S.services[0] || "", desc: "", unit: "Flat", qty: "", price: "" }; }

function newDraft() { return { client: "", newClient: null, jobAddress: "", notes: "", lateTerms: false, lines: [blankLine()] }; }

function draftFromRecord(rec, lines) {
  return {
    id: rec.id, client: rec.client, newClient: null, jobAddress: rec.jobAddress || "", notes: rec.notes || "",
    lateTerms: !!rec.lateTerms, estimateId: rec.estimateId || null,
    lines: (lines.length ? lines : [blankLine()]).map(l => ({ service: l.service, desc: l.desc === l.service ? "" : l.desc, unit: l.unit, qty: l.unit === "Flat" ? "" : String(l.qty), price: String(l.price) }))
  };
}

function storeDraft(key, d) { lsSet(key, d ? JSON.stringify(d) : null); }
function readDraft(key) { try { return JSON.parse(lsGet(key) || "null"); } catch { return null; } }

function isNewClientName(d) { return d.newClient && d.newClient.name.trim(); }
function draftClientName(d) { return d.newClient ? d.newClient.name.trim() : d.client; }
// First invoice or estimate for this person? (used to default the late-payment terms)
function isNewCustomer(name) { return !!name && !invoices.some(i => i.client === name); }

// Save a brand-new client to Notion before saving the invoice/estimate.
async function saveClientIfNew(d) {
  const name = draftClientName(d);
  if (!name) throw new Error("NO_CLIENT");
  const known = clientInfo(name);
  const email = (d.newClient && d.newClient.email) || d.clientEmail || "";
  if (!known || d.newClient || (!known.address && d.jobAddress) || (email && known.email !== email)) {
    const c = d.newClient || {};
    clients = await run("saveClient", pin, { name, email, phone: c.phone || "", address: (!known || !known.address) ? d.jobAddress : "", billing: "By the job" });
  }
  d.client = name; d.newClient = null;
}

function clientPicker(d, onChange) {
  const box = el("div", { class: "stack" });
  function draw() {
    box.innerHTML = "";
    const byJob = clients.filter(c => c.billing === "By the job").map(c => c.name);
    const hourly = clients.filter(c => c.billing !== "By the job").map(c => c.name);
    if (d.client && !byJob.includes(d.client) && !hourly.includes(d.client)) byJob.unshift(d.client);
    const sel = el("select", { onchange: (e) => {
      const v = e.target.value;
      if (v === "__new") { d.newClient = { name: "", email: "", phone: "" }; d.client = ""; }
      else {
        d.newClient = null; d.client = v;
        const c = clientInfo(v);
        if (c && c.address && !d.jobAddress) d.jobAddress = c.address;
      }
      onChange("client"); draw();
      if (d.newClient) setTimeout(() => { const n = box.querySelector("input"); n && n.focus(); }, 0);
    } });
    sel.append(el("option", { value: "", selected: !d.client && !d.newClient }, "Pick a client…"));
    const group = (label, names) => { if (!names.length) return; const g = el("optgroup", { label }); names.forEach(n => g.append(el("option", { value: n, selected: !d.newClient && n === d.client }, n))); sel.append(g); };
    group("Your clients", byJob);
    group("Hourly", hourly);
    sel.append(el("option", { value: "__new", selected: !!d.newClient }, "+ New client"));
    box.append(field("Client", sel));

    if (d.newClient) {
      const inp = (key, type, ph, mode) => el("input", { type, value: d.newClient[key], placeholder: ph, autocomplete: "off", inputmode: mode || null, oninput: (e) => { d.newClient[key] = e.target.value; onChange("newclient"); } });
      box.append(el("div", { class: "newfields" },
        field("Name", inp("name", "text", "Client name")),
        el("div", { class: "two" }, field("Email", inp("email", "email", "name@email.com", "email")), field("Phone", inp("phone", "tel", "613-555-0123", "tel")))));
    } else if (d.client) {
      const c = clientInfo(d.client);
      const bits = c ? [c.email, c.phone].filter(Boolean) : [];
      if (bits.length) box.append(el("p", { class: "hint" }, bits.join(" · ")));
    }
    box.append(field("Job address", el("input", { type: "text", value: d.jobAddress, placeholder: "Street, city", autocomplete: "off", oninput: (e) => { d.jobAddress = e.target.value; onChange("address"); } })));
  }
  draw();
  return box;
}

function lineEditor(lines, onChange) {
  const box = el("div", { class: "lines" });
  function draw(focusLast) {
    box.innerHTML = "";
    lines.forEach((l, i) => box.append(card(l, i)));
    box.append(el("button", { type: "button", class: "btn ghost wide", onclick: () => {
      const last = lines[lines.length - 1];
      lines.push(blankLine(last && last.service)); draw(true); onChange();
    } }, "+ Add another line"));
    if (focusLast) { const all = box.querySelectorAll(".line input[type=text]"); all.length && all[all.length - 1].focus(); }
  }
  function defaultPrice(l) {
    if (num(l.price)) return;
    if (l.unit === "Hours") l.price = String(S.rate);
    if (l.unit === "Sq ft" && l.service === "Painting") l.price = String(S.sqftPaint);
  }
  function card(l, i) {
    const amt = el("b", { class: "lineamt" }, money(lineAmount(l)));
    const upd = () => { amt.textContent = money(lineAmount(l)); onChange(); };
    const svcs = S.services.includes(l.service) || !l.service ? S.services : [...S.services, l.service];
    const svc = el("select", { onchange: (e) => { l.service = e.target.value; defaultPrice(l); draw(); onChange(); } },
      svcs.map(s => el("option", { value: s, selected: s === l.service }, s)));
    const unit = el("select", { onchange: (e) => { l.unit = e.target.value; defaultPrice(l); draw(); onChange(); } },
      UNITS.map(u => el("option", { value: u.v, selected: u.v === l.unit }, u.label)));
    const desc = el("input", { type: "text", value: l.desc, placeholder: "e.g. Living room ceiling", autocomplete: "off", oninput: (e) => { l.desc = e.target.value; onChange(); } });
    const numIn = (key, ph) => el("input", { type: "text", inputmode: "decimal", value: l[key], placeholder: ph, autocomplete: "off", class: "numin", oninput: (e) => { l[key] = e.target.value; upd(); } });

    const c = el("article", { class: "line", "aria-label": "Line " + (i + 1) },
      el("div", { class: "two" }, field("Service", svc), field("Priced by", unit)),
      field("What's included", desc));
    if (l.unit === "Flat") c.append(field("Price", numIn("price", "$0")));
    else {
      const qtyLabel = l.unit === "Hours" ? "Hours" : l.unit === "Sq ft" ? "Sq ft" : "How many";
      const per = l.unit === "Hours" ? "hour" : l.unit === "Sq ft" ? "sq ft" : "item";
      c.append(el("div", { class: "two" }, field(qtyLabel, numIn("qty", "0")), field("$ per " + per, numIn("price", "$0"))));
    }
    c.append(el("div", { class: "linefoot" },
      lines.length > 1 ? el("button", { type: "button", class: "linkbtn muted", onclick: () => { lines.splice(i, 1); draw(); onChange(); } }, "Remove line") : el("span"),
      amt));
    return c;
  }
  draw();
  return box;
}

function totalsTable() {
  const tb = el("tbody");
  const t = el("table", { class: "totals" }, tb);
  t.update = (lines) => {
    const x = totalsOf(lines);
    tb.innerHTML = "";
    tb.append(el("tr", {}, el("td", {}, "Subtotal"), el("td", {}, money(x.subtotal))));
    tb.append(el("tr", {}, el("td", {}, "HST (" + S.taxRate + "%)"), el("td", {}, money(x.tax))));
    tb.append(el("tr", { class: "grand" }, el("td", {}, "Total"), el("td", {}, money(x.total))));
  };
  return t;
}

// Read-only list of lines (detail screens).
function linesTable(lines, rec) {
  const tb = el("tbody");
  lines.forEach(l => {
    const p = pdfLine(l);
    tb.append(el("tr", {},
      el("td", {}, el("div", {}, p.title), p.sub ? el("div", { class: "hint" }, p.sub) : null, p.qty ? el("div", { class: "hint" }, p.qty + " × " + p.price) : null),
      el("td", {}, p.amount)));
  });
  tb.append(el("tr", { class: "sum" }, el("td", {}, "Subtotal"), el("td", {}, money(rec.subtotal))));
  tb.append(el("tr", { class: "sum" }, el("td", {}, "HST (" + S.taxRate + "%)"), el("td", {}, money(rec.tax))));
  tb.append(el("tr", { class: "grand" }, el("td", {}, "Total"), el("td", {}, money(rec.total))));
  return el("table", {}, tb);
}

function draftProblem(d) {
  if (!draftClientName(d)) return "Pick a client, or add a new one.";
  if (!d.lines.some(l => lineAmount(l) !== 0)) return "Add a price to at least one line.";
  return "";
}

function draftForServer(d) {
  return {
    id: d.id || null, client: draftClientName(d), jobAddress: d.jobAddress.trim(), notes: d.notes.trim(),
    lateTerms: !!d.lateTerms, estimateId: d.estimateId || null,
    lines: d.lines.map(l => ({ service: l.service, desc: l.desc, unit: l.unit, qty: num(l.qty), price: num(l.price) }))
  };
}
