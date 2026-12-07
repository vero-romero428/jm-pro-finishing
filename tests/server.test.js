// Run with:  node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { FakeNotion, makeGlobals, loadScript, freshInstall, setSetting } = require('./harness/fake-gas');

const CODE = path.join(__dirname, '../apps/timesheet/Code.gs');
const LIVE = path.join(__dirname, 'fixtures/Code.live-2026-11-26.gs');
const MON = '2026-11-16', TODAY = '2026-11-21';
const day = (n) => { const d = new Date(2026, 10, 16 + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const job = (n, hours, service = 'Taping', client = 'Stipple Be Gone') => ({ date: day(n), client, service, hours });
const plain = (x) => JSON.parse(JSON.stringify(x));   // objects from the sandbox → normal objects

test('fresh setup makes every database and starts invoices at 162', () => {
  const { notion, app, pin } = freshInstall(CODE);
  const titles = Object.values(notion.ds).map(d => d.title).sort();
  assert.deepEqual(titles, ['Clients', 'Estimates', 'Invoices', 'Line Items', 'Payments', 'Settings', 'Time Entries']);
  const st = app.getState(pin);
  assert.equal(st.settings.nextInvoice, 162);
  assert.equal(st.settings.nextEstimate, 1);
  assert.equal(st.settings.sqftPaint, 3.75);
  assert.deepEqual(plain(st.clients).map(c => c.name), ['Stipple Be Gone']);
  // running again changes nothing
  app.setup(); app.upgrade();
  assert.equal(Object.keys(notion.ds).length, 7);
});

test('wrong PIN is refused; a PIN changed in Notion works straight away', () => {
  const { notion, app, pin } = freshInstall(CODE);
  assert.throws(() => app.getState('0000'), /WRONG_PIN/);
  app.getWeek(pin, MON);                 // fills the settings cache
  setSetting(notion, 'App PIN', '9876');
  assert.doesNotThrow(() => app.getWeek('9876', MON));
});

test('settings cache cuts Notion calls on each save', () => {
  const { notion, app, pin } = freshInstall(CODE);
  app.saveWeek(pin, MON, [job(0, 8)]);
  const before = notion.calls;
  app.saveWeek(pin, MON, [job(0, 8)]);
  const cached = notion.calls - before;
  assert.ok(cached <= 4, 'saveWeek with nothing changed used ' + cached + ' Notion calls');
});

test('weekly hours: weekend days are kept and the invoice gets line items', () => {
  const { notion, app, pin } = freshInstall(CODE);
  const jobs = [job(0, 8), job(1, 6, 'Painting'), job(5, 4)];   // Mon, Tue, Saturday
  app.saveWeek(pin, MON, jobs);
  assert.deepEqual(plain(app.getWeek(pin, MON)).map(r => r.date).sort(), [day(0), day(1), day(5)]);
  // saving again must not delete the Saturday row
  app.saveWeek(pin, MON, jobs);
  assert.equal(notion.rows('Time Entries').length, 3);

  const res = plain(app.submitWeek(pin, MON, jobs, TODAY));
  assert.equal(res.invoices.length, 1);
  const inv = res.invoices[0];
  assert.equal(inv.number, 162);
  assert.equal(inv.hours, 18);
  assert.equal(inv.subtotal, 630);
  assert.equal(inv.tax, 81.9);
  assert.equal(inv.total, 711.9);
  assert.deepEqual(inv.lines.map(l => [l.service, l.qty]), [['Taping', 12], ['Painting', 6]]);   // Settings order

  const st = plain(app.getState(pin));
  assert.equal(st.settings.nextInvoice, 163);
  assert.equal(st.invoices[0].type, 'Weekly hours');
  assert.equal(st.invoices[0].balance, 711.9);
  assert.deepEqual(st.draftWeeks, []);

  // change hours + resubmit keeps the number and updates the lines
  const again = plain(app.submitWeek(pin, MON, [job(0, 8)], '2026-11-24'));
  assert.equal(again.invoices[0].number, 162);
  assert.equal(again.invoices[0].issued, TODAY);
  const detail = plain(app.getInvoice(pin, inv.id));
  assert.deepEqual(detail.lines.map(l => [l.service, l.qty, l.amount]), [['Taping', 8, 280]]);
  assert.equal(notion.rows('Line Items').length, 1);
  assert.equal(plain(app.getState(pin)).settings.nextInvoice, 163);
});

test('one-off invoice: new client, line items, HST, no week', () => {
  const { notion, app, pin } = freshInstall(CODE);
  const clients = plain(app.saveClient(pin, { name: 'Maria Lopez', email: 'maria@example.com', address: '12 Elm St, Orléans' }));
  assert.equal(clients.find(c => c.name === 'Maria Lopez').billing, 'By the job');

  const res = plain(app.saveInvoice(pin, {
    client: 'Maria Lopez', jobAddress: '12 Elm St, Orléans', notes: 'Thanks Maria',
    lines: [
      { service: 'Flat ceiling', desc: 'Living room ceiling', unit: 'Flat', price: 1200 },
      { service: 'Painting', desc: 'Hallway walls', unit: 'Sq ft', qty: 200, price: 3.75 },
      { service: 'Painting', desc: 'empty line', unit: 'Each', qty: 0, price: 50 }
    ]
  }, TODAY));
  assert.equal(res.invoice.number, 162);
  assert.equal(res.invoice.type, 'One-off');
  assert.equal(res.invoice.weekOf, '');
  assert.equal(res.invoice.subtotal, 1950);
  assert.equal(res.invoice.tax, 253.5);
  assert.equal(res.invoice.total, 2203.5);
  assert.equal(res.invoice.due, '2026-12-21');
  assert.equal(res.lines.length, 2, 'zero-amount line dropped');
  assert.equal(notion.rows('Line Items').length, 2);

  // change it: same number, lines replaced
  const changed = plain(app.saveInvoice(pin, { id: res.invoice.id, client: 'Maria Lopez', lines: [{ service: 'Flat ceiling', unit: 'Flat', price: 1000 }] }, '2026-11-25'));
  assert.equal(changed.invoice.number, 162);
  assert.equal(changed.invoice.issued, TODAY);
  assert.equal(changed.invoice.total, 1130);
  assert.equal(notion.rows('Line Items').length, 1);
  assert.equal(plain(app.getState(pin)).settings.nextInvoice, 163);

  // the hours tab still starts fresh; one-off invoices have no week
  assert.deepEqual(plain(app.getState(pin)).draftWeeks, []);
  assert.throws(() => app.saveInvoice(pin, { client: 'Maria Lopez', lines: [] }, TODAY), /NO_LINES/);
  assert.throws(() => app.saveInvoice(pin, { client: '', lines: [{ unit: 'Flat', price: 5 }] }, TODAY), /NO_CLIENT/);
});

test('numbers come from Notion, not just the Settings counter', () => {
  const { app, pin, notion } = freshInstall(CODE);
  const one = (n) => plain(app.saveInvoice(pin, { client: 'A', lines: [{ unit: 'Flat', price: n }] }, TODAY)).invoice.number;
  assert.equal(one(10), 162);
  assert.equal(one(20), 163);
  // Someone sets the counter back by mistake: numbers still don't repeat.
  setSetting(notion, 'Next invoice #', '5');
  assert.equal(one(30), 164);
  assert.equal(plain(app.getState(pin)).settings.nextInvoice, 165);
  // A payment with no method is fine.
  const inv = plain(app.getState(pin)).invoices.find(i => i.number === 164);
  const d = plain(app.addPayment(pin, inv.id, inv.total, TODAY, ''));
  assert.equal(d.invoice.status, 'Paid');
  assert.equal(d.payments[0].method, '');
});

test('payments: part paid, paid in full, undo', () => {
  const { app, pin } = freshInstall(CODE);
  const { invoice } = plain(app.saveInvoice(pin, { client: 'Maria Lopez', lines: [{ service: 'Taping', unit: 'Flat', price: 1000 }] }, TODAY));
  assert.equal(invoice.total, 1130);
  assert.equal(invoice.status, 'Created');

  // Created → Sent, and undo while nothing is paid
  let d = plain(app.markSent(pin, invoice.id, '2026-11-21'));
  assert.equal(d.invoice.status, 'Sent');
  assert.equal(d.invoice.sentOn, '2026-11-21');
  d = plain(app.markNotSent(pin, invoice.id));
  assert.equal(d.invoice.status, 'Created');
  assert.equal(d.invoice.sentOn, '');
  plain(app.markSent(pin, invoice.id, '2026-11-21'));

  d = plain(app.addPayment(pin, invoice.id, 300, '2026-11-22', 'e-Transfer'));
  assert.equal(d.invoice.status, 'Part paid');
  assert.equal(d.invoice.amountPaid, 300);
  assert.equal(d.invoice.balance, 830);
  assert.equal(d.payments.length, 1);

  d = plain(app.addPayment(pin, invoice.id, 830, '2026-12-01', 'Cheque'));
  assert.equal(d.invoice.status, 'Paid');
  assert.equal(d.invoice.paidOn, '2026-12-01');
  assert.equal(d.invoice.balance, 0);

  d = plain(app.removePayment(pin, invoice.id, d.payments[1].id));
  assert.equal(d.invoice.status, 'Part paid');
  assert.equal(d.invoice.paidOn, '');

  d = plain(app.markUnpaid(pin, invoice.id));
  assert.equal(d.invoice.status, 'Sent');   // back to sent, not created
  assert.equal(d.payments.length, 0);
  assert.throws(() => app.addPayment(pin, invoice.id, 0, TODAY, 'Cash'), /NO_AMOUNT/);
});

test('estimates: draft → sent → accepted → invoice', () => {
  const { notion, app, pin } = freshInstall(CODE);
  const lines = [{ service: 'Painting', desc: 'Main floor walls', unit: 'Sq ft', qty: 400, price: 3.75 }];
  let r = plain(app.saveEstimate(pin, { client: 'Dan Roy', jobAddress: '5 Pine Cres', lines, lateTerms: true }, '2026-11-20', 'Draft'));
  assert.equal(r.estimate.label, 'E-001');
  assert.equal(r.estimate.status, 'Draft');
  assert.equal(r.estimate.total, 1695);   // 1500 + 13%
  assert.equal(r.estimate.lateTerms, true);
  const id = r.estimate.id;

  r = plain(app.saveEstimate(pin, { id, client: 'Dan Roy', jobAddress: '5 Pine Cres', lines, lateTerms: true }, TODAY, 'Sent'));
  assert.equal(r.estimate.status, 'Sent');
  assert.equal(r.estimate.issued, TODAY);
  assert.equal(r.estimate.validUntil, '2026-12-21');
  assert.equal(plain(app.getState(pin)).settings.nextEstimate, 2);

  // fixing a typo later keeps Sent and the date
  r = plain(app.saveEstimate(pin, { id, client: 'Dan Roy', jobAddress: '5 Pine Crescent', lines }, '2026-11-23', 'Draft'));
  assert.equal(r.estimate.status, 'Sent');
  assert.equal(r.estimate.issued, TODAY);

  const est = plain(app.getEstimate(pin, id));
  assert.equal(est.lines.length, 1);

  const inv = plain(app.saveInvoice(pin, { client: 'Dan Roy', jobAddress: '5 Pine Crescent', lines: est.lines, estimateId: id }, '2026-12-05'));
  assert.equal(inv.invoice.type, 'From estimate');
  assert.equal(inv.invoice.total, 1695);
  const after = plain(app.getEstimate(pin, id));
  assert.equal(after.estimate.status, 'Accepted');
  assert.deepEqual(after.invoices.map(i => i.number), [162]);
  assert.equal(plain(app.getInvoice(pin, inv.invoice.id)).estimate.label, 'E-001');

  plain(app.setEstimateStatus(pin, id, 'Declined'));
  assert.equal(plain(app.getEstimate(pin, id)).estimate.status, 'Declined');
  assert.throws(() => app.setEstimateStatus(pin, id, 'Maybe'), /BAD_STATUS/);
  assert.equal(notion.rows('Clients').find(c => c.properties.Name.title[0].plain_text === 'Dan Roy').properties.Billing.select.name, 'By the job');
});

test('PDFs: saved to Drive, attached in Notion, emailed; a new PDF replaces the old one', () => {
  const { g, app, pin } = freshInstall(CODE);
  const { invoice } = plain(app.saveInvoice(pin, { client: 'Maria Lopez', lines: [{ unit: 'Flat', price: 100 }] }, TODAY));
  const b64 = Buffer.from('%PDF-1.4 test').toString('base64');
  const a = plain(app.attachPdf(pin, 'invoice', invoice.id, b64, 'INVOICE_162.pdf'));
  assert.ok(a.emailed);
  assert.match(g._mail[0].subject, /^Invoice #162 — JM Pro Finishing \(Maria Lopez\)$/);
  const b = plain(app.attachPdf(pin, 'invoice', invoice.id, b64, 'INVOICE_162.pdf'));
  assert.notEqual(a.url, b.url);
  const files = Object.values(g._drive.files);
  assert.deepEqual(files.map(f => f.trashed), [true, false]);
  assert.equal(plain(app.getInvoice(pin, invoice.id)).invoice.pdf, b.url);

  const { estimate } = plain(app.saveEstimate(pin, { client: 'Dan Roy', lines: [{ unit: 'Flat', price: 100 }] }, TODAY, 'Sent'));
  app.attachPdf(pin, 'estimate', estimate.id, b64, 'ESTIMATE_E-001.pdf');
  assert.match(g._mail[2].subject, /^Estimate E-001 — JM Pro Finishing \(Dan Roy\)$/);
  assert.match(g._mail[2].body, /Valid until: 2026-12-21/);
});

test('upgrade: an install made by the live code keeps working', () => {
  // 1. Build data with the exact code that is live today.
  const notion = new FakeNotion();
  const g = makeGlobals(notion, { properties: { NOTION_TOKEN: 'secret_test', NOTION_PAGE: 'https://www.notion.so/JM-Pro-0123456789abcdef0123456789abcdef' } });
  const live = loadScript(LIVE, notion, g);
  live.setup();
  setSetting(notion, 'App PIN', '1234');
  live.saveWeek('1234', MON, [job(0, 8), job(1, 7, 'Painting')]);
  live.submitWeek('1234', MON, [job(0, 8), job(1, 7, 'Painting')], TODAY);      // invoice 162
  live.setPaid('1234', 162, true, '2026-11-25');
  const wk2 = '2026-11-23';
  live.saveWeek('1234', wk2, [{ date: '2026-11-23', client: 'Stipple Be Gone', service: 'Taping', hours: 9 }]);
  live.submitWeek('1234', wk2, [{ date: '2026-11-23', client: 'Stipple Be Gone', service: 'Taping', hours: 9 }], '2026-11-27'); // 163
  assert.equal(Object.keys(notion.ds).length, 4);

  // 2. Paste the new code and run upgrade().
  const app = loadScript(CODE, notion, g);
  app.upgrade();
  app.upgrade();   // twice is fine
  assert.equal(Object.keys(notion.ds).length, 7);

  // 3. Old invoices read correctly.
  const st = plain(app.getState('1234'));
  assert.equal(st.settings.nextInvoice, 164);
  const i162 = st.invoices.find(i => i.number === 162), i163 = st.invoices.find(i => i.number === 163);
  assert.equal(i162.type, 'Weekly hours');
  assert.equal(i162.status, 'Paid');
  assert.equal(i162.balance, 0);
  assert.equal(i163.balance, 9 * 35 * 1.13);
  assert.equal(i163.status, 'Sent');   // old "Unpaid" invoices were already sent
  assert.equal(st.clients[0].billing, 'Hourly');

  // lines are rebuilt from hours for invoices made before line items
  const d = plain(app.getInvoice('1234', i162.id));
  assert.deepEqual(d.lines.map(l => [l.service, l.qty]), [['Taping', 8], ['Painting', 7]]);
  assert.equal(d.payments.length, 0);

  // Change hours on an old, already-paid week: still Paid, now has line items.
  const r = plain(app.submitWeek('1234', MON, [job(0, 8), job(1, 7, 'Painting')], '2026-11-30'));
  assert.equal(r.invoices[0].number, 162);
  assert.equal(plain(app.getInvoice('1234', i162.id)).invoice.status, 'Paid');
  assert.equal(notion.rows('Line Items').length, 2);

  // A payment on the unpaid old invoice works.
  const p = plain(app.addPayment('1234', i163.id, 100, '2026-12-01', 'e-Transfer'));
  assert.equal(p.invoice.status, 'Part paid');

  // Next one-off continues the numbering.
  assert.equal(plain(app.saveInvoice('1234', { client: 'New Person', lines: [{ unit: 'Flat', price: 50 }] }, '2026-12-01')).invoice.number, 164);
});

test('before upgrade, the new code says to run upgrade', () => {
  const notion = new FakeNotion();
  const g = makeGlobals(notion, { properties: { NOTION_TOKEN: 'x', NOTION_PAGE: '0123456789abcdef0123456789abcdef' } });
  loadScript(LIVE, notion, g).setup();
  setSetting(notion, 'App PIN', '1234');
  const app = loadScript(CODE, notion, g);
  assert.throws(() => app.getState('1234'), /choose upgrade in the function menu/);
});

test('Gmail drafts: off by default, then a draft to the client, marked Sent once he sends it', () => {
  const { app, pin, notion, g } = freshInstall(CODE);
  const PDF = 'JVBERi0xLjQK';   // "%PDF-1.4"
  app.saveWeek(pin, MON, [job(0, 8), job(1, 8)]);
  const week = plain(app.submitWeek(pin, MON, [job(0, 8), job(1, 8)], TODAY)).invoices[0];

  // Off: nothing in Gmail.
  let r = plain(app.attachPdf(pin, 'invoice', week.id, PDF, 'INVOICE_162.pdf'));
  assert.equal(r.draft, false);
  assert.equal(Object.keys(g._gmail._drafts).length, 0);

  // On, with the client's email, e-transfer address (taken from "How to pay") and signature.
  setSetting(notion, 'Gmail drafts', 'On');
  setSetting(notion, 'Email signature', 'Sam');
  app.saveClient(pin, { name: 'Stipple Be Gone', email: 'billing@example.com' });
  Object.keys(g._cache).forEach(k => delete g._cache[k]);   // settings are cached for 10 minutes
  r = plain(app.attachPdf(pin, 'invoice', week.id, PDF, 'INVOICE_162.pdf'));
  assert.equal(r.draft, true);
  assert.equal(r.draftTo, 'billing@example.com');
  const d1 = Object.values(g._gmail._drafts)[0];
  assert.equal(d1.subject, 'Invoice #162 for the week of Nov 16');
  assert.equal(d1.body, "Hi Stipple Be Gone,\n\nHere's the invoice for the week of Nov 16 – 20.\n\nPlease send an e-transfer to owner@example.com.\n\nThanks,\nSam");
  assert.equal(d1.opts.attachments.length, 1);
  assert.match(d1.opts.htmlBody, /^<p>Hi Stipple Be Gone,<\/p>/);

  // Making the PDF again replaces the draft instead of adding a second one.
  plain(app.attachPdf(pin, 'invoice', week.id, PDF, 'INVOICE_162.pdf'));
  const live = Object.values(g._gmail._drafts).filter(d => !d.deleted);
  assert.equal(live.length, 1);
  assert.notEqual(live[0].id, d1.id);
  assert.equal(plain(app.getInvoice(pin, week.id)).invoice.status, 'Created');

  // He sends it from Gmail: the app notices and marks it Sent on that day.
  g._gmail._send(live[0].id, new Date(2026, 11, 1, 9, 30));
  const after = plain(app.getInvoice(pin, week.id)).invoice;
  assert.equal(after.status, 'Sent');
  assert.equal(after.sentOn, '2026-12-01');

  // A one-off job for a client with no email: the draft is made with no To, job wording.
  const job1 = plain(app.saveInvoice(pin, { client: 'Maria Lopez', lines: [{ desc: 'Ceilings', unit: 'Flat', price: 1000 }] }, TODAY)).invoice;
  r = plain(app.attachPdf(pin, 'invoice', job1.id, PDF, 'INVOICE_163.pdf'));
  assert.equal(r.draftTo, '');
  const d2 = Object.values(g._gmail._drafts).find(d => !d.deleted && d.subject !== d1.subject);
  assert.equal(d2.subject, 'Your invoice from JM Pro Finishing');
  assert.ok(!/[{}]/.test(d2.body));
});

test('email templates: lines with missing info are left out, not left blank', () => {
  const { app, pin, notion, g } = freshInstall(CODE);
  setSetting(notion, 'Gmail drafts', 'On');
  setSetting(notion, 'How to pay', 'Cheque or cash');   // no email in it, and no E-transfer email
  app.saveClient(pin, { name: 'Stipple Be Gone', email: 'billing@example.com' });
  app.saveWeek(pin, MON, [job(0, 8)]);
  const inv = plain(app.submitWeek(pin, MON, [job(0, 8)], TODAY)).invoices[0];
  plain(app.attachPdf(pin, 'invoice', inv.id, 'JVBERi0xLjQK', 'x.pdf'));
  const d = Object.values(g._gmail._drafts)[0];
  assert.equal(d.body, "Hi Stipple Be Gone,\n\nHere's the invoice for the week of Nov 16 – 20.\n\nThanks,");
  assert.ok(!/[{}]|to \./.test(d.body));
});
