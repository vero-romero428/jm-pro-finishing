// Stand-ins for Notion and the Google Apps Script services, so Code.gs can run in Node.
// Nothing here talks to the internet.
'use strict';
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

const uid = () => crypto.randomUUID();

/* ------------------------------------------------------------------ */
/* Fake Notion (only what Code.gs uses)                                */
/* ------------------------------------------------------------------ */

class FakeNotion {
  constructor() { this.dbs = {}; this.ds = {}; this.pages = {}; this.uploads = {}; this.calls = 0; this.seq = 0; }

  handle(method, path, body) {
    this.calls++;
    method = method.toLowerCase();
    let m;
    if (method === 'post' && path === '/databases') return this.createDb(body);
    if ((m = path.match(/^\/data_sources\/([^/]+)\/query$/)) && method === 'post') return this.query(m[1], body);
    if ((m = path.match(/^\/data_sources\/([^/]+)$/))) {
      if (method === 'get') return this.getDs(m[1]);
      if (method === 'patch') return this.patchDs(m[1], body);
    }
    if (method === 'post' && path === '/pages') return this.createPage(body);
    if ((m = path.match(/^\/pages\/([^/]+)$/))) {
      if (method === 'get') return this.getPage(m[1]);
      if (method === 'patch') return this.patchPage(m[1], body);
    }
    if (method === 'post' && path === '/file_uploads') { const id = uid(); this.uploads[id] = body; return [200, { id }]; }
    if ((m = path.match(/^\/file_uploads\/([^/]+)\/send$/))) return [200, { id: m[1], status: 'uploaded' }];
    return [400, { message: 'fake notion: unknown route ' + method + ' ' + path }];
  }

  err(code, message) { return [code, { object: 'error', message }]; }

  createDb(body) {
    const dbId = uid(), dsId = uid();
    const title = body.title[0].text.content;
    this.dbs[dbId] = { id: dbId, title, parent: body.parent };
    const props = {};
    Object.entries(body.initial_data_source.properties).forEach(([name, def]) => { props[name] = this.propDef(name, def); });
    this.ds[dsId] = { id: dsId, title, properties: props };
    return [200, { id: dbId, data_sources: [{ id: dsId, name: title }] }];
  }

  propDef(name, def) {
    const type = Object.keys(def).find(k => k !== 'name' && k !== 'type' && k !== 'id') || def.type;
    return { id: uid().slice(0, 4), name, type, [type]: JSON.parse(JSON.stringify(def[type] || {})) };
  }

  getDs(id) {
    const ds = this.ds[id];
    if (!ds) return this.err(404, 'data source not found');
    return [200, JSON.parse(JSON.stringify(ds))];
  }

  patchDs(id, body) {
    const ds = this.ds[id];
    if (!ds) return this.err(404, 'data source not found');
    Object.entries(body.properties || {}).forEach(([name, def]) => {
      if (def && Object.keys(def).length === 1 && def.name) {   // rename
        const p = ds.properties[name]; if (!p) return;
        delete ds.properties[name]; p.name = def.name; ds.properties[def.name] = p;
        // keep the other side's synced name in step
        Object.values(this.ds).forEach(o => Object.values(o.properties).forEach(q => {
          if (q.type === 'relation' && q.relation.data_source_id === id && q.relation.dual_property && q.relation.dual_property.synced_property_name === name) q.relation.dual_property.synced_property_name = def.name;
        }));
        return;
      }
      if (def.relation) {
        const to = this.ds[def.relation.data_source_id];
        if (!to) throw new Error('relation target missing');
        let reverse = 'Related ' + ds.title; let n = 2;
        while (to.properties[reverse]) reverse = 'Related ' + ds.title + ' ' + n++;
        ds.properties[name] = { id: uid().slice(0, 4), name, type: 'relation', relation: { data_source_id: to.id, type: 'dual_property', dual_property: { synced_property_name: reverse } } };
        to.properties[reverse] = { id: uid().slice(0, 4), name: reverse, type: 'relation', relation: { data_source_id: id, type: 'dual_property', dual_property: { synced_property_name: name } } };
        return;
      }
      ds.properties[name] = this.propDef(name, def);
    });
    return [200, JSON.parse(JSON.stringify(ds))];
  }

  value(type, v) {
    switch (type) {
      case 'title': case 'rich_text': return (v[type] || []).map(t => ({ type: 'text', text: { content: t.text.content }, plain_text: t.text.content }));
      case 'number': return v.number === undefined ? null : v.number;
      case 'date': return v.date ? { start: v.date.start, end: null } : null;
      case 'select': return v.select ? { name: v.select.name } : null;
      case 'relation': return (v.relation || []).map(r => ({ id: r.id }));
      case 'url': return v.url || null;
      case 'email': return v.email || null;
      case 'phone_number': return v.phone_number || null;
      case 'checkbox': return !!v.checkbox;
      case 'files': return v.files || [];
      default: return null;
    }
  }

  empty(type) { return ({ title: [], rich_text: [], relation: [], files: [], checkbox: false })[type] ?? null; }

  setProps(page, props) {
    const ds = this.ds[page.dsId];
    Object.entries(props || {}).forEach(([name, v]) => {
      const def = ds.properties[name];
      if (!def) throw Object.assign(new Error(name + ' is not a property that exists.'), { code: 400 });
      if (def.type === 'select' && v.select && v.select.name.includes(',')) throw Object.assign(new Error('select names cannot contain commas'), { code: 400 });
      const before = def.type === 'relation' ? page.props[name].map(r => r.id) : null;
      page.props[name] = this.value(def.type, v);
      if (def.type === 'relation') this.syncReverse(page, def, before, page.props[name].map(r => r.id));
      if (def.type === 'select' && v.select) {     // Notion adds unknown select options automatically
        def.select.options = def.select.options || [];
        if (!def.select.options.some(o => o.name === v.select.name)) def.select.options.push({ name: v.select.name });
      }
    });
  }

  syncReverse(page, def, before, after) {
    const other = def.relation.dual_property.synced_property_name;
    before.filter(id => !after.includes(id)).forEach(id => { const o = this.pages[id]; if (o) o.props[other] = (o.props[other] || []).filter(r => r.id !== page.id); });
    after.filter(id => !before.includes(id)).forEach(id => { const o = this.pages[id]; if (o) { o.props[other] = o.props[other] || []; if (!o.props[other].some(r => r.id === page.id)) o.props[other].push({ id: page.id }); } });
  }

  createPage(body) {
    const dsId = body.parent.data_source_id;
    const ds = this.ds[dsId];
    if (!ds) return this.err(404, 'data source not found');
    const id = uid();
    const page = { id, dsId, created: ++this.seq, in_trash: false, props: {} };
    Object.entries(ds.properties).forEach(([n, d]) => { page.props[n] = this.empty(d.type); });
    this.pages[id] = page;
    try { this.setProps(page, body.properties); } catch (e) { delete this.pages[id]; return this.err(e.code || 400, e.message); }
    return [200, this.out(page)];
  }

  getPage(id) {
    const p = this.pages[id];
    if (!p) return this.err(404, 'page not found');
    return [200, this.out(p)];
  }

  patchPage(id, body) {
    const p = this.pages[id];
    if (!p) return this.err(404, 'page not found');
    if (body.archived !== undefined) return this.err(400, 'use in_trash');
    if (body.in_trash !== undefined) {
      p.in_trash = !!body.in_trash;
      if (p.in_trash) {   // trashed pages drop out of relations
        const ds = this.ds[p.dsId];
        Object.entries(ds.properties).forEach(([n, d]) => { if (d.type === 'relation') this.syncReverse(p, d, p.props[n].map(r => r.id), []); });
      }
    }
    try { this.setProps(p, body.properties); } catch (e) { return this.err(e.code || 400, e.message); }
    return [200, this.out(p)];
  }

  out(page) {
    const ds = this.ds[page.dsId];
    const properties = {};
    Object.entries(ds.properties).forEach(([n, d]) => {
      let v = page.props[n];
      if (v === undefined) v = this.empty(d.type);
      if (d.type === 'formula') v = { type: 'string', string: null };
      properties[n] = { id: d.id, type: d.type, [d.type]: JSON.parse(JSON.stringify(v)) };
    });
    return { object: 'page', id: page.id, in_trash: page.in_trash, url: 'https://www.notion.so/' + page.id.replace(/-/g, ''), parent: { type: 'data_source_id', data_source_id: page.dsId }, properties };
  }

  match(page, f) {
    if (!f) return true;
    if (f.and) return f.and.every(x => this.match(page, x));
    if (f.or) return f.or.some(x => this.match(page, x));
    const ds = this.ds[page.dsId];
    const def = ds.properties[f.property];
    if (!def) throw Object.assign(new Error('Could not find property with name or id: ' + f.property), { code: 400 });
    const v = page.props[f.property];
    if (f.date) { const d = v ? v.start.slice(0, 10) : null; if ('equals' in f.date) return d === f.date.equals; if (f.date.is_empty) return !d; }
    if (f.number) { if ('equals' in f.number) return v === f.number.equals; if ('greater_than' in f.number) return v !== null && v > f.number.greater_than; }
    if (f.relation) { const ids = (v || []).map(r => r.id); if (f.relation.contains) return ids.includes(f.relation.contains); if (f.relation.is_empty) return !ids.length; }
    if (f.select) { if ('equals' in f.select) return (v && v.name) === f.select.equals; }
    throw Object.assign(new Error('fake notion: unsupported filter ' + JSON.stringify(f)), { code: 400 });
  }

  query(dsId, body) {
    if (!this.ds[dsId]) return this.err(404, 'data source not found');
    let rows;
    try { rows = Object.values(this.pages).filter(p => p.dsId === dsId && !p.in_trash && this.match(p, body.filter)); }
    catch (e) { return this.err(e.code || 400, e.message); }
    rows.sort((a, b) => a.created - b.created);
    if ((body.sorts || []).some(s => s.direction === 'descending')) rows.reverse();
    const size = body.page_size || 100;
    const start = body.start_cursor ? Number(body.start_cursor) : 0;
    const slice = rows.slice(start, start + size);
    const more = start + size < rows.length;
    return [200, { results: slice.map(p => this.out(p)), has_more: more, next_cursor: more ? String(start + size) : null }];
  }

  // test helpers
  byTitle(title) { return Object.values(this.ds).find(d => d.title === title); }
  rows(title) {
    const ds = this.byTitle(title); if (!ds) return [];
    return Object.values(this.pages).filter(p => p.dsId === ds.id && !p.in_trash).sort((a, b) => a.created - b.created).map(p => this.out(p));
  }
}

/* ------------------------------------------------------------------ */
/* Fake Apps Script services                                           */
/* ------------------------------------------------------------------ */

function makeGlobals(notion, opts) {
  const store = Object.assign({}, (opts && opts.properties) || {});
  const cache = {};
  const drive = { files: {}, folders: {} };
  const mail = [];
  const log = [];

  // Fake Gmail: drafts live in threads; _send(draftId) turns a draft into a sent message.
  const gmail = (() => {
    const drafts = {}, threads = {};
    return {
      _drafts: drafts, _threads: threads,
      createDraft: (to, subject, body, opts) => {
        const id = 'r' + uid().slice(0, 8), tid = 't' + uid().slice(0, 8);
        const msg = { isDraft: () => true, getDate: () => new Date(), getThread: () => ({ getId: () => tid }) };
        threads[tid] = { msgs: [msg] };
        drafts[id] = { id, to, subject, body, opts, tid, deleted: false };
        return { getId: () => id, getMessage: () => msg };
      },
      getDraft: id => {
        const d = drafts[id]; if (!d || d.deleted) throw new Error('no draft');
        return { deleteDraft: () => { d.deleted = true; delete threads[d.tid]; } };
      },
      getThreadById: tid => threads[tid] ? { getMessages: () => threads[tid].msgs } : null,
      _send: (id, date) => { const d = drafts[id]; d.deleted = true; threads[d.tid].msgs = [{ isDraft: () => false, getDate: () => date || new Date() }]; }
    };
  })();

  const blob = (bytes, type, name) => ({ bytes, type, name, getBytes: () => bytes, getName: () => name });

  return {
    _mail: mail, _gmail: gmail, _drive: drive, _log: log, _props: store, _cache: cache,
    console,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: k => { delete store[k]; }
    }) },
    CacheService: { getScriptCache: () => ({
      get: k => (k in cache ? cache[k] : null),
      put: (k, v) => { cache[k] = String(v); },
      remove: k => { delete cache[k]; }
    }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Logger: { log: m => log.push(String(m)) },
    Utilities: {
      sleep: () => {},
      base64Decode: s => Buffer.from(s, 'base64'),
      newBlob: blob
    },
    UrlFetchApp: { fetch: (url, o) => {
      const path = url.replace('https://api.notion.com/v1', '');
      const auth = o.headers && o.headers.Authorization;
      if (!auth || !auth.startsWith('Bearer ')) return resp(401, { message: 'no token' });
      if (o.headers['Notion-Version'] !== '2026-03-11') return resp(400, { message: 'wrong Notion-Version' });
      const body = o.payload && typeof o.payload === 'string' ? JSON.parse(o.payload) : o.payload;
      const [code, json] = notion.handle(o.method || 'get', path, body);
      return resp(code, json);
    } },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW' },
      createFolder: name => { const id = 'folder-' + uid().slice(0, 8); drive.folders[id] = name; return { getId: () => id }; },
      getFolderById: id => ({ createFile: b => {
        const fid = 'file' + uid().replace(/-/g, '').slice(0, 20);
        drive.files[fid] = { name: b.name, size: b.bytes.length, folder: id, trashed: false };
        return { getId: () => fid, setSharing: () => {}, getUrl: () => 'https://drive.google.com/file/d/' + fid + '/view' };
      } }),
      getFileById: fid => { const f = drive.files[fid]; if (!f) throw new Error('no file'); return { setTrashed: t => { f.trashed = !!t; } }; }
    },
    MailApp: { sendEmail: m => mail.push(m) },
    GmailApp: gmail,
    HtmlService: { createHtmlOutputFromFile: () => ({ setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } }), XFrameOptionsMode: { ALLOWALL: 1 } }
  };
  function resp(code, json) { return { getResponseCode: () => code, getContentText: () => JSON.stringify(json) }; }
}

/** Load a Code.gs file into a sandbox. Returns the sandbox (call its functions directly). */
function loadScript(file, notion, globals) {
  const ctx = vm.createContext(Object.assign({}, globals));   // own scope per script; services (and their data) are shared
  // `const`/function declarations stay inside the script; expose functions on the context.
  const src = fs.readFileSync(file, 'utf8');
  const names = [...src.matchAll(/^function\s+([A-Za-z0-9_]+)\s*\(/gm)].map(m => m[1]);
  vm.runInContext(src + '\n;' + names.map(n => `this.${n} = ${n};`).join('\n'), ctx, { filename: file });
  return ctx;
}

/** A ready-to-use install: fake Notion with setup() run and a known PIN. */
function freshInstall(codeFile, { pin = '1234' } = {}) {
  const notion = new FakeNotion();
  const g = makeGlobals(notion, { properties: { NOTION_TOKEN: 'secret_test', NOTION_PAGE: 'https://www.notion.so/JM-Pro-Finishing-0123456789abcdef0123456789abcdef' } });
  const app = loadScript(codeFile, notion, g);
  app.setup();
  setSetting(notion, 'App PIN', pin);
  setSetting(notion, 'Email invoices to', 'owner@example.com');
  setSetting(notion, 'How to pay', 'Interac e-Transfer to owner@example.com');
  g._cache && Object.keys(g._cache).forEach(k => delete g._cache[k]);
  return { notion, g, app, pin };
}

function setSetting(notion, label, value) {
  const ds = notion.byTitle('Settings');
  const page = Object.values(notion.pages).find(p => p.dsId === ds.id && !p.in_trash && p.props.Setting[0] && p.props.Setting[0].plain_text === label);
  const v = [{ type: 'text', text: { content: value }, plain_text: value }];
  if (page) page.props.Value = v;
  else notion.handle('post', '/pages', { parent: { data_source_id: ds.id }, properties: { Setting: { title: [{ text: { content: label } }] }, Value: { rich_text: [{ text: { content: value } }] } } });
}

module.exports = { FakeNotion, makeGlobals, loadScript, freshInstall, setSetting };
