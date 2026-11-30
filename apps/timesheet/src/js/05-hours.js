// Hours tab: Mon–Fri, plus Saturday/Sunday when he adds them. Autosaves to Notion.
// One client per week (Stipple Be Gone, the hourly client). Other clients get one-off invoices.
// Submitting makes the week's invoice.

let weekStart = null;
let week = null;         // { weekOf, days: {iso: [jobs]}, extra: [5, 6] }
let weekInvoices = [];   // invoices already made for this week
let editing = false;     // changing a submitted week
let confirmOpen = false, submitting = false;
let justSent = null;     // { weekOf, numbers, emailed, updated }
let dirty = false, saveTimer = null, saving = null;

function defaultClient() { return hourlyClients()[0]; }
// Taping is the usual job; an empty day copies the day before.
function defaultService() { return S.services.find(x => /^taping$/i.test(x)) || S.services[0] || "Work"; }
function blankJob(like) { return { client: (week && week.client) || defaultClient(), service: (like && like.service) || defaultService(), hours: 0 }; }
// The client most of the week's hours go to (most weeks there's only one).
function mainClient(days) {
  const count = {};
  Object.values(days).flat().forEach(j => { count[j.client] = (count[j.client] || 0) + (j.hours > 0 ? j.hours : 0.01); });
  const best = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  return best || defaultClient();
}
function dayIdx() { return [0, 1, 2, 3, 4, ...((week && week.extra) || []).slice().sort()]; }
function dayDates() { return dayIdx().map(i => addDays(weekStart, i)); }

function startWeek() {
  const thisMon = iso(mondayOf(new Date()));
  const sentWeeks = invoices.filter(i => i.type === "Weekly hours").map(i => i.weekOf);
  const behind = draftWeeks.filter(w => w < thisMon && !sentWeeks.includes(w));
  if (behind.length) return fromIso(behind[0]);                       // unfinished earlier week first
  return fromIso(thisMon);   // this week, sent or not (a sent week shows its invoice)
}

async function loadWeek() {
  const weekOf = iso(weekStart);
  editing = false; confirmOpen = false;
  week = null; $("savestate").textContent = ""; renderHours();
  try {
    const rows = await run("getWeek", pin, weekOf);
    if (iso(weekStart) !== weekOf) return;
    const days = {}, extra = [];
    for (let i = 0; i < 7; i++) days[iso(addDays(weekStart, i))] = [];
    rows.forEach(r => {
      if (!days[r.date]) return;
      days[r.date].push({ client: r.client, service: r.service, hours: Number(r.hours) || 0 });
      const i = Math.round((fromIso(r.date) - weekStart) / 864e5);
      if (i >= 5 && !extra.includes(i)) extra.push(i);
    });
    // One client per week. Old weeks keep whoever they were for; new ones are the hourly client.
    const client = mainClient(days);
    Object.values(days).flat().forEach(j => { j.client = client; });
    week = { weekOf, days, extra, client };
    // Empty days start with the job from the day before.
    let prev = null;
    dayDates().forEach(d => { const k = iso(d); if (!days[k].length) days[k].push(blankJob(prev)); prev = days[k][days[k].length - 1]; });
    weekInvoices = invoices.filter(i => i.weekOf === weekOf && i.type === "Weekly hours");
    if (justSent && justSent.weekOf !== weekOf) justSent = null;
    renderHours();
  } catch (e) { showNotice(errText(e)); }
}

// ---------- saving ----------
function flatJobs() {
  const out = [];
  dayDates().forEach(d => { const date = iso(d); (week.days[date] || []).forEach(j => { if (j.hours > 0) out.push({ date, client: j.client, service: j.service, hours: j.hours }); }); });
  return out;
}
function scheduleSave() { dirty = true; $("savestate").textContent = "Saving…"; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 900); }
async function flush() {
  clearTimeout(saveTimer);
  if (saving) { await saving; }
  if (!dirty || !week) return;
  dirty = false;
  const weekOf = week.weekOf, jobs = flatJobs();
  saving = run("saveWeek", pin, weekOf, jobs).then(() => {
    $("savestate").textContent = "Saved " + new Date().toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
    if (jobs.length && !draftWeeks.includes(weekOf)) draftWeeks.push(weekOf);
    showNotice("");
  }).catch(e => { dirty = true; $("savestate").textContent = ""; showNotice("Not saved yet: " + errText(e)); })
    .finally(() => { saving = null; });
  await saving;
}

// ---------- maths ----------
function dayTotal(k) { return (week.days[k] || []).reduce((s, j) => s + (Number(j.hours) || 0), 0); }
function totalHours() { return week ? dayDates().reduce((s, d) => s + dayTotal(iso(d)), 0) : 0; }
function byClient() {
  const out = {};
  dayDates().forEach(d => (week.days[iso(d)] || []).forEach(j => {
    if (!(j.hours > 0)) return;
    out[j.client] = out[j.client] || { hours: 0, services: {} };
    out[j.client].hours += j.hours;
    out[j.client].services[j.service] = (out[j.client].services[j.service] || 0) + j.hours;
  }));
  return out;
}
function periodEnd() {
  const worked = dayDates().filter(d => dayTotal(iso(d)) > 0).map(iso);
  const fri = iso(addDays(weekStart, 4));
  const last = worked.sort().pop();
  return last && last > fri ? last : fri;
}

// ---------- render ----------
const CHEV = () => { const t = document.createElementNS("http://www.w3.org/2000/svg", "svg"); t.setAttribute("width", "16"); t.setAttribute("height", "16"); t.setAttribute("viewBox", "0 0 24 24"); t.setAttribute("aria-hidden", "true"); t.innerHTML = '<path d="m6 9.5 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'; return t; };
const SHORTDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function initials(name) { return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(""); }
// Placeholder job tiles until there are custom icons.
function jobTile(service) {
  const s = String(service || "").toLowerCase();
  const cls = s.includes("ceiling") ? "flat" : s.includes("tap") ? "tape" : s.includes("paint") ? "paint" : s.includes("drywall") ? "dry" : "";
  return el("span", { class: "ico " + cls, "aria-hidden": "true" }, s.includes("ceiling") ? "FC" : initials(service).slice(0, 1));
}
function fmtDay(d) { return d.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }); }

function locked() { return weekInvoices.length > 0 && !editing; }
function renderHours() {
  if (!S) return;
  weekInvoices = weekInvoices.map(i => invoiceById(i.id) || i);   // pick up changes made on the Invoices tab
  renderWeekHeader(); renderBanner(); renderDays(); renderAddDay(); renderSubmit(); renderLockFoot(); }

function renderWeekHeader() {
  const dates = dayDates();
  const thisMon = mondayOf(new Date()), diff = Math.round((weekStart - thisMon) / (7 * 864e5));
  $("weekfor").textContent = week ? "Hours · " + week.client : "Hours";
  $("weektitle").textContent = diff === 0 ? "This week" : diff === -1 ? "Last week" : diff === 1 ? "Next week" : "Week of " + fmtShort(weekStart);
  const last = dates[dates.length - 1];
  $("weeksub").textContent = fmtShort(dates[0]) + " – " + (last.getMonth() === dates[0].getMonth() ? last.getDate() : fmtShort(last)) + (last.getFullYear() !== new Date().getFullYear() ? ", " + last.getFullYear() : "");
}

function renderBanner() {
  const box = $("banner"); box.innerHTML = "";
  if (!week) return;
  if (justSent && justSent.weekOf === week.weekOf && !justSent.updated) {
    const nums = justSent.numbers.map(n => "#" + n).join(", ");
    box.append(el("div", { class: "banner done" },
      el("div", {}, el("b", {}, "Invoice " + nums + " made" + (justSent.emailed ? " and emailed to you." : ".")), " You're on the next week now."),
      el("div", { class: "row" }, el("button", { type: "button", class: "linkbtn", onclick: () => openInvoice(justSent.ids[0]) }, "See the invoice"))));
    return;
  }
  if (!weekInvoices.length) return;
  if (editing) {
    box.append(el("div", { class: "banner edit" }, "Changing sent hours. Press Update invoice at the bottom when you're done so the invoice and PDF match."));
    return;
  }
  const updated = justSent && justSent.updated && justSent.weekOf === week.weekOf;
  weekInvoices.forEach(inv => {
    const owed = inv.balance > 0.004, sent = isSent(inv);
    const when = sent ? (inv.sentOn || inv.issued) : inv.issued;
    box.append(el("section", { class: "sentbox", "aria-label": "Invoice " + inv.number },
      el("div", { class: "senthead" },
        el("span", { class: "ok", "aria-hidden": "true" }, "✓"),
        el("div", { class: "t" }, el("b", {}, "Invoice #" + inv.number + (updated ? " updated" : "")),
          el("small", {}, (sent ? "Sent to " : "Created for ") + inv.client + (when ? " · " + fmtDay(fromIso(when)) : "")))),
      el("div", { class: "owedline" }, el("div", {}, el("span", {}, owed ? "Owed" : "Paid in full"), " ", statusPill(inv)), el("b", {}, money(owed ? inv.balance : inv.total))),
      el("div", { class: "sentacts" },
        owed && !sent && hasDraft(inv) ? el("a", { class: "btn go wide", href: GMAIL_DRAFTS, target: "_blank", rel: "noopener" }, "Open Gmail") : null,
        owed && !sent && !hasDraft(inv) ? el("button", { type: "button", class: "btn go wide", onclick: () => markSentHere(inv) }, "Mark as sent") : null,
        owed && sent ? el("button", { type: "button", class: "btn go wide", onclick: () => openInvoice(inv.id, "", true) }, "Mark payment") : null,
        el("button", { type: "button", class: "btn soft wide", onclick: () => openInvoice(inv.id) }, "See invoice"))));
  });
}

async function markSentHere(inv) {
  try {
    const d = await run("markSent", pin, inv.id, iso(new Date()));
    upsert(invoices, d.invoice);
    weekInvoices = invoices.filter(i => i.weekOf === week.weekOf && i.type === "Weekly hours");
    renderHours();
  } catch (e) { showNotice(errText(e)); }
}

function renderLockFoot() {
  const box = $("lockfoot"); box.innerHTML = "";
  if (!week || !locked()) return;
  box.append(el("div", { class: "lockfoot" }, "These hours are locked. ",
    el("button", { type: "button", class: "linkbtn", onclick: () => { editing = true; justSent = null; renderHours(); } }, "Change hours")));
}

function renderDays() {
  const box = $("days"); box.innerHTML = "";
  if (!week) { box.append(el("div", { class: "notice" }, "Loading the week…")); return; }
  const todayIso = iso(new Date());
  dayIdx().forEach((i) => {
    const d = addDays(weekStart, i), k = iso(d), jobs = week.days[k], isToday = k === todayIso;
    if (locked()) {
      const worked = jobs.filter(j => j.hours > 0);
      worked.forEach(j => box.append(el("div", { class: "drow read" },
        jobTile(j.service),
        el("div", { class: "when" }, el("b", {}, fmtDay(d)), el("small", {}, j.service)),
        el("span", { class: "h" }, fmtHrs(j.hours)))));
      return;
    }
    jobs.forEach((j, idx) => box.append(jobRow(i, d, k, j, idx, isToday)));
  });
  if (locked() && !box.children.length) box.append(el("div", { class: "drow read" }, el("div", { class: "when" }, el("small", {}, "No hours this week."))));
}

function renderAddDay() {
  const box = $("addday"); box.innerHTML = "";
  if (!week || locked()) return;
  [5, 6].filter(i => !week.extra.includes(i)).forEach(i => box.append(
    el("button", { type: "button", onclick: () => {
      week.extra.push(i);
      const k = iso(addDays(weekStart, i)), fri = week.days[iso(addDays(weekStart, 4))] || [];
      if (!week.days[k].length) week.days[k].push(blankJob(fri[fri.length - 1]));
      renderHours();
    } }, "+ Add " + DAYNAMES[i])));
}

// Show "Remove day" on a weekend day only while it has no hours.
function syncRemove(k) { const b = document.querySelector('[data-rm="' + k + '"]'); if (b) b.hidden = dayTotal(k) > 0; }

function jobRow(i, d, k, j, idx, isToday) {
  const key = k + "-" + idx, weekend = i >= 5;
  const changed = () => { scheduleSave(); syncRemove(k); renderSubmit(); };

  // Job: small grey text that opens the list. Extra choices for the rare split day.
  const svcSel = el("select", { "aria-label": SHORTDAY[i] + " job", onchange: (e) => {
    const v = e.target.value;
    if (v === "__add") { week.days[k].push({ client: j.client, service: j.service, hours: 0 }); renderDays(); return; }
    j.service = v; changed(); renderDays();
  } });
  (S.services.includes(j.service) ? S.services : [...S.services, j.service]).forEach(s => svcSel.append(el("option", { value: s, selected: s === j.service }, s)));
  svcSel.append(el("optgroup", { label: "More" }, el("option", { value: "__add" }, "+ Another job this day")));
  const pickers = [el("label", { class: "jobpick" }, el("span", {}, j.service), CHEV(), svcSel)];

  const hrs = el("input", { type: "number", inputmode: "decimal", min: "0", max: "24", step: "0.25", value: j.hours || "", placeholder: "0", "aria-label": SHORTDAY[i] + " hours" });
  hrs.addEventListener("input", () => { let v = parseFloat(hrs.value); if (!isFinite(v) || v < 0) v = 0; if (v > 24) v = 24; j.hours = v; changed(); });
  const setHrs = (v) => { j.hours = Math.max(0, Math.min(24, v)); hrs.value = j.hours || ""; changed(); };

  const links = [];
  if (idx > 0) links.push(el("button", { type: "button", class: "linkbtn muted", onclick: () => { week.days[k].splice(idx, 1); scheduleSave(); renderDays(); renderSubmit(); } }, "Remove job"));
  if (weekend && idx === 0) links.push(el("button", { type: "button", class: "linkbtn muted", "data-rm": k, hidden: dayTotal(k) > 0, onclick: () => {
    if (dayTotal(k) > 0) return;   // only an empty weekend day can be removed
    week.extra = week.extra.filter(x => x !== i); week.days[k] = []; scheduleSave(); renderHours();
  } }, "Remove day"));

  const row = el("div", { class: "drow" + (idx > 0 ? " more" : "") + (isToday ? " today" : "") },
    el("div", { class: "when" },
      idx === 0 ? el("div", {}, el("b", {}, SHORTDAY[i]), el("span", { class: "date" }, fmtShort(d)), isToday ? el("span", { class: "tag" }, "Today") : null) : null,
      el("div", {}, pickers),
      links.length ? el("div", { class: "rowlinks" }, links) : null),
    el("div", { class: "step" },
      el("button", { type: "button", "aria-label": "Half hour less, " + SHORTDAY[i], onclick: () => setHrs((j.hours || 0) - 0.5) }, "−"),
      hrs,
      el("button", { type: "button", "aria-label": "Half hour more, " + SHORTDAY[i], onclick: () => setHrs((j.hours || 0) + 0.5) }, "+")));

  return row;
}

function sumCard() {
  const groups = byClient(), names = Object.keys(groups);
  const card = el("div", { class: "sumcard" });
  card.append(el("div", { class: "l" }, el("span", {}, "Hours"), el("b", {}, fmtHrs(totalHours()) + " hrs")));
  names.forEach(c => {
    const sub = cents(groups[c].hours * S.rate), tax = cents(sub * S.taxRate / 100), tot = cents(sub + tax);
    card.append(el("div", { class: "l" }, el("span", {}, fmtHrs(groups[c].hours) + " hrs × " + money(S.rate)), el("b", {}, money(sub))));
    card.append(el("div", { class: "l" }, el("span", {}, "HST " + S.taxRate + "%"), el("b", {}, money(tax))));
    card.append(el("div", { class: "l total" }, el("span", {}, "Total"), el("b", {}, money(tot))));
  });
  return card;
}

function renderSubmit() {
  const panel = $("submitpanel"), box = $("submitbox");
  box.innerHTML = "";
  if (!week) { panel.hidden = true; return; }
  panel.hidden = false;
  if (!Object.keys(byClient()).length) {
    if (locked()) { panel.hidden = true; return; }
    box.append(el("p", { class: "empty" }, "Add your hours above. When the week's done, make the invoice here."));
    return;
  }
  box.append(sumCard());
  if (locked()) return;
  const existingNums = weekInvoices.map(i => "#" + i.number);
  const names = Object.keys(byClient());
  if (!confirmOpen) {
    box.append(el("button", { class: "btn go wide", type: "button", style: "margin-top:14px", disabled: submitting, onclick: () => { confirmOpen = true; renderSubmit(); } },
      editing ? "Update invoice " + existingNums.join(", ") : "Create invoice"));
  } else {
    const fri = addDays(weekStart, 4); const early = new Date() < fri;
    const who = names.length === 1 ? names[0] : names.length + " clients";
    box.append(el("div", { class: "confirm", style: "margin-top:14px" },
      el("div", {}, (editing ? "Update the invoice for " : "Make the invoice for ") + fmtHrs(totalHours()) + " hrs to " + who + "? " +
        (editing ? "The PDF is replaced with the corrected one." : "The PDF is saved and emailed to you.") +
        (early && !editing ? " The week isn't over yet. You can't add hours after this unless you change them." : "")),
      el("div", { class: "row" },
        el("button", { class: "btn ghost", type: "button", onclick: () => { confirmOpen = false; renderSubmit(); } }, "Cancel"),
        el("button", { class: "btn go", type: "button", style: "height:52px", disabled: submitting, onclick: submitHours }, submitting ? "Working…" : (editing ? "Yes, update" : "Yes, create")))));
  }
  box.append(el("div", { class: "msg", id: "submitmsg", "aria-live": "polite" }));
}

async function submitHours() {
  if (submitting) return;
  submitting = true; renderSubmit();
  const say = (t, warn) => { const m = $("submitmsg"); if (m) { m.textContent = t; m.className = "msg" + (warn ? " warn" : ""); } };
  try {
    say("Saving hours…");
    await flush();
    say("Making the invoice…");
    const end = periodEnd();
    const res = await run("submitWeek", pin, week.weekOf, flatJobs(), iso(new Date()));
    S = res.settings;
    const made = [];
    for (const inv of res.invoices) {
      inv.type = "Weekly hours"; inv.periodEnd = end;
      say("Saving PDF #" + inv.number + "…");
      const r = await savePdf("invoice", inv, inv.lines);
      made.push({ id: inv.id, number: inv.number, emailed: r.emailed, draft: r.draft });
    }
    const wasEditing = editing;
    const sentWeek = week.weekOf;
    await loadState();
    editing = false; confirmOpen = false;
    const info = { numbers: made.map(m => m.number), ids: made.map(m => m.id), emailed: made.some(m => m.emailed), draft: made.some(m => m.draft) };
    weekInvoices = invoices.filter(i => i.weekOf === sentWeek && i.type === "Weekly hours");
    if (wasEditing) {
      justSent = Object.assign({ weekOf: sentWeek, updated: true }, info);
    } else {
      // Hours stays on this week (now locked). Show the new invoice so he can check it and send it.
      justSent = null;
      submitting = false; renderHours();
      const nums = info.numbers.map(n => "#" + n).join(", ");
      await openInvoice(info.ids[0], "Invoice " + nums + " created" + (info.draft ? ". Your email is waiting in Gmail drafts." : info.emailed ? " and the PDF emailed to you." : "."));
      return;
    }
  } catch (e) {
    say(errText(e) + " Nothing was lost — your hours are saved. Press submit again.", true);
    try { await loadState(); weekInvoices = invoices.filter(i => i.weekOf === week.weekOf && i.type === "Weekly hours"); } catch {}
  } finally {
    submitting = false; renderHours();
  }
}

// ---------- navigation ----------
async function go(delta) { await flush(); justSent = null; weekStart = addDays(weekStart, 7 * delta); await loadWeek(); toTop(); }
async function openWeek(w) { await flush(); justSent = null; showTab("hours"); weekStart = fromIso(w); await loadWeek(); toTop(); }
$("prev").addEventListener("click", () => go(-1));
$("next").addEventListener("click", () => go(1));
