/**
 * JM Pro Finishing — Hours, Invoices & Estimates (Notion edition)
 *
 * The app is served by Google Apps Script (free). All records live in Notion:
 *   Clients · Time Entries · Invoices · Estimates · Line Items · Payments · Settings
 * PDFs are attached to each Notion invoice/estimate and also saved to a Google Drive folder.
 *
 * New install:
 *   1. Project Settings → Script properties: add NOTION_TOKEN and NOTION_PAGE.
 *   2. Choose `setup` in the function menu and press Run.
 *   3. Deploy → New deployment → Web app.
 *
 * Existing install (before estimates): choose `upgrade` and press Run once. It only ADDS
 * databases, columns and settings; it never renames or deletes anything.
 */

const NOTION_VERSION = '2026-03-11';
const DAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MON_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const UNITS = ['Flat', 'Hours', 'Sq ft', 'Each'];
const METHODS = ['e-Transfer', 'Cheque', 'Cash', 'Other'];
const EST_STATUSES = ['Draft', 'Sent', 'Accepted', 'Declined'];
const SETTINGS_CACHE_SECONDS = 600;

// Labels in the Settings database (column "Setting").
const S_KEYS = {
  business: 'Business name',
  address: 'Address',
  rate: 'Hourly rate',
  taxRate: 'HST %',
  hstNumber: 'HST number',
  nextInvoice: 'Next invoice #',
  termsDays: 'Payment terms (days)',
  payment: 'How to pay',
  lateNote: 'Late payment note',
  services: 'Services',
  emailTo: 'Email invoices to',
  pin: 'App PIN',
  nextEstimate: 'Next estimate #',
  estimateDays: 'Estimate valid (days)',
  estimateTerms: 'Estimate terms',
  estimateLate: 'Estimate late payment note',
  sqftPaint: 'Painting price per sq ft',
  gmailDrafts: 'Gmail drafts',
  etransfer: 'E-transfer email',
  signature: 'Email signature',
  weekSubject: 'Email: weekly invoice subject',
  weekBody: 'Email: weekly invoice message',
  jobSubject: 'Email: job invoice subject',
  jobBody: 'Email: job invoice message',
  estSubject: 'Email: estimate subject',
  estBody: 'Email: estimate message'
};

const NEW_SETTINGS = [
  [S_KEYS.nextEstimate, '1'],
  [S_KEYS.estimateDays, '30'],
  [S_KEYS.estimateTerms, 'Prices include labour and materials. A deposit is due to start the job; the amount and payment schedule are as agreed.'],
  [S_KEYS.estimateLate, 'Overdue balances are charged interest at 1.5% per month (18% per year).'],
  [S_KEYS.sqftPaint, '3.75'],
  // Gmail drafts to clients (only when the app runs under his Google account; see docs/move-to-his-account.md).
  // In the messages, {client} {number} {week} {dates} {etransfer} {first_name} are filled in.
  // {week} = the Monday ("Nov 30"); {dates} = Monday to Friday ("Nov 30 – Dec 4").
  [S_KEYS.gmailDrafts, 'Off'],
  [S_KEYS.etransfer, ''],
  [S_KEYS.signature, ''],
  [S_KEYS.weekSubject, 'Invoice #{number} for the week of {week}'],
  [S_KEYS.weekBody, "Hi {client},\n\nHere's the invoice for the week of {dates}.\n\nPlease send an e-transfer to {etransfer}.\n\nThanks,\n{first_name}"],
  [S_KEYS.jobSubject, 'Your invoice from JM Pro Finishing'],
  [S_KEYS.jobBody, "Hi {client},\n\nHere's the invoice for the job. You can send me an e-transfer to {etransfer}.\n\nIf you have any questions, feel free to reply to this email.\n\nThanks,\n{first_name}"],
  [S_KEYS.estSubject, 'Your estimate from JM Pro Finishing'],
  [S_KEYS.estBody, "Hi {client},\n\nThank you for the opportunity to come take a look at the job. Here's the estimate for the project.\n\nIf you have any questions or want to go over any part of it, just let me know. I'm happy to walk you through it or make changes.\n\nLooking forward to working with you,\n{first_name}"]
];

/* ------------------------------------------------------------------ */
/* Web app                                                             */
/* ------------------------------------------------------------------ */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('JM Pro Finishing')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* ------------------------------------------------------------------ */
/* Notion API                                                          */
/* ------------------------------------------------------------------ */

function props_() { return PropertiesService.getScriptProperties(); }

function token_() {
  const t = props_().getProperty('NOTION_TOKEN');
  if (!t) throw new Error('SETUP: Add NOTION_TOKEN under Project Settings → Script properties.');
  return t.trim();
}

function notion_(method, path, body) {
  const opts = {
    method: method,
    muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token_(), 'Notion-Version': NOTION_VERSION }
  };
  if (body !== undefined) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(body); }
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = UrlFetchApp.fetch('https://api.notion.com/v1' + path, opts);
    const code = res.getResponseCode();
    if (code === 429 || code >= 500) { Utilities.sleep(800 * (attempt + 1)); continue; }
    const json = JSON.parse(res.getContentText() || '{}');
    if (code >= 300) throw new Error('NOTION ' + code + ': ' + (json.message || res.getContentText()));
    return json;
  }
  throw new Error('NOTION busy: try again in a minute.');
}

function queryAll_(dsId, filter, sorts) {
  const out = [];
  let cursor;
  do {
    const body = { page_size: 100 };
    if (filter) body.filter = filter;
    if (sorts) body.sorts = sorts;
    if (cursor) body.start_cursor = cursor;
    const r = notion_('post', '/data_sources/' + dsId + '/query', body);
    (r.results || []).forEach(p => out.push(p));
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  return out;
}

function createPage_(dsId, properties) {
  return notion_('post', '/pages', { parent: { type: 'data_source_id', data_source_id: dsId }, properties: properties });
}
function getPage_(id) { return notion_('get', '/pages/' + id); }
function updatePage_(id, properties) { return notion_('patch', '/pages/' + id, { properties: properties }); }
function trashPage_(id) { return notion_('patch', '/pages/' + id, { in_trash: true }); }

// Property builders
const P = {
  title: s => ({ title: [{ type: 'text', text: { content: String(s || '') } }] }),
  text: s => ({ rich_text: s ? [{ type: 'text', text: { content: String(s).slice(0, 1900) } }] : [] }),
  num: n => ({ number: n === null || n === undefined || n === '' ? null : Number(n) }),
  date: d => ({ date: d ? { start: d } : null }),
  select: s => ({ select: s ? { name: String(s).replace(/,/g, ' ') } : null }),
  rel: ids => ({ relation: (ids || []).filter(Boolean).map(id => ({ id: id })) }),
  url: u => ({ url: u || null }),
  email: e => ({ email: e ? String(e).trim() : null }),
  phone: s => ({ phone_number: s ? String(s).trim() : null }),
  check: b => ({ checkbox: !!b })
};

// Property readers
function readProp_(page, name) {
  const p = (page.properties || {})[name];
  if (!p) return null;
  switch (p.type) {
    case 'title': return (p.title || []).map(t => t.plain_text || (t.text && t.text.content) || '').join('');
    case 'rich_text': return (p.rich_text || []).map(t => t.plain_text || (t.text && t.text.content) || '').join('');
    case 'number': return p.number;
    case 'date': return p.date ? String(p.date.start).slice(0, 10) : '';
    case 'select': return p.select ? p.select.name : '';
    case 'relation': return (p.relation || []).map(r => r.id);
    case 'url': return p.url || '';
    case 'email': return p.email || '';
    case 'phone_number': return p.phone_number || '';
    case 'checkbox': return !!p.checkbox;
    default: return null;
  }
}

/* ------------------------------------------------------------------ */
/* One-time setup & upgrade                                            */
/* ------------------------------------------------------------------ */

function pageIdFrom_(s) {
  const m = String(s || '').replace(/-/g, '').match(/([0-9a-f]{32})(?:\?|$|#)/i) || String(s || '').replace(/-/g, '').match(/([0-9a-f]{32})/i);
  if (!m) throw new Error('SETUP: NOTION_PAGE should be the link to your JM Pro Finishing page in Notion.');
  const h = m[1];
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

function createDb_(parentId, title, icon, properties) {
  const body = {
    parent: { type: 'page_id', page_id: parentId },
    title: [{ type: 'text', text: { content: title } }],
    icon: { type: 'emoji', emoji: icon },
    initial_data_source: { properties: properties }
  };
  let db;
  try { db = notion_('post', '/databases', body); }
  catch (e) {
    // Retry with plain number formats in case a format name is refused.
    const plain = JSON.parse(JSON.stringify(properties));
    Object.keys(plain).forEach(k => { if (plain[k].number) plain[k].number = {}; });
    body.initial_data_source.properties = plain;
    db = notion_('post', '/databases', body);
  }
  const ds = (db.data_sources || [])[0];
  if (!ds) throw new Error('SETUP: Notion created "' + title + '" but returned no data source.');
  return ds.id;
}

function dsProps_(dsId) { return notion_('get', '/data_sources/' + dsId).properties || {}; }

function addRelation_(fromDs, propName, toDs, reverseName) {
  if (dsProps_(fromDs)[propName]) return;   // already there (upgrade can be re-run)
  const variants = [
    { data_source_id: toDs, type: 'dual_property', dual_property: {} },
    { data_source_id: toDs, dual_property: {} }
  ];
  let ok = false, lastErr;
  for (const v of variants) {
    try { notion_('patch', '/data_sources/' + fromDs, { properties: { [propName]: { relation: v } } }); ok = true; break; }
    catch (e) { lastErr = e; }
  }
  if (!ok) throw lastErr;
  // Give the matching column on the other side a friendly name.
  try {
    const ds = notion_('get', '/data_sources/' + fromDs);
    const rel = ds.properties[propName] && ds.properties[propName].relation;
    const synced = rel && rel.dual_property && rel.dual_property.synced_property_name;
    if (synced && synced !== reverseName) notion_('patch', '/data_sources/' + toDs, { properties: { [synced]: { name: reverseName } } });
  } catch (e) { Logger.log('Could not rename reverse relation: ' + e.message); }
}

// Add columns that are missing. Never changes columns that already exist.
function addColumns_(dsId, columns) {
  const have = dsProps_(dsId);
  const add = {};
  Object.keys(columns).forEach(k => { if (!have[k]) add[k] = columns[k]; });
  if (Object.keys(add).length) notion_('patch', '/data_sources/' + dsId, { properties: add });
}

function setup() {
  const sp = props_();
  token_();
  const pageId = pageIdFrom_(sp.getProperty('NOTION_PAGE'));
  const money = { number: { format: 'canadian_dollar' } };

  if (!sp.getProperty('DS_SETTINGS')) {
    const settings = createDb_(pageId, 'Settings', '⚙️', { 'Setting': { title: {} }, 'Value': { rich_text: {} } });
    const pin = String(Math.floor(1000 + Math.random() * 9000));
    [
      [S_KEYS.business, 'JM Pro Finishing'],
      [S_KEYS.address, 'Street address\nCity, ON  A1A 1A1'],   // real value lives in Notion Settings
      [S_KEYS.rate, '35'],
      [S_KEYS.taxRate, '13'],
      [S_KEYS.hstNumber, ''],   // real value lives in Notion Settings
      [S_KEYS.nextInvoice, '162'],
      [S_KEYS.termsDays, '30'],
      [S_KEYS.payment, ''],
      [S_KEYS.lateNote, ''],
      [S_KEYS.services, 'Flat ceiling, Taping, Painting, Drywall repairs'],
      [S_KEYS.emailTo, ''],
      [S_KEYS.pin, pin]
    ].forEach(([k, v]) => createPage_(settings, { 'Setting': P.title(k), 'Value': P.text(v) }));
    sp.setProperty('DS_SETTINGS', settings);
  }

  if (!sp.getProperty('DS_CLIENTS')) {
    const clients = createDb_(pageId, 'Clients', '🏠', {
      'Name': { title: {} }, 'Email': { email: {} }, 'Phone': { phone_number: {} },
      'Address': { rich_text: {} }, 'Notes': { rich_text: {} }
    });
    createPage_(clients, { 'Name': P.title('Stipple Be Gone') });
    sp.setProperty('DS_CLIENTS', clients);
  }

  if (!sp.getProperty('DS_INVOICES')) {
    const inv = createDb_(pageId, 'Invoices', '🧾', {
      'Invoice': { title: {} },
      'Number': { number: {} },
      'Week of': { date: {} }, 'Issue date': { date: {} }, 'Due date': { date: {} },
      'Hours': { number: {} }, 'Rate': money, 'Subtotal': money, 'HST': money, 'Total': money,
      'Status': { select: { options: [{ name: 'Created', color: 'gray' }, { name: 'Sent', color: 'yellow' }, { name: 'Part paid', color: 'orange' }, { name: 'Paid', color: 'green' }] } },
      'Sent on': { date: {} },
      'Paid on': { date: {} },
      'PDF': { files: {} }, 'PDF link': { url: {} }
    });
    sp.setProperty('DS_INVOICES', inv);
    addRelation_(inv, 'Client', sp.getProperty('DS_CLIENTS'), 'Invoices');
    try {
      notion_('patch', '/data_sources/' + inv, { properties: { 'Payment': { formula: {
        expression: 'if(prop("Status") == "Paid", "Paid", if(empty(prop("Due date")), "Open", if(now() > prop("Due date"), "Overdue", "Open")))'
      } } } });
    } catch (e) { Logger.log('Skipped Payment formula: ' + e.message); }
  }

  if (!sp.getProperty('DS_TIME')) {
    const svc = 'Flat ceiling, Taping, Painting, Drywall repairs'.split(', ').map(n => ({ name: n }));
    const time = createDb_(pageId, 'Time Entries', '⏱️', {
      'Entry': { title: {} }, 'Date': { date: {} }, 'Week of': { date: {} },
      'Service': { select: { options: svc } }, 'Hours': { number: {} }
    });
    sp.setProperty('DS_TIME', time);
    addRelation_(time, 'Client', sp.getProperty('DS_CLIENTS'), 'Time entries');
    addRelation_(time, 'Invoice', sp.getProperty('DS_INVOICES'), 'Time entries');
  }

  if (!sp.getProperty('FOLDER_ID')) {
    sp.setProperty('FOLDER_ID', DriveApp.createFolder('JM Pro Finishing - Invoices').getId());
  }

  upgrade();
  Logger.log('Setup done. Open the Settings database in Notion to see the App PIN.');
}

/**
 * Adds estimates, line items, payments and one-off invoices to an existing install.
 * Safe to run more than once. Only adds; never renames or deletes.
 */
function upgrade() {
  const sp = props_();
  token_();
  const pageId = pageIdFrom_(sp.getProperty('NOTION_PAGE'));
  const money = { number: { format: 'canadian_dollar' } };
  const opts = (names, colors) => ({ select: { options: names.map((n, i) => ({ name: n, color: (colors || [])[i] || 'default' })) } });
  const INV = ds_('DS_INVOICES'), CLI = ds_('DS_CLIENTS');

  // 1. New settings (existing values are left alone).
  const s = settings_(true);
  NEW_SETTINGS.forEach(([k, v]) => { if (!s._pages[k]) writeSetting_(s, k, v); });

  // 2. New columns on existing databases.
  addColumns_(CLI, { 'Billing': opts(['Hourly', 'By the job'], ['blue', 'purple']) });
  addColumns_(INV, {
    'Type': opts(['Weekly hours', 'One-off', 'From estimate'], ['blue', 'purple', 'green']),
    'Job address': { rich_text: {} },
    'Notes': { rich_text: {} },
    'Amount paid': money,
    'Sent on': { date: {} },
    'Gmail draft': { rich_text: {} }
  });

  // 3. Estimates.
  if (!sp.getProperty('DS_ESTIMATES')) {
    sp.setProperty('DS_ESTIMATES', createDb_(pageId, 'Estimates', '📐', {
      'Estimate': { title: {} },
      'Number': { number: {} },
      'Job address': { rich_text: {} },
      'Issue date': { date: {} }, 'Valid until': { date: {} },
      'Status': opts(EST_STATUSES, ['gray', 'yellow', 'green', 'red']),
      'Subtotal': money, 'HST': money, 'Total': money,
      'Notes': { rich_text: {} },
      'Late terms': { checkbox: {} },
      'PDF': { files: {} }, 'PDF link': { url: {} }
    }));
  }
  const EST = ds_('DS_ESTIMATES');
  addColumns_(EST, { 'Gmail draft': { rich_text: {} } });
  addRelation_(EST, 'Client', CLI, 'Estimates');
  addRelation_(INV, 'Estimate', EST, 'Invoices');

  // 4. Line items (shared by invoices and estimates).
  if (!sp.getProperty('DS_LINES')) {
    sp.setProperty('DS_LINES', createDb_(pageId, 'Line Items', '📋', {
      'Line': { title: {} },
      'Service': { select: {} },
      'Qty': { number: {} },
      'Unit': opts(UNITS),
      'Unit price': money,
      'Amount': money,
      'Order': { number: {} }
    }));
  }
  const LINES = ds_('DS_LINES');
  addRelation_(LINES, 'Invoice', INV, 'Line items');
  addRelation_(LINES, 'Estimate', EST, 'Line items');

  // 5. Payments.
  if (!sp.getProperty('DS_PAYMENTS')) {
    sp.setProperty('DS_PAYMENTS', createDb_(pageId, 'Payments', '💵', {
      'Payment': { title: {} },
      'Amount': money,
      'Date': { date: {} },
      'Method': opts(METHODS, ['green', 'blue', 'yellow', 'gray'])
    }));
  }
  addRelation_(ds_('DS_PAYMENTS'), 'Invoice', INV, 'Payments');

  sp.setProperty('SCHEMA', '2');
  CacheService.getScriptCache().remove('settings');
  Logger.log('Upgrade done: Estimates, Line Items and Payments are in Notion.');
}

/* ------------------------------------------------------------------ */
/* One-time cleanup                                                    */
/* ------------------------------------------------------------------ */

const START_INVOICE_AT = 162;

/**
 * DESTRUCTIVE. Deletes every invoice in Notion, the hours that were billed on them, and
 * their PDFs in Drive, then sets the next invoice number to START_INVOICE_AT.
 * Hours that were never submitted are kept. Everything goes to the trash,
 * where Notion and Google Drive keep it for 30 days. Do not run without Veronica asking.
 */
function clearOldInvoices() {
  const s = settings_(true);
  const cm = clientsMap_();
  const invs = invoices_(cm);
  let entries = 0, pdfs = 0;
  invs.forEach(inv => {
    queryAll_(ds_('DS_TIME'), { property: 'Invoice', relation: { contains: inv.id } })
      .forEach(p => { trashPage_(p.id); entries++; });
    const fileId = (String(inv.pdf).match(/\/d\/([A-Za-z0-9_-]+)/) || [])[1];
    if (fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); pdfs++; } catch (e) {} }
    trashPage_(inv.id);
  });
  writeSetting_(s, S_KEYS.nextInvoice, START_INVOICE_AT);
  Logger.log('Deleted ' + invs.length + ' invoice(s) (' + invs.map(i => '#' + i.number).join(', ') + '), '
    + entries + ' billed time entr' + (entries === 1 ? 'y' : 'ies') + ' and ' + pdfs + ' PDF(s). Next invoice number: ' + START_INVOICE_AT + '.');
}

/* ------------------------------------------------------------------ */
/* Settings & clients                                                  */
/* ------------------------------------------------------------------ */

function ds_(key) {
  const id = props_().getProperty(key);
  if (!id) throw new Error(key === 'DS_ESTIMATES' || key === 'DS_LINES' || key === 'DS_PAYMENTS'
    ? 'SETUP: In Apps Script, choose upgrade in the function menu and press Run once.'
    : 'SETUP: run setup first.');
  return id;
}

// Settings are cached for a few minutes so each tap doesn't re-read Notion.
// Pass fresh=true when the exact current value matters (numbering, app start).
function settingsPages_(fresh) {
  const cache = CacheService.getScriptCache();
  if (!fresh) {
    const hit = cache.get('settings');
    if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  }
  const map = {};
  queryAll_(ds_('DS_SETTINGS')).forEach(p => { const k = String(readProp_(p, 'Setting') || '').trim(); if (k) map[k] = { id: p.id, value: readProp_(p, 'Value') || '' }; });
  cache.put('settings', JSON.stringify(map), SETTINGS_CACHE_SECONDS);
  return map;
}

function settings_(fresh) {
  const m = settingsPages_(fresh);
  const v = k => (m[k] ? m[k].value : '');
  const num = (k, d) => { const n = parseFloat(String(v(k)).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : d; };
  const dflt = k => (NEW_SETTINGS.find(r => r[0] === k) || [])[1] || '';
  return {
    business: v(S_KEYS.business) || 'JM Pro Finishing',
    address: v(S_KEYS.address),
    rate: num(S_KEYS.rate, 35),
    taxRate: num(S_KEYS.taxRate, 13),
    hstNumber: v(S_KEYS.hstNumber),
    nextInvoice: Math.round(num(S_KEYS.nextInvoice, 1)),
    termsDays: Math.round(num(S_KEYS.termsDays, 30)),
    payment: v(S_KEYS.payment),
    lateNote: v(S_KEYS.lateNote),
    services: String(v(S_KEYS.services) || 'Flat ceiling, Taping, Painting, Drywall repairs').split(',').map(s => s.trim()).filter(Boolean),
    emailTo: v(S_KEYS.emailTo),
    pin: v(S_KEYS.pin),
    nextEstimate: Math.round(num(S_KEYS.nextEstimate, 1)),
    estimateDays: Math.round(num(S_KEYS.estimateDays, 30)),
    estimateTerms: m[S_KEYS.estimateTerms] ? v(S_KEYS.estimateTerms) : dflt(S_KEYS.estimateTerms),
    estimateLate: m[S_KEYS.estimateLate] ? v(S_KEYS.estimateLate) : dflt(S_KEYS.estimateLate),
    sqftPaint: num(S_KEYS.sqftPaint, 3.75),
    gmailDrafts: /^(on|yes|true)$/i.test(String(v(S_KEYS.gmailDrafts)).trim()),
    // The e-transfer address: its own setting, or the first email in "How to pay".
    etransfer: v(S_KEYS.etransfer) || ((String(v(S_KEYS.payment)).match(/[^\s@]+@[^\s@]+\.[a-z]{2,}/i) || [])[0] || ''),
    signature: v(S_KEYS.signature),
    tpl: {
      week: [m[S_KEYS.weekSubject] ? v(S_KEYS.weekSubject) : dflt(S_KEYS.weekSubject), m[S_KEYS.weekBody] ? v(S_KEYS.weekBody) : dflt(S_KEYS.weekBody)],
      job: [m[S_KEYS.jobSubject] ? v(S_KEYS.jobSubject) : dflt(S_KEYS.jobSubject), m[S_KEYS.jobBody] ? v(S_KEYS.jobBody) : dflt(S_KEYS.jobBody)],
      estimate: [m[S_KEYS.estSubject] ? v(S_KEYS.estSubject) : dflt(S_KEYS.estSubject), m[S_KEYS.estBody] ? v(S_KEYS.estBody) : dflt(S_KEYS.estBody)]
    },
    _pages: m
  };
}

function writeSetting_(s, label, value) {
  const page = s._pages[label];
  if (page) { updatePage_(page.id, { 'Value': P.text(String(value)) }); page.value = String(value); }
  else {
    const p = createPage_(ds_('DS_SETTINGS'), { 'Setting': P.title(label), 'Value': P.text(String(value)) });
    s._pages[label] = { id: p.id, value: String(value) };
  }
  CacheService.getScriptCache().put('settings', JSON.stringify(s._pages), SETTINGS_CACHE_SECONDS);
}

function auth_(pin, fresh) {
  const s = settings_(fresh);
  if (s.pin && String(pin || '').trim() !== String(s.pin).trim()) {
    if (!fresh) return auth_(pin, true);   // PIN may have just been changed in Notion
    throw new Error('WRONG_PIN');
  }
  return s;
}

function publicSettings_(s) {
  return {
    business: s.business, address: s.address, rate: s.rate, taxRate: s.taxRate, hstNumber: s.hstNumber,
    nextInvoice: s.nextInvoice, termsDays: s.termsDays, payment: s.payment, lateNote: s.lateNote,
    services: s.services, emailsCopy: !!s.emailTo,
    nextEstimate: s.nextEstimate, estimateDays: s.estimateDays, estimateTerms: s.estimateTerms,
    estimateLate: s.estimateLate, sqftPaint: s.sqftPaint, gmailDrafts: s.gmailDrafts
  };
}

function clientsMap_() {
  const byName = {}, byId = {}, names = [], list = [];
  queryAll_(ds_('DS_CLIENTS'), null, [{ timestamp: 'created_time', direction: 'ascending' }]).forEach(p => {
    const n = String(readProp_(p, 'Name') || '').trim(); if (!n) return;
    byName[n] = p.id; byId[p.id] = n; names.push(n);
    list.push({
      id: p.id, name: n, email: readProp_(p, 'Email') || '', phone: readProp_(p, 'Phone') || '',
      address: readProp_(p, 'Address') || '', billing: readProp_(p, 'Billing') || 'Hourly'
    });
  });
  return { byName, byId, names, list };
}

function clientId_(cm, name, billing) {
  if (cm.byName[name]) return cm.byName[name];
  const props = { 'Name': P.title(name) };
  if (billing) props['Billing'] = P.select(billing);
  const p = createPage_(ds_('DS_CLIENTS'), props);
  cm.byName[name] = p.id; cm.byId[p.id] = name; cm.names.push(name);
  cm.list.push({ id: p.id, name: name, email: '', phone: '', address: '', billing: billing || 'Hourly' });
  return p.id;
}

function publicClients_(cm) { return cm.list.map(c => ({ name: c.name, email: c.email, phone: c.phone, address: c.address, billing: c.billing })); }

/** Add a client, or fill in details on an existing one. Returns the client list. */
function saveClient(pin, c) {
  auth_(pin);
  const name = String((c && c.name) || '').trim();
  if (!name) throw new Error('NO_CLIENT');
  const cm = clientsMap_();
  const fields = {};
  if (c.email) fields['Email'] = P.email(c.email);
  if (c.phone) fields['Phone'] = P.phone(c.phone);
  if (c.address) fields['Address'] = P.text(c.address);
  if (cm.byName[name]) {
    if (Object.keys(fields).length) updatePage_(cm.byName[name], fields);
  } else {
    fields['Name'] = P.title(name);
    fields['Billing'] = P.select(c.billing === 'Hourly' ? 'Hourly' : 'By the job');
    createPage_(ds_('DS_CLIENTS'), fields);
  }
  return publicClients_(clientsMap_());
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

function estLabel_(n) { return 'E-' + String(n).padStart(3, '0'); }

function invoiceFromPage_(p, cm) {
  const cid = (readProp_(p, 'Client') || [])[0];
  const weekOf = readProp_(p, 'Week of') || '';
  const total = Number(readProp_(p, 'Total')) || 0;
  // Statuses: Created (made, not sent yet) → Sent → Part paid → Paid.
  // "Unpaid" is the old name from before Nov 27, 2026: those invoices were already sent.
  let status = readProp_(p, 'Status') || 'Created';
  if (status === 'Unpaid') status = 'Sent';
  let paidAmt = Number(readProp_(p, 'Amount paid')) || 0;
  if (status === 'Paid' && paidAmt < total) paidAmt = total;   // marked paid before payments were tracked
  return {
    id: p.id, url: p.url || '',
    number: Number(readProp_(p, 'Number')) || 0,
    client: cid ? (cm.byId[cid] || '') : '',
    type: readProp_(p, 'Type') || (weekOf ? 'Weekly hours' : 'One-off'),
    weekOf: weekOf, issued: readProp_(p, 'Issue date') || '', due: readProp_(p, 'Due date') || '',
    hours: Number(readProp_(p, 'Hours')) || 0, rate: Number(readProp_(p, 'Rate')) || 0,
    subtotal: Number(readProp_(p, 'Subtotal')) || 0, tax: Number(readProp_(p, 'HST')) || 0, total: total,
    status: status, paid: status === 'Paid', paidOn: readProp_(p, 'Paid on') || '', sentOn: readProp_(p, 'Sent on') || '',
    amountPaid: round2_(paidAmt), balance: Math.max(0, round2_(total - paidAmt)),
    jobAddress: readProp_(p, 'Job address') || '', notes: readProp_(p, 'Notes') || '',
    estimateId: (readProp_(p, 'Estimate') || [])[0] || null,
    pdf: readProp_(p, 'PDF link') || '',
    gmail: readProp_(p, 'Gmail draft') || ''      // "draftId threadId" of the Gmail draft to the client
  };
}

function estimateFromPage_(p, cm) {
  const cid = (readProp_(p, 'Client') || [])[0];
  const number = Number(readProp_(p, 'Number')) || 0;
  return {
    id: p.id, url: p.url || '', number: number, label: estLabel_(number),
    client: cid ? (cm.byId[cid] || '') : '',
    jobAddress: readProp_(p, 'Job address') || '',
    issued: readProp_(p, 'Issue date') || '', validUntil: readProp_(p, 'Valid until') || '',
    status: readProp_(p, 'Status') || 'Draft',
    subtotal: Number(readProp_(p, 'Subtotal')) || 0, tax: Number(readProp_(p, 'HST')) || 0, total: Number(readProp_(p, 'Total')) || 0,
    notes: readProp_(p, 'Notes') || '', lateTerms: !!readProp_(p, 'Late terms'),
    invoiceIds: readProp_(p, 'Invoices') || [],
    pdf: readProp_(p, 'PDF link') || ''
  };
}

// Numbering comes from Notion itself: one more than the highest number already used.
// Settings "Next invoice #" / "Next estimate #" are only a floor (to start at 162, or skip ahead);
// the app keeps them up to date, so nobody has to edit them by hand.
function highestNumber_(dsKey) {
  return queryAll_(ds_(dsKey)).reduce((m, p) => Math.max(m, Number(readProp_(p, 'Number')) || 0), 0);
}
function nextInvoiceNo_(s) { return Math.max(s.nextInvoice, highestNumber_('DS_INVOICES') + 1); }
function nextEstimateNo_(s) { return Math.max(s.nextEstimate, highestNumber_('DS_ESTIMATES') + 1); }

function invoices_(cm, filter) {
  return queryAll_(ds_('DS_INVOICES'), filter || null).map(p => invoiceFromPage_(p, cm)).filter(i => i.number);
}

function estimates_(cm) {
  return queryAll_(ds_('DS_ESTIMATES')).map(p => estimateFromPage_(p, cm)).filter(e => e.number);
}

function entriesForWeek_(weekOf, cm) {
  return queryAll_(ds_('DS_TIME'), { property: 'Week of', date: { equals: weekOf } }).map(p => {
    const cid = (readProp_(p, 'Client') || [])[0];
    return {
      id: p.id, date: readProp_(p, 'Date'), client: cid ? (cm.byId[cid] || '') : '',
      service: readProp_(p, 'Service') || '', hours: Number(readProp_(p, 'Hours')) || 0,
      invoiceId: (readProp_(p, 'Invoice') || [])[0] || null
    };
  });
}

function lineFromPage_(p) {
  return {
    id: p.id, desc: readProp_(p, 'Line') || '', service: readProp_(p, 'Service') || '',
    qty: Number(readProp_(p, 'Qty')) || 0, unit: readProp_(p, 'Unit') || 'Flat',
    price: Number(readProp_(p, 'Unit price')) || 0, amount: Number(readProp_(p, 'Amount')) || 0,
    order: Number(readProp_(p, 'Order')) || 0
  };
}

function linesFor_(field, id) {
  return queryAll_(ds_('DS_LINES'), { property: field, relation: { contains: id } })
    .map(lineFromPage_).sort((a, b) => a.order - b.order);
}

function paymentsFor_(invoiceId) {
  return queryAll_(ds_('DS_PAYMENTS'), { property: 'Invoice', relation: { contains: invoiceId } }).map(p => ({
    id: p.id, amount: Number(readProp_(p, 'Amount')) || 0, date: readProp_(p, 'Date') || '', method: readProp_(p, 'Method') || ''
  })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function getState(pin) {
  const s = auth_(pin, true);
  const cm = clientsMap_();
  const drafts = {};
  queryAll_(ds_('DS_TIME'), { and: [{ property: 'Invoice', relation: { is_empty: true } }, { property: 'Hours', number: { greater_than: 0 } }] })
    .forEach(p => { const w = readProp_(p, 'Week of'); if (w) drafts[w] = true; });
  const invs = invoices_(cm), ests = estimates_(cm);
  if (s.gmailDrafts) syncSent_(invs);
  const settings = publicSettings_(s);
  settings.nextInvoice = Math.max(s.nextInvoice, invs.reduce((m, i) => Math.max(m, i.number), 0) + 1);
  settings.nextEstimate = Math.max(s.nextEstimate, ests.reduce((m, e) => Math.max(m, e.number), 0) + 1);
  return {
    settings: settings,
    clients: publicClients_(cm),
    invoices: invs,
    estimates: ests,
    draftWeeks: Object.keys(drafts).sort()
  };
}

function getWeek(pin, weekOf) {
  auth_(pin);
  const cm = clientsMap_();
  return entriesForWeek_(weekOf, cm).map(e => ({ date: e.date, client: e.client, service: e.service, hours: e.hours }));
}

/** One invoice with its lines and payments. */
function getInvoice(pin, id) {
  const s = auth_(pin);
  const cm = clientsMap_();
  const inv = invoiceFromPage_(getPage_(id), cm);
  if (s.gmailDrafts) syncSent_([inv]);
  let lines = linesFor_('Invoice', id);
  if (!lines.length && inv.weekOf) {
    // Invoices made before line items existed: rebuild the lines from the hours.
    const by = {};
    queryAll_(ds_('DS_TIME'), { property: 'Invoice', relation: { contains: id } }).forEach(p => {
      const svc = readProp_(p, 'Service') || 'Work';
      by[svc] = (by[svc] || 0) + (Number(readProp_(p, 'Hours')) || 0);
    });
    const rate = inv.rate || s.rate;
    lines = Object.keys(by).map((svc, i) => ({ desc: svc, service: svc, qty: by[svc], unit: 'Hours', price: rate, amount: round2_(by[svc] * rate), order: i }));
  }
  let estimate = null;
  if (inv.estimateId) {
    try { const e = estimateFromPage_(getPage_(inv.estimateId), cm); estimate = { id: e.id, label: e.label }; } catch (e) {}
  }
  return { invoice: inv, lines: lines, payments: paymentsFor_(id), estimate: estimate };
}

/** One estimate with its lines and any invoices made from it. */
function getEstimate(pin, id) {
  auth_(pin);
  const cm = clientsMap_();
  const est = estimateFromPage_(getPage_(id), cm);
  const invs = est.invoiceIds.map(iid => { try { const i = invoiceFromPage_(getPage_(iid), cm); return { id: i.id, number: i.number }; } catch (e) { return null; } }).filter(Boolean);
  return { estimate: est, lines: linesFor_('Estimate', id), invoices: invs };
}

/* ------------------------------------------------------------------ */
/* Writing: hours                                                      */
/* ------------------------------------------------------------------ */

function entryTitle_(dateIso, service) {
  const d = parseIso_(dateIso);
  return DAY_ABBR[(d.getDay() + 6) % 7] + ' ' + MON_ABBR[d.getMonth()] + ' ' + d.getDate() + ' · ' + service;
}

// Make the week's entries in Notion match `jobs`. invoiceByClient: { clientName: invoicePageId }
function syncWeek_(weekOf, jobs, cm, invoiceByClient) {
  const want = {};
  (jobs || []).forEach(j => {
    const h = Number(j.hours) || 0; if (h <= 0) return;
    const key = j.date + '|' + j.client + '|' + j.service;
    want[key] = want[key] || { date: j.date, client: String(j.client), service: String(j.service), hours: 0 };
    want[key].hours += h;
  });
  const have = {};
  entriesForWeek_(weekOf, cm).forEach(e => {
    const key = e.date + '|' + e.client + '|' + e.service;
    if (have[key]) trashPage_(e.id);       // duplicate row: keep one
    else have[key] = e;
  });
  Object.keys(have).forEach(key => { if (!want[key]) trashPage_(have[key].id); });
  Object.keys(want).forEach(key => {
    const w = want[key], e = have[key];
    const inv = (invoiceByClient || {})[w.client] || null;
    if (!e) {
      createPage_(ds_('DS_TIME'), {
        'Entry': P.title(entryTitle_(w.date, w.service)), 'Date': P.date(w.date), 'Week of': P.date(weekOf),
        'Client': P.rel([clientId_(cm, w.client, 'Hourly')]), 'Service': P.select(w.service), 'Hours': P.num(w.hours),
        'Invoice': P.rel(inv ? [inv] : [])
      });
    } else if (Math.abs(e.hours - w.hours) > 1e-9 || (inv || null) !== (e.invoiceId || null)) {
      updatePage_(e.id, { 'Hours': P.num(w.hours), 'Invoice': P.rel(inv ? [inv] : []) });
    }
  });
}

function weekInvoices_(cm, weekOf) {
  return invoices_(cm, { property: 'Week of', date: { equals: weekOf } }).filter(i => i.type === 'Weekly hours');
}

function saveWeek(pin, weekOf, jobs) {
  auth_(pin);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const cm = clientsMap_();
    const byClient = {};
    weekInvoices_(cm, weekOf).forEach(i => { byClient[i.client] = i.id; });
    syncWeek_(weekOf, jobs, cm, byClient);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

function submitWeek(pin, weekOf, jobs, todayIso) {
  auth_(pin);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const s = settings_(true);
    const cm = clientsMap_();
    const existing = weekInvoices_(cm, weekOf);

    const groups = {};
    (jobs || []).forEach(j => {
      const h = Number(j.hours) || 0; if (h <= 0) return;
      groups[j.client] = groups[j.client] || {};
      groups[j.client][j.service] = (groups[j.client][j.service] || 0) + h;
    });
    const names = Object.keys(groups);
    if (!names.length) throw new Error('NO_HOURS');

    let next = names.some(c => !existing.find(i => i.client === c)) ? nextInvoiceNo_(s) : s.nextInvoice;
    const out = [], idByClient = {};
    names.forEach(client => {
      const services = groups[client];
      const hours = Object.keys(services).reduce((a, k) => a + services[k], 0);
      const subtotal = round2_(hours * s.rate), tax = round2_(subtotal * s.taxRate / 100), total = round2_(subtotal + tax);
      const prev = existing.find(i => i.client === client);
      const number = prev ? prev.number : next++;
      const issued = prev && prev.issued ? prev.issued : todayIso;
      const due = isoAdd_(issued, s.termsDays);
      const fields = {
        'Invoice': P.title('Invoice ' + number), 'Number': P.num(number), 'Client': P.rel([clientId_(cm, client, 'Hourly')]),
        'Week of': P.date(weekOf), 'Issue date': P.date(issued), 'Due date': P.date(due),
        'Hours': P.num(hours), 'Rate': P.num(s.rate), 'Subtotal': P.num(subtotal), 'HST': P.num(tax), 'Total': P.num(total),
        'Type': P.select('Weekly hours')
      };
      let id;
      if (prev) { updatePage_(prev.id, fields); id = prev.id; }
      else { fields['Status'] = P.select('Created'); fields['Amount paid'] = P.num(0); id = createPage_(ds_('DS_INVOICES'), fields).id; }
      idByClient[client] = id;
      const lines = orderServices_(s, Object.keys(services)).map(k => ({
        desc: k, service: k, qty: services[k], unit: 'Hours', price: s.rate, amount: round2_(services[k] * s.rate)
      }));
      writeLines_('Invoice', id, lines);
      if (prev) refreshPaid_(id);
      out.push({ id, number, client, weekOf, issued, due, hours, rate: s.rate, subtotal, tax, total, lines });
    });
    if (next > s.nextInvoice) writeSetting_(s, S_KEYS.nextInvoice, next);
    syncWeek_(weekOf, jobs, cm, idByClient);
    return { invoices: out, settings: publicSettings_(s) };
  } finally { lock.releaseLock(); }
}

function orderServices_(s, list) {
  return s.services.filter(x => list.indexOf(x) >= 0).concat(list.filter(x => s.services.indexOf(x) < 0));
}

/* ------------------------------------------------------------------ */
/* Writing: line items                                                 */
/* ------------------------------------------------------------------ */

function cleanLines_(lines) {
  return (lines || []).map(l => {
    const unit = UNITS.indexOf(l.unit) >= 0 ? l.unit : 'Flat';
    const price = round2_(Number(l.price) || 0);
    const qty = unit === 'Flat' ? 1 : (Number(l.qty) || 0);
    return {
      desc: String(l.desc || '').trim().slice(0, 1900), service: String(l.service || '').trim(),
      unit: unit, qty: qty, price: price, amount: round2_(qty * price)
    };
  }).filter(l => l.amount !== 0);
}

function totals_(s, lines) {
  const subtotal = round2_(lines.reduce((a, l) => a + l.amount, 0));
  const tax = round2_(subtotal * s.taxRate / 100);
  return { subtotal: subtotal, tax: tax, total: round2_(subtotal + tax) };
}

// Make the lines in Notion match `lines` for one invoice or estimate. Updates in place where it can.
function writeLines_(field, parentId, lines) {
  const have = linesFor_(field, parentId);
  lines.forEach((l, i) => {
    const props = {
      'Line': P.title(l.desc || l.service || 'Work'), 'Service': P.select(l.service), 'Qty': P.num(l.qty),
      'Unit': P.select(l.unit), 'Unit price': P.num(l.price), 'Amount': P.num(l.amount), 'Order': P.num(i)
    };
    if (have[i]) updatePage_(have[i].id, props);
    else { props[field] = P.rel([parentId]); createPage_(ds_('DS_LINES'), props); }
  });
  have.slice(lines.length).forEach(l => trashPage_(l.id));
}

/* ------------------------------------------------------------------ */
/* Writing: one-off invoices                                           */
/* ------------------------------------------------------------------ */

/**
 * Create or change an invoice that isn't from the Hours tab.
 * d = { id?, client, jobAddress, notes, lines: [{desc, service, unit, qty, price}], estimateId? }
 */
function saveInvoice(pin, d, todayIso) {
  auth_(pin);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const s = settings_(true);
    const cm = clientsMap_();
    const client = String(d.client || '').trim();
    if (!client) throw new Error('NO_CLIENT');
    const lines = cleanLines_(d.lines);
    if (!lines.length) throw new Error('NO_LINES');
    const t = totals_(s, lines);
    const hours = lines.filter(l => l.unit === 'Hours').reduce((a, l) => a + l.qty, 0);

    let prev = null, number;
    if (d.id) { prev = invoiceFromPage_(getPage_(d.id), cm); number = prev.number; }
    else number = nextInvoiceNo_(s);
    const issued = prev && prev.issued ? prev.issued : todayIso;
    const estimateId = d.estimateId || (prev && prev.estimateId) || null;
    const fields = {
      'Invoice': P.title('Invoice ' + number), 'Number': P.num(number),
      'Client': P.rel([clientId_(cm, client, 'By the job')]),
      'Issue date': P.date(issued), 'Due date': P.date(isoAdd_(issued, s.termsDays)),
      'Hours': P.num(hours || null), 'Subtotal': P.num(t.subtotal), 'HST': P.num(t.tax), 'Total': P.num(t.total),
      'Type': P.select(estimateId ? 'From estimate' : 'One-off'),
      'Job address': P.text(d.jobAddress), 'Notes': P.text(d.notes),
      'Estimate': P.rel(estimateId ? [estimateId] : [])
    };
    let id;
    if (prev) { updatePage_(prev.id, fields); id = prev.id; }
    else {
      fields['Status'] = P.select('Created'); fields['Amount paid'] = P.num(0);
      id = createPage_(ds_('DS_INVOICES'), fields).id;
      writeSetting_(s, S_KEYS.nextInvoice, number + 1);
    }
    writeLines_('Invoice', id, lines);
    if (prev) refreshPaid_(id);
    if (estimateId) {
      try {
        const est = estimateFromPage_(getPage_(estimateId), cm);
        if (est.status !== 'Accepted') updatePage_(estimateId, { 'Status': P.select('Accepted') });
      } catch (e) { Logger.log('Could not mark estimate accepted: ' + e.message); }
    }
    return { invoice: invoiceFromPage_(getPage_(id), cm), lines: lines, settings: publicSettings_(s) };
  } finally { lock.releaseLock(); }
}

/* ------------------------------------------------------------------ */
/* Writing: payments                                                   */
/* ------------------------------------------------------------------ */

// Recalculate Amount paid / Status / Paid on from the Payments rows.
function refreshPaid_(invoiceId, forceUnpaid) {
  const page = getPage_(invoiceId);
  const total = Number(readProp_(page, 'Total')) || 0;
  const status = readProp_(page, 'Status');
  const sentOn = readProp_(page, 'Sent on');
  const pays = paymentsFor_(invoiceId);
  const sum = round2_(pays.reduce((a, p) => a + p.amount, 0));
  // Invoices marked paid before payments were tracked have no payment rows: leave them Paid.
  if (!pays.length && status === 'Paid' && !forceUnpaid) return;
  const fields = { 'Amount paid': P.num(sum) };
  if (total > 0 && sum >= total - 0.005) {
    fields['Status'] = P.select('Paid');
    fields['Paid on'] = P.date(pays.length ? pays[pays.length - 1].date : null);
  } else {
    // Not paid in full: back to Created only if it was never sent.
    fields['Status'] = P.select(sum > 0 ? 'Part paid' : (status === 'Created' && !sentOn ? 'Created' : 'Sent'));
    fields['Paid on'] = P.date(null);
  }
  updatePage_(invoiceId, fields);
}

function addPayment(pin, invoiceId, amount, dateIso, method) {
  auth_(pin);
  const amt = round2_(Number(amount) || 0);
  if (!(amt > 0)) throw new Error('NO_AMOUNT');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const cm = clientsMap_();
    const inv = invoiceFromPage_(getPage_(invoiceId), cm);
    createPage_(ds_('DS_PAYMENTS'), {
      'Payment': P.title('Invoice ' + inv.number + ' · $' + amt.toFixed(2)),
      'Amount': P.num(amt), 'Date': P.date(dateIso),
      'Invoice': P.rel([invoiceId]),
      ...(METHODS.indexOf(method) >= 0 ? { 'Method': P.select(method) } : {})   // how they paid is optional
    });
    refreshPaid_(invoiceId);
    return getInvoice(pin, invoiceId);
  } finally { lock.releaseLock(); }
}

function removePayment(pin, invoiceId, paymentId) {
  auth_(pin);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    trashPage_(paymentId);
    refreshPaid_(invoiceId, true);
    return getInvoice(pin, invoiceId);
  } finally { lock.releaseLock(); }
}

/** He sent the invoice to the client (later: done automatically by the Gmail draft flow). */
function markSent(pin, invoiceId, dateIso) {
  auth_(pin);
  const page = getPage_(invoiceId);
  const status = readProp_(page, 'Status');
  const fields = { 'Sent on': P.date(dateIso || new Date().toISOString().slice(0, 10)) };
  if (status === 'Created' || status === 'Unpaid' || !status) fields['Status'] = P.select('Sent');
  updatePage_(invoiceId, fields);
  return getInvoice(pin, invoiceId);
}

/** Undo "sent" (tapped by mistake). Only while nothing has been paid. */
function markNotSent(pin, invoiceId) {
  auth_(pin);
  const page = getPage_(invoiceId);
  const fields = { 'Sent on': P.date(null) };
  if (readProp_(page, 'Status') === 'Sent') fields['Status'] = P.select('Created');
  updatePage_(invoiceId, fields);
  return getInvoice(pin, invoiceId);
}

/** Undo "paid": removes every payment on the invoice (they go to Notion's trash). */
function markUnpaid(pin, invoiceId) {
  auth_(pin);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    paymentsFor_(invoiceId).forEach(p => trashPage_(p.id));
    refreshPaid_(invoiceId, true);
    return getInvoice(pin, invoiceId);
  } finally { lock.releaseLock(); }
}

/* ------------------------------------------------------------------ */
/* Writing: estimates                                                  */
/* ------------------------------------------------------------------ */

/**
 * Create or change an estimate.
 * d = { id?, client, jobAddress, notes, lateTerms, lines }
 * status: 'Draft' (just save) or 'Sent' (PDF is being made).
 */
function saveEstimate(pin, d, todayIso, status) {
  auth_(pin);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const s = settings_(true);
    const cm = clientsMap_();
    const client = String(d.client || '').trim();
    if (!client) throw new Error('NO_CLIENT');
    const lines = cleanLines_(d.lines);
    if (!lines.length && status !== 'Draft') throw new Error('NO_LINES');
    const t = totals_(s, lines);

    let prev = null, number;
    if (d.id) { prev = estimateFromPage_(getPage_(d.id), cm); number = prev.number; }
    else number = nextEstimateNo_(s);
    // Keep Accepted/Declined if he's only fixing a typo; a draft becomes Sent once the PDF is made.
    let newStatus = status === 'Sent' ? 'Sent' : 'Draft';
    if (prev && prev.status !== 'Draft') newStatus = status === 'Sent' && prev.status === 'Draft' ? 'Sent' : prev.status;
    const issued = (prev && prev.status !== 'Draft' && prev.issued) ? prev.issued : todayIso;
    const fields = {
      'Estimate': P.title('Estimate ' + estLabel_(number)), 'Number': P.num(number),
      'Client': P.rel([clientId_(cm, client, 'By the job')]),
      'Job address': P.text(d.jobAddress), 'Notes': P.text(d.notes), 'Late terms': P.check(d.lateTerms),
      'Issue date': P.date(issued), 'Valid until': P.date(isoAdd_(issued, s.estimateDays)),
      'Status': P.select(newStatus),
      'Subtotal': P.num(t.subtotal), 'HST': P.num(t.tax), 'Total': P.num(t.total)
    };
    let id;
    if (prev) { updatePage_(prev.id, fields); id = prev.id; }
    else {
      id = createPage_(ds_('DS_ESTIMATES'), fields).id;
      writeSetting_(s, S_KEYS.nextEstimate, number + 1);
    }
    writeLines_('Estimate', id, lines);
    return { estimate: estimateFromPage_(getPage_(id), cm), lines: lines, settings: publicSettings_(s) };
  } finally { lock.releaseLock(); }
}

function setEstimateStatus(pin, id, status) {
  auth_(pin);
  if (EST_STATUSES.indexOf(status) < 0) throw new Error('BAD_STATUS');
  updatePage_(id, { 'Status': P.select(status) });
  return getEstimate(pin, id);
}

/* ------------------------------------------------------------------ */
/* PDFs                                                                */
/* ------------------------------------------------------------------ */

/** Save a PDF made in the browser: Drive copy + Notion attachment + email copy. kind: 'invoice' | 'estimate'. */
function attachPdf(pin, kind, id, base64, filename) {
  const s = auth_(pin, true);   // fresh settings: the email wording and e-transfer address may have just changed in Notion
  const cm = clientsMap_();
  const page = getPage_(id);
  const isEst = kind === 'estimate';
  const rec = isEst ? estimateFromPage_(page, cm) : invoiceFromPage_(page, cm);
  const label = isEst ? 'Estimate ' + rec.label : 'Invoice #' + rec.number;
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), 'application/pdf', filename);

  // 1. Google Drive copy (gives a link that opens on any phone and can be shared).
  const oldId = (String(rec.pdf).match(/\/d\/([A-Za-z0-9_-]+)/) || [])[1];
  if (oldId) { try { DriveApp.getFileById(oldId).setTrashed(true); } catch (e) {} }
  const file = DriveApp.getFolderById(props_().getProperty('FOLDER_ID')).createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const url = file.getUrl();
  const update = { 'PDF link': P.url(url) };

  // 2. Attach the PDF in Notion.
  try {
    const up = notion_('post', '/file_uploads', { filename: filename, content_type: 'application/pdf' });
    const res = UrlFetchApp.fetch('https://api.notion.com/v1/file_uploads/' + up.id + '/send', {
      method: 'post', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token_(), 'Notion-Version': NOTION_VERSION },
      payload: { file: blob }
    });
    if (res.getResponseCode() < 300) update['PDF'] = { files: [{ type: 'file_upload', file_upload: { id: up.id }, name: filename }] };
    else Logger.log('Notion file upload failed: ' + res.getContentText());
  } catch (e) { Logger.log('Notion file upload failed: ' + e.message); }
  // 3. A Gmail draft to the client, with the PDF attached. He checks it and taps Send.
  let draft = null;
  if (s.gmailDrafts) {
    try { draft = makeDraft_(s, kind, rec, blob, cm); update['Gmail draft'] = P.text(draft.draftId + ' ' + draft.threadId); }
    catch (e) { Logger.log('Gmail draft failed: ' + e.message); draft = { failed: true }; }
  }
  updatePage_(id, update);

  // 4. Email a copy to "Email invoices to" (leave that setting empty to stop the copies).
  let emailed = false;
  if (s.emailTo) {
    const lines = [label + ' for ' + rec.client + ' is attached.', '', 'Total: $' + rec.total.toFixed(2)];
    if (!isEst) lines.push('Due: ' + rec.due);
    else lines.push('Valid until: ' + rec.validUntil);
    lines.push('', url);
    MailApp.sendEmail({
      to: s.emailTo,
      subject: label + ' — ' + s.business + ' (' + rec.client + ')',
      body: lines.join('\n'),
      name: s.business,
      attachments: [blob]
    });
    emailed = true;
  }
  return { url: url, emailed: emailed, draft: draft ? !draft.failed : false, draftFailed: !!(draft && draft.failed), draftTo: draft && !draft.failed ? draft.to : '' };
}

/* ------------------------------------------------------------------ */
/* Gmail drafts                                                        */
/* ------------------------------------------------------------------ */

const MONTHS_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Fill {placeholders}. A line whose placeholder has no value is left out, so a missing
// e-transfer address or signature never leaves a blank like "send an e-transfer to ."
function fillTemplate_(t, vals) {
  return String(t || '').replace(/\r/g, '').split('\n')
    .filter(line => !(line.match(/\{(\w+)\}/g) || []).some(m => { const k = m.slice(1, -1); return k in vals && !String(vals[k] == null ? '' : vals[k]).trim(); }))
    .map(line => line.replace(/\{(\w+)\}/g, (all, k) => (k in vals ? String(vals[k]) : all)))
    .join('\n');
}
function htmlEsc_(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// Make (or replace) the draft for an invoice or estimate. Runs in the Gmail of the account the app runs as.
function makeDraft_(s, kind, rec, blob, cm) {
  const which = kind === 'estimate' ? 'estimate' : (rec.type === 'Weekly hours' ? 'week' : 'job');
  const week = rec.weekOf ? (MONTHS_[Number(rec.weekOf.slice(5, 7)) - 1] + ' ' + Number(rec.weekOf.slice(8, 10))) : '';
  let dates = '';
  if (rec.weekOf) {   // Monday to Friday: "Nov 30 – Dec 4", or "Dec 7 – 11" within one month
    const fri = new Date(Number(rec.weekOf.slice(0, 4)), Number(rec.weekOf.slice(5, 7)) - 1, Number(rec.weekOf.slice(8, 10)) + 4);
    dates = week + ' – ' + (fri.getMonth() === Number(rec.weekOf.slice(5, 7)) - 1 ? '' : MONTHS_[fri.getMonth()] + ' ') + fri.getDate();
  }
  const vals = { client: rec.client, number: kind === 'estimate' ? rec.label : rec.number, week: week, dates: dates, etransfer: s.etransfer, first_name: s.signature, business: s.business };
  const subject = fillTemplate_(s.tpl[which][0], vals).trim();
  const body = fillTemplate_(s.tpl[which][1], vals).replace(/\n{3,}/g, '\n\n').trim();
  const client = cm.list.find(c => c.name === rec.client);
  const to = (client && client.email) || '';
  // Changed invoice: throw away the old draft if it was never sent.
  const oldDraft = String(rec.gmail || '').split(' ')[0];
  if (oldDraft) { try { GmailApp.getDraft(oldDraft).deleteDraft(); } catch (e) {} }
  const html = body.split(/\n\n/).map(p => '<p>' + htmlEsc_(p).replace(/\n/g, '<br>') + '</p>').join('');
  const d = GmailApp.createDraft(to, subject, body, { attachments: [blob], htmlBody: html });
  return { draftId: d.getId(), threadId: d.getMessage().getThread().getId(), to: to };
}

// Has he sent the draft? Then mark the invoice Sent, dated the day he sent it.
function syncSent_(invs) {
  if (typeof GmailApp === 'undefined') return [];
  const changed = [];
  invs.forEach(inv => {
    if (inv.status !== 'Created' || !inv.gmail) return;
    const threadId = inv.gmail.split(' ')[1];
    try {
      const th = threadId && GmailApp.getThreadById(threadId);
      const sent = th && th.getMessages().filter(m => !m.isDraft())[0];
      if (!sent) return;
      const d = sent.getDate();
      const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      updatePage_(inv.id, { 'Status': P.select('Sent'), 'Sent on': P.date(iso) });
      inv.status = 'Sent'; inv.sentOn = iso; changed.push(inv.id);
    } catch (e) { Logger.log('Checking Gmail failed: ' + e.message); }
  });
  return changed;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function parseIso_(s) { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
function isoAdd_(s, days) {
  const d = parseIso_(s); d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function round2_(n) { return Math.round(n * 100) / 100; }
