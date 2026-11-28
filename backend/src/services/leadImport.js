// Lead import: column auto-mapping, value normalisation and a row-by-row plan
// (create / update / merge / skip / reject) with reasons. Pure functions — the
// route does the I/O. Original enquiry dates/times are kept exactly; when a row
// has no date the lead's enquiry_at stays empty (never the import date).

const FIELDS = [
  { key: 'name', label: 'Customer name', aliases: ['name', 'customername', 'fullname', 'contactname', 'clientname', 'customer', 'leadname'] },
  { key: 'phone', label: 'Phone number', required: true, aliases: ['phone', 'phonenumber', 'phoneno', 'mobile', 'mobilenumber', 'mobileno', 'whatsapp', 'whatsappnumber', 'contactnumber', 'number', 'contact', 'cell', 'msisdn'] },
  { key: 'email', label: 'Email', aliases: ['email', 'emailid', 'emailaddress', 'mail'] },
  { key: 'enquiry_date', label: 'Enquiry date', aliases: ['enquirydate', 'inquirydate', 'date', 'leaddate', 'createddate', 'createdon', 'enquiredon', 'datetime', 'enquirydatetime', 'timestamp', 'submittedat', 'receivedon'] },
  { key: 'enquiry_time', label: 'Enquiry time', aliases: ['enquirytime', 'inquirytime', 'time', 'leadtime'] },
  { key: 'source', label: 'Lead source', aliases: ['source', 'leadsource', 'channel', 'medium', 'platform', 'campaign'] },
  { key: 'category', label: 'Business category', aliases: ['category', 'businesscategory', 'industry', 'segment'] },
  { key: 'product', label: 'Product / service', aliases: ['product', 'service', 'productservice', 'item', 'interestedin', 'productname'] },
  { key: 'requirement', label: 'Requirement', aliases: ['requirement', 'requirements', 'message', 'query', 'enquiry', 'inquiry', 'details', 'description'] },
  { key: 'assigned', label: 'Assigned employee', aliases: ['assigned', 'assignedto', 'owner', 'agent', 'salesperson', 'executive', 'employee'] },
  { key: 'status', label: 'Lead status', aliases: ['status', 'leadstatus', 'stage'] },
  { key: 'tags', label: 'Tags', aliases: ['tags', 'tag', 'labels', 'label'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'remarks', 'remark', 'comments', 'comment'] },
];
const FIELD_KEYS = new Set(FIELDS.map(f => f.key));
const STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];
const STATUS_ALIASES = {
  new: 'new', fresh: 'new', open: 'new', pending: 'new',
  contacted: 'contacted', called: 'contacted', followup: 'contacted', 'follow-up': 'contacted', 'in progress': 'contacted', inprogress: 'contacted',
  qualified: 'qualified', interested: 'qualified', hot: 'qualified', warm: 'qualified',
  proposal: 'proposal', quoted: 'proposal', quotation: 'proposal', negotiation: 'proposal',
  won: 'won', converted: 'won', closed: 'won', 'closed won': 'won', sale: 'won', sold: 'won',
  lost: 'lost', 'not interested': 'lost', notinterested: 'lost', dead: 'lost', junk: 'lost', 'closed lost': 'lost', rejected: 'lost',
};
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Suggest a mapping { header → field key | 'custom:<header>' | '' }. */
function autoMap(headers) {
  const used = new Set();
  const mapping = {};
  for (const h of headers) {
    const n = norm(h);
    const f = FIELDS.find(x => !used.has(x.key) && (x.aliases.includes(n) || x.aliases.some(a => n.length > 4 && (n.startsWith(a) && a.length >= 5))));
    if (f) { mapping[h] = f.key; used.add(f.key); } else mapping[h] = `custom:${h}`;
  }
  return mapping;
}

function normalizePhone(v, cc = '91') {
  if (v == null || v === '') return { error: 'Phone number is missing' };
  let s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(Math.round(v))) : String(v).trim();
  if (/e\+?\d+$/i.test(s)) return { error: `Phone "${s}" was saved by Excel in scientific notation; format the column as Text and export again` };
  const plus = s.startsWith('+');
  s = s.replace(/[^\d]/g, '');
  if (!s) return { error: `Phone "${v}" has no digits` };
  if (!plus && s.startsWith('00')) s = s.slice(2);
  else if (!plus && s.length === 11 && s.startsWith('0')) s = cc + s.slice(1);
  if (!plus && s.length === 10 && cc) s = cc + s;
  if (s.length < 8 || s.length > 15) return { error: `Phone "${v}" is not a valid number (needs 8–15 digits with country code)` };
  return { value: s };
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
function validYMD(y, m, d) {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}
/** Returns { date: 'YYYY-MM-DD', time?: 'HH:MM' } or { error } . order: DMY (India default) | MDY | YMD */
function parseDateValue(v, order = 'DMY') {
  if (v == null || v === '') return {};
  if (v instanceof Date) {
    if (isNaN(v)) return { error: 'Invalid date' };
    const y = v.getUTCFullYear(), m = v.getUTCMonth() + 1, d = v.getUTCDate();
    const time = (v.getUTCHours() || v.getUTCMinutes()) ? `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` : null;
    if (y === 1899 && m === 12 && d === 30) return { timeOnly: time || '00:00' };
    return { date: `${y}-${pad(m)}-${pad(d)}`, time };
  }
  if (typeof v === 'number') return { error: `"${v}" is a number, not a date (format the column as Date)` };
  const s = String(v).trim();
  let y, m, d, rest = '';
  let mm;
  if ((mm = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(.*))?$/))) { [, y, m, d, rest] = mm; }
  else if ((mm = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[,\s]+(.*))?$/))) {
    const [, a, b, c, r] = mm; rest = r;
    y = c.length === 2 ? 2000 + Number(c) : c;
    if (order === 'MDY') { m = a; d = b; } else { d = a; m = b; }
    if (Number(m) > 12 && Number(d) <= 12 && order !== 'MDY') return { error: `"${s}" is not a valid date (day/month)` };
  } else if ((mm = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-,]+(\d{2,4})(?:[,\s]+(.*))?$/))) {
    const mon = MONTHS[mm[2].slice(0, 4).toLowerCase()] || MONTHS[mm[2].slice(0, 3).toLowerCase()];
    if (!mon) return { error: `"${s}" is not a date` };
    d = mm[1]; m = mon; y = mm[3].length === 2 ? 2000 + Number(mm[3]) : mm[3]; rest = mm[4];
  } else if ((mm = s.match(/^([A-Za-z]{3,9})[\s-]+(\d{1,2}),?[\s-]+(\d{4})(?:[,\s]+(.*))?$/))) {
    const mon = MONTHS[mm[1].slice(0, 4).toLowerCase()] || MONTHS[mm[1].slice(0, 3).toLowerCase()];
    if (!mon) return { error: `"${s}" is not a date` };
    m = mon; d = mm[2]; y = mm[3]; rest = mm[4];
  } else return { error: `"${s}" is not a date this import understands (use DD/MM/YYYY or YYYY-MM-DD)` };
  y = Number(y); m = Number(m); d = Number(d);
  if (!validYMD(y, m, d)) return { error: `"${s}" is not a real calendar date` };
  let time = null;
  if (rest) { const t = parseTimeValue(rest); if (t.error) return { error: `Time in "${s}": ${t.error}` }; time = t.time; }
  return { date: `${y}-${pad(m)}-${pad(d)}`, time };
}
function parseTimeValue(v) {
  if (v == null || v === '') return {};
  if (v instanceof Date) return { time: `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` };
  if (typeof v === 'number' && v >= 0 && v < 1) { const mins = Math.round(v * 1440); return { time: `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}` }; }
  const m = String(v).trim().match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2}(?:\.\d+)?)?\s*(am|pm|a\.m\.|p\.m\.)?(?:\s*(?:z|[+-]\d{2}:?\d{2}))?$/i);
  if (!m) return { error: `"${v}" is not a time (use 15:45 or 3:45 PM)` };
  let h = Number(m[1]); const min = Number(m[2] || 0); const ap = (m[3] || '').toLowerCase().replace(/\./g, '');
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return { error: `"${v}" is not a valid time` };
  return { time: `${pad(h)}:${pad(min)}` };
}

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const txt = (v, max = 2000) => (v == null || v === '' ? null : String(v instanceof Date ? v.toISOString().slice(0, 10) : v).trim().slice(0, max) || null);
const rawText = (v) => {
  if (v == null) return null;
  if (!(v instanceof Date)) return String(v);
  const hm = `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`;
  if (v.getUTCFullYear() === 1899) return hm;                       // Excel time-only cell
  const ymd = `${pad(v.getUTCDate())}/${pad(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`;
  return hm === '00:00' ? ymd : `${ymd} ${hm}`;
};

/**
 * Turn one sheet row into a lead record using the mapping.
 * ctx: { cc, dateOrder, members: [{id, name, email}] }
 * Returns { data, errors[], warnings[] }
 */
function buildRecord(row, mapping, ctx) {
  const errors = []; const warnings = [];
  const get = (key) => { const h = Object.keys(mapping).find(k => mapping[k] === key); return h ? row[h] : undefined; };
  const data = { custom: {} };
  data.name = txt(get('name'), 200);
  const ph = normalizePhone(get('phone'), ctx.cc);
  if (ph.error) errors.push(ph.error); else data.phone = ph.value;
  const em = txt(get('email'), 200);
  if (em) { if (emailRe.test(em)) data.email = em.toLowerCase(); else warnings.push(`Email "${em}" is not valid, left empty`); }
  const dv = get('enquiry_date'); const tv = get('enquiry_time');
  const dp = parseDateValue(dv, ctx.dateOrder);
  if (dp.error) errors.push(`Enquiry date: ${dp.error}`);
  const tp = parseTimeValue(tv);
  if (tp.error) errors.push(`Enquiry time: ${tp.error}`);
  if (!dp.error && !tp.error) {
    const date = dp.date; const time = tp.time || dp.time || dp.timeOnly || null;
    if (date) data.enquiry_local = `${date} ${time || '00:00'}`; // converted with the business time zone in SQL
    else if (tv != null && tv !== '') warnings.push('Enquiry time without a date was ignored');
    const raws = [rawText(dv), rawText(tv)].filter(Boolean);
    data.enquiry_raw = raws.length ? raws.join(' ').slice(0, 200) : null;
  }
  data.source = txt(get('source'), 120);
  data.category = txt(get('category'), 120);
  data.product = txt(get('product'), 200);
  data.requirement = txt(get('requirement'), 4000);
  data.notes = txt(get('notes'), 4000);
  const st = txt(get('status'), 60);
  if (st) {
    const s = STATUS_ALIASES[st.toLowerCase()] || (STATUSES.includes(st.toLowerCase()) ? st.toLowerCase() : null);
    if (s) data.status = s; else { data.status = 'new'; warnings.push(`Status "${st}" not recognised, set to "new" (use: ${STATUSES.join(', ')})`); }
  }
  const tg = txt(get('tags'), 1000);
  data.tags = tg ? [...new Set(tg.split(/[,;|]/).map(t => t.trim()).filter(Boolean).map(t => t.slice(0, 50)))] : [];
  const as = txt(get('assigned'), 200);
  if (as) {
    const m = ctx.members.find(x => (x.email && x.email.toLowerCase() === as.toLowerCase()) || (x.name && x.name.toLowerCase() === as.toLowerCase()));
    if (m) data.assigned_user_id = m.id; else warnings.push(`Assigned "${as}" is not a team member of this business, left unassigned`);
  }
  for (const [h, f] of Object.entries(mapping)) {
    if (f && f.startsWith('custom:') && row[h] != null && row[h] !== '') data.custom[f.slice(7)] = row[h] instanceof Date ? row[h].toISOString() : row[h];
  }
  return { data, errors, warnings };
}

/**
 * Plan every row. existing: Map(phone → lead row) from the database.
 * options.duplicates: 'skip' | 'update' | 'merge' | 'separate'
 */
function planImport(rows, mapping, ctx, existing, options = {}) {
  const mode = ['skip', 'update', 'merge', 'separate'].includes(options.duplicates) ? options.duplicates : 'skip';
  const fileSeen = new Map(); // phone → index of planned row in this file
  const plan = [];
  for (const row of rows) {
    const { data, errors, warnings } = buildRecord(row, mapping, ctx);
    const item = { row: row.__row, action: null, reasons: errors, warnings, data };
    if (errors.length) { item.action = 'reject'; plan.push(item); continue; }
    const dupInFile = fileSeen.has(data.phone);
    const dupInDb = existing.has(data.phone);
    if ((dupInFile || dupInDb) && mode !== 'separate') {
      if (mode === 'skip') { item.action = 'skip'; item.reasons = [dupInFile ? `Same phone as row ${plan[fileSeen.get(data.phone)].row} in this file` : 'Already exists (same phone)']; }
      else {
        item.action = mode; // update | merge
        item.target = dupInFile ? { fileIndex: fileSeen.get(data.phone) } : { leadId: existing.get(data.phone).id };
        item.reasons = [dupInFile ? `Same phone as row ${plan[fileSeen.get(data.phone)].row}` : 'Existing lead with this phone'];
      }
    } else item.action = 'create';
    if (!fileSeen.has(data.phone) && item.action === 'create') fileSeen.set(data.phone, plan.length);
    plan.push(item);
  }
  const counts = { total: plan.length, create: 0, update: 0, merge: 0, skip: 0, reject: 0, warnings: 0 };
  plan.forEach(p => { counts[p.action]++; if (p.warnings.length) counts.warnings++; });
  return { plan, counts, mode };
}

/** Combine a new record into an existing one (update = overwrite given fields; merge = only fill empty + union tags + append notes). */
function combine(base, incoming, mode) {
  const out = { ...base };
  const scalar = ['name', 'email', 'enquiry_local', 'enquiry_raw', 'source', 'category', 'product', 'requirement', 'status', 'assigned_user_id'];
  for (const k of scalar) {
    const v = incoming[k];
    if (v == null || v === '') continue;
    if (mode === 'update' || base[k] == null || base[k] === '') out[k] = v;
  }
  out.tags = [...new Set([...(base.tags || []), ...(incoming.tags || [])])];
  if (incoming.notes) {
    if (mode === 'update' || !base.notes) out.notes = incoming.notes;
    else if (!base.notes.includes(incoming.notes)) out.notes = `${base.notes}\n${incoming.notes}`;
  }
  out.custom = mode === 'update' ? { ...(base.custom || {}), ...(incoming.custom || {}) } : { ...(incoming.custom || {}), ...(base.custom || {}) };
  return out;
}

function toCsv(rows, headers) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [headers.map(esc).join(','), ...rows.map(r => headers.map(h => esc(r[h])).join(','))].join('\r\n');
}

module.exports = { FIELDS, FIELD_KEYS, STATUSES, autoMap, normalizePhone, parseDateValue, parseTimeValue, buildRecord, planImport, combine, toCsv };
