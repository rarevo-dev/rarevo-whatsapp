// Storage management end-to-end on real Postgres with the real backend code.
const path = require('path');
const fs = require('fs');
const os = require('os');
const B = process.argv[2];
process.env.FORGECRM_ENCRYPTION_KEY = 'e2e-key';
process.env.NODE_ENV = 'test';
process.env.MEDIA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
const Module = require('module');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { try { return origResolve.call(this, r, ...a); } catch (e) { if (!r.startsWith('.') && !r.startsWith('/')) return path.join(__dirname, 'stub.js'); throw e; } };
const R = (p) => require(path.join(B, 'src', p));

// Fake Meta media API for inbound downloads
global.fetch = async (url) => {
  const u = String(url);
  const hdr = (h) => ({ get: (k) => h[k.toLowerCase()] ?? null });
  if (/graph\.facebook\.com\/[^/]+\/MEDIA/.test(u)) {
    const id = u.split('/').pop();
    return { ok: true, status: 200, headers: hdr({}), json: async () => ({ url: `https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=${id}`, mime_type: 'image/jpeg', file_size: 150000 }) };
  }
  if (/lookaside\.fbsbx\.com/.test(u)) {
    const buf = Buffer.alloc(150000, 7);
    return { ok: true, status: 200, headers: hdr({ 'content-type': 'image/jpeg', 'content-length': String(buf.length) }), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  }
  return { ok: true, status: 200, headers: hdr({}), json: async () => ({}), text: async () => '{}' };
};

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const KB = 1024;
const ADMIN = { id: 1, role: 'admin' };

(async () => {
  const pool = R('db.js');
  const { runMigrations } = R('db/migrate.js');
  const { runInBusiness, runAsPlatform } = R('tenant.js');
  const { encrypt } = R('util/crypto.js');
  await runMigrations(pool);
  const { rows: [mg] } = await pool.query(`SELECT COUNT(*)::int AS n FROM coexistence.schema_migrations`);
  check('Migrations incl. 067 storage apply on a fresh database', mg.n >= 68, `${mg.n} applied`);

  // Existing data must be counted by the backfill: insert a library file BEFORE re-running 067.
  await pool.query(`INSERT INTO coexistence.forgecrm_users (id, username, email, password, role, display_name) VALUES
      (1,'super','super@rarevo.in','x','admin','Super Admin'),(2,'asha','asha@shop-a.in','x','bda_sales','Asha (A admin)'),(3,'ravi','ravi@shop-b.in','x','bda_sales','Ravi (B admin)'),(4,'emp','emp@shop-a.in','x','bda_sales','Agent A') ON CONFLICT (id) DO NOTHING`);
  await pool.query(`INSERT INTO coexistence.businesses (id, name, slug, status, industry) VALUES
      (1,'Shop A','shop-a','active','Bags'),(2,'Shop B','shop-b','active','Marketing'),(3,'Shop C','shop-c','paused','Food')
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, slug=EXCLUDED.slug, status=EXCLUDED.status, industry=EXCLUDED.industry`);
  await pool.query(`SELECT setval('coexistence.businesses_id_seq', 10)`);
  await pool.query(`INSERT INTO coexistence.business_members (business_id, user_id, role) VALUES (1,2,'business_manager'),(1,4,'support_agent'),(2,3,'business_manager')`);
  const tok = encrypt('T');
  await pool.query(`INSERT INTO coexistence.whatsapp_accounts (business_id, display_name, display_phone_number, phone_number_id, waba_id, access_token_encrypted, is_default, is_active)
                    VALUES (1,'A','919000000001','PNID_A','W',$1,TRUE,TRUE),(2,'B','919000000002','PNID_B','W',$1,TRUE,TRUE)`, [tok]);
  await pool.query(`INSERT INTO coexistence.contacts (business_id, wa_number, contact_number, profile_name) VALUES (1,'919000000001','91981','C1'),(1,'919000000001','91982','C2'),(2,'919000000002','91983','C3')`);

  const lib = R('routes/mediaLibrary.js').router;
  const st = R('routes/storage.js');
  const msgs = R('routes/messages.js').router;
  const { downloadOne } = R('services/mediaDownloader.js');
  const asBiz = (bid, fn) => runInBusiness(bid, fn);
  const bizReq = (bid, extra = {}) => ({ user: ADMIN, business: { id: bid }, businessActions: new Set(), ...extra });
  // Real file signatures: the upload guard refuses "images" whose bytes are not an image.
  const realBytes = (mime, n) => { const b = Buffer.alloc(n, 1); if (/jpeg/.test(mime)) Buffer.from([0xff, 0xd8, 0xff, 0xe0]).copy(b); else if (/png/.test(mime)) Buffer.from('89504e470d0a1a0a', 'hex').copy(b); else if (/pdf/.test(mime)) Buffer.from('%PDF-1.7\n').copy(b); return b; };
  const upload = (bid, name, mime, bytes) => asBiz(bid, () => lib.call('post', '/media-library', bizReq(bid, { file: { originalname: name, mimetype: mime, size: bytes, buffer: realBytes(mime, bytes) }, body: {} })));
  const dash = (bid) => asBiz(bid, () => st.router.call('get', '/storage', bizReq(bid))).then(r => r.body);

  // 1. default allocation
  let d = await dash(1);
  check('Every business gets a default allocation (5 GB) and starts empty', d.limitBytes === 5 * 1024 ** 3 && d.usedBytes === 0 && d.level === 'ok');

  // 2. Super Admin sets Shop A to 1 MB (0.0009765625 GB)
  let r = await st.platformRouter.call('put', '/businesses/:id/storage', { user: ADMIN, params: { id: '1' }, body: { limitGb: 1 / 1024, warnPcts: [80, 90] } });
  check('Super Admin changes allocation (1 MB for the test)', r.statusCode === 200 && r.body.limitBytes === 1024 * KB, JSON.stringify({ limit: r.body.limitBytes }));
  const { rows: aud } = await runAsPlatform(() => pool.query(`SELECT action, details FROM coexistence.business_audit_log WHERE business_id=1 AND action='storage.limit_changed'`));
  check('Allocation change is in the audit log (who, from, to)', aud.length === 1 && aud[0].details.toBytes === 1024 * KB);

  // 3. uploads counted in exact bytes, by category
  r = await upload(1, 'photo.png', 'image/png', 300 * KB);
  check('Upload 300 KB image → 200 OK', r.statusCode === 200, r.body.error || '');
  const photoId = r.body.media && r.body.media.id;
  r = await upload(1, 'catalogue.pdf', 'application/pdf', 400 * KB);
  check('Upload 400 KB PDF → 200 OK', r.statusCode === 200, r.body.error || '');
  d = await dash(1);
  const cat = Object.fromEntries(d.byCategory.map(c => [c.category, c]));
  check('Used = exact bytes (700 KB), by category image 300 KB / pdf 400 KB', d.usedBytes === 700 * KB && cat.image.bytes === 300 * KB && cat.pdf.bytes === 400 * KB, `used ${d.usedBytes}`);
  check('Dashboard: remaining, %, largest files, recent uploads', d.remainingBytes === 324 * KB && d.pct === 68.4 && d.largest[0].filename === 'catalogue.pdf' && d.recent.length === 2, `${d.pct}%`);

  // 4. warning levels
  r = await upload(1, 'clip.mp4', 'video/mp4', 150 * KB);
  d = await dash(1);
  check('850 KB of 1 MB → level "warning" (≥80%)', d.level === 'warning', `${d.pct}% ${d.level}`);
  r = await upload(1, 'voice.ogg', 'audio/ogg', 80 * KB);
  d = await dash(1);
  check('930 KB → level "critical" (≥90%)', d.level === 'critical', `${d.pct}% ${d.level}`);

  // 5. over the limit → rejected with a clear reason, nothing stored
  const objBefore = (await pool.query(`SELECT COUNT(*)::int n FROM coexistence.media_objects`)).rows[0].n;
  r = await upload(1, 'big.pdf', 'application/pdf', 200 * KB);
  const objAfter = (await pool.query(`SELECT COUNT(*)::int n FROM coexistence.media_objects`)).rows[0].n;
  d = await dash(1);
  check('Upload that does not fit → 413 STORAGE_LIMIT with explanation; nothing stored or counted', r.statusCode === 413 && r.body.code === 'STORAGE_LIMIT' && /Storage full/.test(r.body.error) && objAfter === objBefore && d.usedBytes === 930 * KB, r.body.error && r.body.error.slice(0, 90));

  // 6. reading existing data still works when full
  r = await asBiz(1, () => lib.call('get', '/media-library', bizReq(1)));
  check('Existing files still listed while storage is near full', r.statusCode === 200);

  // 7. delete frees space
  r = await asBiz(1, () => lib.call('delete', '/media-library/:id', bizReq(1, { params: { id: String(photoId) } })));
  d = await dash(1);
  check('Delete 300 KB image → used drops to 630 KB', r.statusCode === 200 && d.usedBytes === 630 * KB, `used ${d.usedBytes}`);

  // 8. Super Admin increases allocation → upload allowed
  await st.platformRouter.call('put', '/businesses/:id/storage', { user: ADMIN, params: { id: '1' }, body: { limitGb: 2 / 1024 } });
  r = await upload(1, 'big.pdf', 'application/pdf', 500 * KB);
  d = await dash(1);
  check('After raising to 2 MB the 500 KB upload succeeds (1130 KB used)', r.statusCode === 200 && d.usedBytes === 1130 * KB);

  // 9. WhatsApp media: counted, replaced, deleted; skipped when full
  await asBiz(1, () => pool.query(`INSERT INTO coexistence.chat_history (message_id, phone_number_id, wa_number, contact_number, direction, message_type, media_url, media_mime_type, status, timestamp)
                                   VALUES ('wamid.M1','PNID_A','919000000001','91981','incoming','image','MEDIA1','image/jpeg','received',NOW())`));
  const dl = await asBiz(1, () => downloadOne('wamid.M1'));
  d = await dash(1);
  const waRow = d.bySource.find(s => s.source === 'whatsapp');
  check('Inbound WhatsApp image downloaded → counted (150000 bytes, source whatsapp)', dl.ok && waRow.bytes === 150000, JSON.stringify(dl));
  await asBiz(1, () => pool.query(`UPDATE coexistence.chat_history SET media_size_bytes = 90000 WHERE message_id='wamid.M1'`));
  d = await dash(1);
  check('Replaced file (new size) → re-counted, not double counted', d.bySource.find(s => s.source === 'whatsapp').bytes === 90000 && d.bySource.find(s => s.source === 'whatsapp').files === 1);
  await asBiz(1, () => pool.query(`DELETE FROM coexistence.chat_history WHERE message_id='wamid.M1'`));
  d = await dash(1);
  check('Message deleted → its file no longer counted', d.bySource.find(s => s.source === 'whatsapp').bytes === 0);
  await st.platformRouter.call('put', '/businesses/:id/storage', { user: ADMIN, params: { id: '1' }, body: { limitGb: 1.2 / 1024 } });
  await asBiz(1, () => pool.query(`INSERT INTO coexistence.chat_history (message_id, phone_number_id, wa_number, contact_number, direction, message_type, message_body, media_url, media_mime_type, status, timestamp)
                                   VALUES ('wamid.M2','PNID_A','919000000001','91981','incoming','image','pic','MEDIA2','image/jpeg','received',NOW())`));
  const dl2 = await asBiz(1, () => downloadOne('wamid.M2'));
  const { rows: [m2] } = await asBiz(1, () => pool.query(`SELECT message_body, media_status, media_error FROM coexistence.chat_history WHERE message_id='wamid.M2'`));
  check('Storage full → inbound message kept, its file not saved, reason recorded', !dl2.ok && m2.message_body === 'pic' && /storage full/i.test(m2.media_error || ''), (m2.media_error || '').slice(0, 60));

  // 10. isolation
  await upload(2, 'b-logo.png', 'image/png', 50 * KB);
  const d2 = await dash(2);
  check('Shop B sees only its own storage (50 KB, 1 file)', d2.usedBytes === 50 * KB && d2.files === 1 && d2.largest.every(f => f.filename === 'b-logo.png'));
  const { rows: leak } = await asBiz(2, () => pool.query(`SELECT COUNT(*)::int n FROM coexistence.storage_files`));
  check('RLS: inside Shop B no Shop A file rows are visible', leak[0].n === 1);
  const leak2 = await asBiz(2, () => st.router.call('get', '/storage', bizReq(2))).then(x => x.body);
  check('Shop B dashboard never includes Shop A totals', leak2.usedBytes === 50 * KB);

  // 11. reconciliation
  await pool.query(`UPDATE coexistence.storage_files SET size_bytes = 1 WHERE business_id = 1 AND filename = 'catalogue.pdf'`);
  await pool.query(`DELETE FROM coexistence.storage_files WHERE business_id = 1 AND filename = 'clip.mp4'`);
  await pool.query(`INSERT INTO coexistence.media_objects (object_key, data, mime_type, size_bytes) VALUES ('library/orphan.bin', '\\x00', 'application/octet-stream', 1)`);
  r = await st.platformRouter.call('post', '/businesses/:id/storage/reconcile', { user: ADMIN, params: { id: '1' } });
  d = await dash(1);
  check('Reconcile fixes wrong size + missing ledger row, reports orphan bytes', r.body.resized === 1 && r.body.added === 1 && r.body.orphanObjects === 1 && d.usedBytes === 1130 * KB, JSON.stringify({ resized: r.body.resized, added: r.body.added, orphan: r.body.orphanObjects, used: d.usedBytes }));
  await pool.query(`DELETE FROM coexistence.media_objects WHERE object_key = (SELECT storage_key FROM coexistence.media_library WHERE original_name='voice.ogg')`);
  r = await st.platformRouter.call('post', '/businesses/:id/storage/reconcile', { user: ADMIN, params: { id: '1' } });
  check('Reconcile reports a file whose bytes are missing and stops counting it', r.body.missingObjects.some(m => m.filename === 'voice.ogg') && r.body.removed === 1);

  // 12. Super Admin overview + business cards
  r = await st.platformRouter.call('get', '/admin/storage', { user: ADMIN });
  const ov = r.body;
  check('Super Admin overview: allocated, used, remaining, per business, top, warnings',
    ov.totals.businesses === 3 && ov.totals.usedBytes === d.usedBytes - 80 * KB + 50 * KB && ov.businesses[0].name === 'Shop A' && ov.warnings.some(w => w.name === 'Shop A'), JSON.stringify(ov.totals));
  r = await st.platformRouter.call('get', '/admin/business-cards', { user: ADMIN, query: { sort: 'storage' } });
  const cards = r.body.cards; const a = cards.find(c => c.name === 'Shop A');
  check('Business cards: admin name/email, employees, customers, conversations, WhatsApp, storage',
    a && a.admin.email === 'asha@shop-a.in' && a.employees === 2 && a.customers === 2 && a.whatsapp.status === 'connected' && a.storage.usedBytes > 0 && a.storage.level !== 'ok' && cards[0].name === 'Shop A',
    JSON.stringify({ admin: a && a.admin, employees: a && a.employees, customers: a && a.customers, storage: a && a.storage }));
  r = await st.platformRouter.call('get', '/admin/business-cards', { user: ADMIN, query: { search: 'shop-b' } });
  check('Cards: search', r.body.total === 1 && r.body.cards[0].name === 'Shop B');
  r = await st.platformRouter.call('get', '/admin/business-cards', { user: ADMIN, query: { status: 'paused' } });
  check('Cards: status filter', r.body.total === 1 && r.body.cards[0].name === 'Shop C' && r.body.cards[0].whatsapp.status === 'not_connected');
  r = await st.platformRouter.call('get', '/admin/business-cards', { user: ADMIN, query: { storage: 'warning' } });
  check('Cards: storage-warning filter', r.body.total === 1 && r.body.cards[0].name === 'Shop A');
  r = await st.platformRouter.call('get', '/admin/business-cards', { user: ADMIN, query: { pageSize: '2', page: '2', sort: 'name' } });
  check('Cards: pagination', r.body.pages === 2 && r.body.cards.length === 1 && r.body.cards[0].name === 'Shop C');

  // 13. authorization
  r = await st.platformRouter.call('get', '/admin/storage', { user: { id: 2, role: 'user' } });
  const r2 = await st.platformRouter.call('put', '/businesses/:id/storage', { user: { id: 2, role: 'user' }, params: { id: '1' }, body: { limitGb: 999 } });
  check('Business admin cannot see platform storage or change allocations (403)', r.statusCode === 403 && r2.statusCode === 403);
  r = await asBiz(1, () => st.router.call('get', '/storage', { user: { id: 9, role: 'user' }, business: { id: 1 }, businessActions: new Set(['chats.view']) }));
  check('Team member without dashboard/usage permission cannot open Storage (403)', r.statusCode === 403);

  const failed = results.filter(x => !x).length;
  console.log(`\n${results.length - failed}/${results.length} storage checks passed`);
  await pool.end();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e.stack, e.sql || ''); process.exit(2); });
