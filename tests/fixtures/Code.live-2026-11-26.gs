/**
 * JM Pro Finishing — Timesheet & Invoices (Notion edition)
 *
 * The app is served by Google Apps Script (free). All records live in Notion:
 *   Clients · Time Entries · Invoices · Settings
 * Invoice PDFs are attached to each Notion invoice and also saved to a Google Drive folder.
 *
 * One-time setup:
 *   1. Project Settings → Script properties: add NOTION_TOKEN and NOTION_PAGE.
 *   2. Choose `setup` in the function menu and press Run.
 *   3. Deploy → New deployment → Web app.
 */

const NOTION_VERSION = '2026-03-11';
const DAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MON_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
  pin: 'App PIN'
};

/* ------------------------------------------------------------------ */
/* Web app                                                             */
/* ------------------------------------------------------------------ */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('JM Pro Timesheet')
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
function updatePage_(id, properties) { return notion_('patch', '/pages/' + id, { properties: properties }); }
function trashPage_(id) { return notion_('patch', '/pages/' + id, { in_trash: true }); }

// Property builders
const P = {
  title: s => ({ title: [{ type: 'text', text: { content: String(s || '') } }] }),
  text: s => ({ rich_text: s ? [{ type: 'text', text: { content: String(s).slice(0, 1900) } }] : [] }),
  num: n => ({ number: n === null || n === undefined || n === '' ? null : Number(n) }),
  date: d => ({ date: d ? { start: d } : null }),
  select: s => ({ select: s ? { name: String(s).replace(/,/g, ' ') } : null }),
  rel: ids => ({ relation: (ids || []).map(id => ({ id: id })) }),
  url: u => ({ url: u || null })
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
    default: return null;
  }
}

/* ------------------------------------------------------------------ */
/* One-time setup                                                      */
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

function addRelation_(fromDs, propName, toDs, reverseName) {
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
      'Status': { select: { options: [{ name: 'Unpaid', color: 'yellow' }, { name: 'Paid', color: 'green' }] } },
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

  Logger.log('Setup done. Open the Settings database in Notion to see the App PIN.');
}

/* ------------------------------------------------------------------ */
/* One-time cleanup                                                    */
/* ------------------------------------------------------------------ */

const START_INVOICE_AT = 162;

/**
 * Deletes every invoice in Notion, the hours that were billed on them, and
 * their PDFs in Drive, then sets the next invoice number to START_INVOICE_AT.
 * Hours that were never submitted are kept. Everything goes to the trash,
 * where Notion and Google Drive keep it for 30 days.
 */
function clearOldInvoices() {
  const s = settings_();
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
  if (!id) throw new Error('SETUP: run setup first.');
  return id;
}

function settingsPages_() {
  const map = {};
  queryAll_(ds_('DS_SETTINGS')).forEach(p => { const k = String(readProp_(p, 'Setting') || '').trim(); if (k) map[k] = { id: p.id, value: readProp_(p, 'Value') || '' }; });
  return map;
}

function settings_() {
  const m = settingsPages_();
  const v = k => (m[k] ? m[k].value : '');
  const num = (k, d) => { const n = parseFloat(String(v(k)).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : d; };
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
    _pages: m
  };
}

function writeSetting_(s, label, value) {
  const page = s._pages[label];
  if (page) updatePage_(page.id, { 'Value': P.text(String(value)) });
  else createPage_(ds_('DS_SETTINGS'), { 'Setting': P.title(label), 'Value': P.text(String(value)) });
}

function auth_(pin) {
  const s = settings_();
  if (s.pin && String(pin || '').trim() !== String(s.pin).trim()) throw new Error('WRONG_PIN');
  return s;
}

function publicSettings_(s, clients) {
  return {
    business: s.business, address: s.address, rate: s.rate, taxRate: s.taxRate, hstNumber: s.hstNumber,
    nextInvoice: s.nextInvoice, termsDays: s.termsDays, payment: s.payment, lateNote: s.lateNote,
    services: s.services, clients: clients, emailsCopy: !!s.emailTo
  };
}

function clientsMap_() {
  const byName = {}, byId = {}, names = [];
  queryAll_(ds_('DS_CLIENTS'), null, [{ timestamp: 'created_time', direction: 'ascending' }]).forEach(p => {
    const n = String(readProp_(p, 'Name') || '').trim(); if (!n) return;
    byName[n] = p.id; byId[p.id] = n; names.push(n);
  });
  return { byName, byId, names };
}

function clientId_(cm, name) {
  if (cm.byName[name]) return cm.byName[name];
  const p = createPage_(ds_('DS_CLIENTS'), { 'Name': P.title(name) });
  cm.byName[name] = p.id; cm.byId[p.id] = name; cm.names.push(name);
  return p.id;
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

function invoiceFromPage_(p, cm) {
  const cid = (readProp_(p, 'Client') || [])[0];
  return {
    id: p.id, url: p.url || '',
    number: Number(readProp_(p, 'Number')) || 0,
    client: cid ? (cm.byId[cid] || '') : '',
    weekOf: readProp_(p, 'Week of') || '', issued: readProp_(p, 'Issue date') || '', due: readProp_(p, 'Due date') || '',
    hours: Number(readProp_(p, 'Hours')) || 0, rate: Number(readProp_(p, 'Rate')) || 0,
    subtotal: Number(readProp_(p, 'Subtotal')) || 0, tax: Number(readProp_(p, 'HST')) || 0, total: Number(readProp_(p, 'Total')) || 0,
    paid: readProp_(p, 'Status') === 'Paid', paidOn: readProp_(p, 'Paid on') || '', pdf: readProp_(p, 'PDF link') || ''
  };
}

function invoices_(cm, filter) {
  return queryAll_(ds_('DS_INVOICES'), filter || null).map(p => invoiceFromPage_(p, cm)).filter(i => i.number);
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

function getState(pin) {
  const s = auth_(pin);
  const cm = clientsMap_();
  const drafts = {};
  queryAll_(ds_('DS_TIME'), { and: [{ property: 'Invoice', relation: { is_empty: true } }, { property: 'Hours', number: { greater_than: 0 } }] })
    .forEach(p => { const w = readProp_(p, 'Week of'); if (w) drafts[w] = true; });
  return {
    settings: publicSettings_(s, cm.names),
    invoices: invoices_(cm),
    draftWeeks: Object.keys(drafts).sort()
  };
}

function getWeek(pin, weekOf) {
  auth_(pin);
  const cm = clientsMap_();
  return entriesForWeek_(weekOf, cm).map(e => ({ date: e.date, client: e.client, service: e.service, hours: e.hours }));
}

/* ------------------------------------------------------------------ */
/* Writing                                                             */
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
        'Client': P.rel([clientId_(cm, w.client)]), 'Service': P.select(w.service), 'Hours': P.num(w.hours),
        'Invoice': P.rel(inv ? [inv] : [])
      });
    } else if (Math.abs(e.hours - w.hours) > 1e-9 || (inv || null) !== (e.invoiceId || null)) {
      updatePage_(e.id, { 'Hours': P.num(w.hours), 'Invoice': P.rel(inv ? [inv] : []) });
    }
  });
}

function saveWeek(pin, weekOf, jobs) {
  auth_(pin);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const cm = clientsMap_();
    const byClient = {};
    invoices_(cm, { property: 'Week of', date: { equals: weekOf } }).forEach(i => { byClient[i.client] = i.id; });
    syncWeek_(weekOf, jobs, cm, byClient);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

function submitWeek(pin, weekOf, jobs, todayIso) {
  auth_(pin);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const s = settings_();
    const cm = clientsMap_();
    const existing = invoices_(cm, { property: 'Week of', date: { equals: weekOf } });

    const groups = {};
    (jobs || []).forEach(j => {
      const h = Number(j.hours) || 0; if (h <= 0) return;
      groups[j.client] = groups[j.client] || {};
      groups[j.client][j.service] = (groups[j.client][j.service] || 0) + h;
    });
    const names = Object.keys(groups);
    if (!names.length) throw new Error('NO_HOURS');

    let next = s.nextInvoice;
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
        'Invoice': P.title('Invoice ' + number), 'Number': P.num(number), 'Client': P.rel([clientId_(cm, client)]),
        'Week of': P.date(weekOf), 'Issue date': P.date(issued), 'Due date': P.date(due),
        'Hours': P.num(hours), 'Rate': P.num(s.rate), 'Subtotal': P.num(subtotal), 'HST': P.num(tax), 'Total': P.num(total)
      };
      let id;
      if (prev) { updatePage_(prev.id, fields); id = prev.id; }
      else { fields['Status'] = P.select('Unpaid'); id = createPage_(ds_('DS_INVOICES'), fields).id; }
      idByClient[client] = id;
      out.push({ number, client, weekOf, issued, due, hours, rate: s.rate, subtotal, tax, total,
        lines: Object.keys(services).map(k => ({ service: k, hours: services[k], amount: round2_(services[k] * s.rate) })) });
    });
    if (next !== s.nextInvoice) writeSetting_(s, S_KEYS.nextInvoice, next);
    syncWeek_(weekOf, jobs, cm, idByClient);
    return { invoices: out, settings: publicSettings_(settings_(), cm.names) };
  } finally { lock.releaseLock(); }
}

function attachPdf(pin, number, base64, filename) {
  const s = auth_(pin);
  const cm = clientsMap_();
  const inv = invoices_(cm, { property: 'Number', number: { equals: Number(number) } })[0];
  if (!inv) throw new Error('NO_INVOICE');
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), 'application/pdf', filename);

  // 1. Google Drive copy (gives a link that opens on any phone and can be shared).
  const oldId = (String(inv.pdf).match(/\/d\/([A-Za-z0-9_-]+)/) || [])[1];
  if (oldId) { try { DriveApp.getFileById(oldId).setTrashed(true); } catch (e) {} }
  const file = DriveApp.getFolderById(props_().getProperty('FOLDER_ID')).createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const url = file.getUrl();
  const update = { 'PDF link': P.url(url) };

  // 2. Attach the PDF to the invoice in Notion.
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
  updatePage_(inv.id, update);

  let emailed = false;
  if (s.emailTo) {
    MailApp.sendEmail({
      to: s.emailTo,
      subject: 'Invoice #' + number + ' — ' + s.business + ' (' + inv.client + ')',
      body: 'Invoice #' + number + ' for ' + inv.client + ' is attached.\n\nTotal: $' + inv.total.toFixed(2) + '\nDue: ' + inv.due + '\n\n' + url,
      name: s.business,
      attachments: [blob]
    });
    emailed = true;
  }
  return { url: url, emailed: emailed };
}

function setPaid(pin, number, paid, todayIso) {
  auth_(pin);
  const inv = invoices_(clientsMap_(), { property: 'Number', number: { equals: Number(number) } })[0];
  if (!inv) throw new Error('NO_INVOICE');
  updatePage_(inv.id, { 'Status': P.select(paid ? 'Paid' : 'Unpaid'), 'Paid on': P.date(paid ? todayIso : null) });
  return true;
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
