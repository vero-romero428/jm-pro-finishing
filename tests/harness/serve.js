// Local preview of the app against a fake Notion. Nothing leaves this computer
// (except the page loading jsPDF and the Archivo font from their CDNs).
//   node tests/harness/serve.js        → http://localhost:8787  (PIN 1234)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { freshInstall, setSetting } = require('./fake-gas');

const ROOT = path.join(__dirname, '../..');
const CODE = path.join(ROOT, 'apps/timesheet/Code.gs');
const PAGE = path.join(ROOT, 'apps/timesheet/dist/Index.html');
const PORT = Number(process.env.PORT || 8787);

let env;
function reset() {
  env = freshInstall(CODE);
  const { app, pin, notion } = env;
  setSetting(notion, 'Email invoices to', 'owner@example.com');
  // Sample data: last week sent as #162 and part paid, this week Mon–Wed logged.
  const mon = (offset) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset); return d.toISOString().slice(0, 10); };
  const lastMon = mon(-7);
  const lastWeek = [0, 1, 2, 3, 4].map(i => ({ date: mon(-7 + i), client: 'Stipple Be Gone', service: i === 2 ? 'Painting' : 'Taping', hours: 8 }));
  app.saveWeek(pin, lastMon, lastWeek);
  app.submitWeek(pin, lastMon, lastWeek, mon(-3));
  const thisWeek = [0, 1, 2].map(i => ({ date: mon(i), client: 'Stipple Be Gone', service: 'Flat ceiling', hours: 7.5 }));
  app.saveWeek(pin, mon(0), thisWeek);
  app.saveClient(pin, { name: 'Maria Lopez', email: 'maria@example.com', phone: '613-555-0142', address: '12 Elm St, Orléans' });
}
reset();

const SHIM = `<script>
// Stand-in for google.script.run: forwards calls to the local fake server.
window.google = { script: { get run() {
  let ok = () => {}, fail = () => {};
  const api = new Proxy({}, { get: (_, fn) => {
    if (fn === 'withSuccessHandler') return (f) => { ok = f; return api; };
    if (fn === 'withFailureHandler') return (f) => { fail = f; return api; };
    return (...args) => fetch('/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn, args }) })
      .then(r => r.json()).then(j => j.error ? fail(new Error(j.error)) : ok(j.result)).catch(e => fail(e));
  } });
  return api;
} } };
</script>`;

http.createServer((req, res) => {
  const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
  if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
    const html = fs.readFileSync(PAGE, 'utf8').replace('<head>', '<head>' + SHIM);
    return send(200, 'text/html; charset=utf-8', html);
  }
  if (req.method === 'POST' && req.url === '/run') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const { fn, args } = JSON.parse(body);
      try {
        if (typeof env.app[fn] !== 'function' || fn.endsWith('_')) throw new Error('no such function: ' + fn);
        const result = env.app[fn](...args);
        send(200, 'application/json', JSON.stringify({ result: result === undefined ? null : JSON.parse(JSON.stringify(result)) }));
      } catch (e) { send(200, 'application/json', JSON.stringify({ error: String(e.message || e) })); }
    });
    return;
  }
  if (req.url === '/__reset') { reset(); return send(200, 'text/plain', 'reset'); }
  if (req.url === '/__mail') return send(200, 'application/json', JSON.stringify(env.g._mail.map(m => ({ to: m.to, subject: m.subject, body: m.body, attachments: m.attachments.map(a => a.name + ' ' + a.bytes.length + 'b') })), null, 2));
  if (req.url.startsWith('/__pdf/')) {   // /__pdf/0 = first emailed PDF, /__pdf/last = newest
    const k = req.url.slice(7), m = k === 'last' ? env.g._mail[env.g._mail.length - 1] : env.g._mail[Number(k)];
    if (!m) return send(404, 'text/plain', 'no pdf');
    return send(200, 'application/pdf', Buffer.from(m.attachments[0].bytes));
  }
  if (req.url.startsWith('/__rows/')) return send(200, 'application/json', JSON.stringify(env.notion.rows(decodeURIComponent(req.url.slice(8))), null, 2));
  send(404, 'text/plain', 'not found');
}).listen(PORT, () => console.log('JM Pro preview on http://localhost:' + PORT + '  (PIN 1234)'));
