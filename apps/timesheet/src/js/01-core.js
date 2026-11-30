// Shared state, server calls, helpers, tabs and start-up.
// All parts are joined inside one function by the build, so they share these names.

const LOGO_WHITE = "%%LOGO_WHITE%%";
const LOGO_RATIO = %%LOGO_RATIO%%;
const DAYNAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const UNITS = [
  { v: "Flat", label: "Flat price" },
  { v: "Hours", label: "Hours" },
  { v: "Sq ft", label: "Sq ft" },
  { v: "Each", label: "Each" }
];
const METHODS = ["e-Transfer", "Cheque", "Cash", "Other"];
const TABS = ["home", "hours", "invoices", "estimates"];

let pin = "";
let S = null;            // settings from Notion
let clients = [];        // [{ name, email, phone, address, billing }]
let invoices = [];       // invoice summaries
let estimates = [];      // estimate summaries
let draftWeeks = [];     // weeks with hours not yet invoiced
let tab = "home";

const $ = (id) => document.getElementById(id);
const run = (fn, ...args) => new Promise((res, rej) => {
  if (!window.google || !google.script) return rej(new Error("OFFLINE"));
  google.script.run.withSuccessHandler(res).withFailureHandler(rej)[fn](...args);
});

// ---------- dates & money ----------
function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function fromIso(s) { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function today0() { const t = new Date(); t.setHours(0, 0, 0, 0); return t; }
function fmtShort(d) { return d.toLocaleDateString("en-CA", { month: "short", day: "numeric" }); }
function fmtMed(d) { return d.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }); }
function fmtMonth(d) { return d.toLocaleDateString("en-CA", { month: "long", year: "numeric" }); }
function fmtHrs(n) { return (Math.round(n * 100) / 100).toString(); }
function fmtQty(n) { return (Math.round(n * 100) / 100).toLocaleString("en-CA"); }
function money(n) { return "$" + Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function cents(n) { return Math.round(n * 100) / 100; }
function num(v) { const n = parseFloat(String(v).replace(/[^0-9.\-]/g, "")); return isFinite(n) ? n : 0; }

// ---------- DOM ----------
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
function backLink(label, onclick) { return el("button", { type: "button", class: "back", onclick }, "‹ " + label); }
// Gradient header used by the redesigned tabs. { eyebrow | back: {label, onclick}, title, sub, side }
function hero(h) {
  return el("header", { class: "hero" },
    h.back ? el("button", { type: "button", class: "heroback", onclick: h.back.onclick }, "‹ " + h.back.label) : el("div", { class: "eyebrow" }, h.eyebrow || ""),
    el("div", { class: "weekrow" }, el("div", {}, el("h1", {}, h.title), h.sub ? el("div", { class: "dates" }, h.sub) : null), h.side || null));
}
function pagehead(title, extra) { return el("div", { class: "pagehead" }, el("h1", {}, title), extra || null); }
function showNotice(msg) { const n = $("notice"); n.textContent = msg; n.hidden = !msg; }
function field(label, input, cls) {
  if (!input.id) input.id = "f" + Math.random().toString(36).slice(2, 9);
  return el("div", { class: "field" + (cls ? " " + cls : "") }, el("label", { for: input.id }, label), input);
}
function seg(options, value, onpick, label) {
  return el("div", { class: "seg", role: "group", "aria-label": label || "Show" },
    options.map(o => el("button", { type: "button", "aria-pressed": String(o.v === value), onclick: () => onpick(o.v) }, o.label)));
}
function errText(e) {
  const m = String(e && (e.message || e) || "");
  if (m.includes("WRONG_PIN")) return "That PIN didn't match. Check App PIN in the Settings database in Notion.";
  if (m.includes("NO_HOURS")) return "There are no hours to submit for this week.";
  if (m.includes("NO_LINES")) return "Add at least one line with a price.";
  if (m.includes("NO_CLIENT")) return "Pick a client first.";
  if (m.includes("NO_AMOUNT")) return "Enter how much you got paid.";
  if (m.includes("SETUP:")) return m.slice(m.indexOf("SETUP:") + 7);
  if (m.includes("OFFLINE")) return "No connection. Check your signal and try again.";
  return "Something went wrong saving to Notion. Try again in a moment.";
}
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} }
function toTop() { window.scrollTo({ top: 0 }); }

// ---------- records ----------
function hourlyClients() {
  const list = clients.filter(c => c.billing !== "By the job").map(c => c.name);
  return list.length ? list : ["Stipple Be Gone"];
}
function clientInfo(name) { return clients.find(c => c.name === name) || null; }
function upsert(list, rec) { const i = list.findIndex(x => x.id === rec.id); if (i >= 0) list[i] = rec; else list.push(rec); }
function invoiceById(id) { return invoices.find(i => i.id === id) || null; }
function estimateById(id) { return estimates.find(e => e.id === id) || null; }
function isLate(inv) { return inv.balance > 0.004 && inv.due && today0() > fromIso(inv.due); }
function owing() { return invoices.filter(i => i.balance > 0.004); }

// Totals for lines in the editor (same maths as the server).
function lineAmount(l) { const qty = l.unit === "Flat" ? 1 : num(l.qty); return cents(qty * num(l.price)); }
function totalsOf(lines) {
  const subtotal = cents(lines.reduce((a, l) => a + lineAmount(l), 0));
  const tax = cents(subtotal * S.taxRate / 100);
  return { subtotal, tax, total: cents(subtotal + tax) };
}

// ---------- loading ----------
async function boot() {
  pin = lsGet("jmpro:pin") || "";
  try {
    await loadState();
    enterApp();
  } catch (e) {
    $("loading").hidden = true;
    if (String(e && e.message).includes("WRONG_PIN")) { $("gate").hidden = false; $("pin").focus(); if (pin) $("pinmsg").textContent = "Enter the PIN again."; }
    else { $("loading").hidden = false; $("loading").textContent = errText(e); }
  }
}

async function enterApp() {
  $("loading").hidden = true; $("gate").hidden = true; $("app").hidden = false; $("tabbar").hidden = false;
  const saved = lsGet("jmpro:tab");
  showTab(TABS.includes(saved) ? saved : "home");
  weekStart = startWeek();
  await loadWeek();
}

async function loadState() {
  const st = await run("getState", pin);
  S = st.settings; clients = st.clients || []; invoices = st.invoices || []; estimates = st.estimates || []; draftWeeks = st.draftWeeks || [];
  renderBadges();
  renderTab();
}

function renderBadges() {
  const badge = $("unpaidbadge");
  const n = owing().length;
  badge.textContent = n; badge.hidden = !n;
}

// ---------- tabs ----------
function renderTab() {
  if (!S) return;
  if (tab === "home") renderHome();
  if (tab === "hours" && week) renderHours();
  if (tab === "invoices") renderInvoices();
  if (tab === "estimates") renderEstimates();
}

function showTab(t) {
  if (tab === "hours" && t !== "hours") flush();
  tab = t;
  document.body.dataset.tab = t;
  lsSet("jmpro:tab", t);
  TABS.forEach(x => {
    $("tab-" + x).hidden = x !== t;
    $("tabbtn-" + x).setAttribute("aria-selected", String(x === t));
  });
  renderTab();
  toTop();
}

TABS.forEach(t => $("tabbtn-" + t).addEventListener("click", () => {
  // Tapping the tab you're on goes back to its list.
  if (t === tab && t === "invoices") invView = { name: "list" };
  if (t === tab && t === "estimates") estView = { name: "list" };
  showTab(t);
}));
// Coming back from Gmail: refresh, so an invoice he just sent shows as Sent.
const GMAIL_DRAFTS = "https://mail.google.com/mail/#drafts";
function hasDraft(inv) { return !!(S && S.gmailDrafts && inv && inv.gmail); }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { flush(); return; }
  if (pin && invoices.some(i => i.status === "Created" && hasDraft(i))) loadState().then(() => {
    if (invDetail && invoiceById(invDetail.invoice.id)) { invDetail.invoice = invoiceById(invDetail.invoice.id); renderTab(); }
  }).catch(() => {});
});

$("gate").addEventListener("submit", async (e) => {
  e.preventDefault();
  pin = $("pin").value.trim();
  $("pinmsg").textContent = "Checking…";
  try {
    await loadState();
    lsSet("jmpro:pin", pin);
    enterApp();
  } catch (err) { $("pinmsg").textContent = errText(err); }
});

// Make a PDF in the browser and save it (Drive + Notion + email copy).
async function savePdf(kind, rec, lines, say) {
  say && say("Saving the PDF…");
  const doc = kind === "estimate" ? buildPdf(estimatePdfData(rec, lines)) : buildPdf(invoicePdfData(rec, lines));
  const b64 = doc.output("datauristring").split(",")[1];
  const name = kind === "estimate" ? "ESTIMATE_" + rec.label : "INVOICE_" + rec.number;
  const filename = name + "_" + S.business.replace(/[^A-Za-z0-9]+/g, "_") + ".pdf";
  return run("attachPdf", pin, kind, rec.id, b64, filename);
}
