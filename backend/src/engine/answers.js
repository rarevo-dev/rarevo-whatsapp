// Reads a customer's typed answer for the "Ask a question" block.
// readAnswer() -> { ok: true, value } or { ok: false, hint } (hint = what to tell the customer).
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const NOT_A_NAME = /^(hi+|hello|hey|ok(ay)?|yes|no|menu|start|stop|help|thanks?|thank you|price|cancel|skip|good (morning|evening|afternoon))$/i;
const TYPES = ['text', 'name', 'phone', 'email', 'number', 'date', 'multi', 'file'];

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const show = (d) => `${d.getUTCDate()} ${cap(MONTHS[d.getUTCMonth()])} ${d.getUTCFullYear()}`;
/** Today in the business time zone, as a UTC midnight date. */
function today(tz, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now).map(x => [x.type, Number(x.value)]));
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
}
const plus = (d, n) => new Date(d.getTime() + n * 86400000);

/** Day-first dates, month names, today / tomorrow and weekday names. */
function parseDate(text, base) {
  const t = String(text || '').toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  if (t === 'today') return base;
  if (t === 'tomorrow' || t === 'tmrw') return plus(base, 1);
  const wd = /^(?:next |this |on )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/.exec(t);
  if (wd) return plus(base, ((DAYS.indexOf(wd[1]) - base.getUTCDay() + 7) % 7) || 7);
  let y; let m; let d; let x;
  if ((x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = /^(\d{1,2})[-/. ](\d{1,2})(?:[-/. ](\d{4}|\d{2}))?$/.exec(t))) [d, m, y] = [+x[1], +x[2], x[3] && +x[3]];
  else if ((x = /^(?:[a-z]{3,9} )?(\d{1,2})[- ]?([a-z]{3,9})(?:[- ](\d{4}|\d{2}))?$/.exec(t))) [d, m, y] = [+x[1], MONTHS.indexOf(x[2].slice(0, 3)) + 1, x[3] && +x[3]];
  else if ((x = /^([a-z]{3,9}) (\d{1,2})(?: (\d{4}|\d{2}))?$/.exec(t))) [m, d, y] = [MONTHS.indexOf(x[1].slice(0, 3)) + 1, +x[2], x[3] && +x[3]];
  else return null;
  if (y && y < 100) y += 2000;
  const make = (yy) => { const r = new Date(Date.UTC(yy, m - 1, d)); return r.getUTCMonth() === m - 1 && r.getUTCDate() === d ? r : null; };
  if (!m || !d) return null;
  if (y) return make(y);
  const r = make(base.getUTCFullYear());
  return r && r < base ? make(base.getUTCFullYear() + 1) : r; // no year: the next time it comes round
}

/** Buttons for the next days, e.g. "Tue, 29 Dec 2026". `closed` = weekdays not offered (0 = Sunday). */
function nextDays(tz, { count = 7, closed = [], now } = {}) {
  const base = today(tz, now); const out = [];
  for (let i = 1; out.length < count && i <= 30; i++) {
    const d = plus(base, i);
    if (!closed.map(Number).includes(d.getUTCDay())) out.push({ id: `d${i}`, title: `${cap(DAYS[d.getUTCDay()])}, ${show(d)}` });
  }
  return out;
}

function readAnswer(node, { text, messageType, fileName, hasMedia }, { tz = 'Asia/Kolkata', now } = {}) {
  const t = String(text || '').trim();
  const no = (hint) => ({ ok: false, hint });
  const type = TYPES.includes(node.answerType) ? node.answerType : 'text';
  if (node.optional && /^(skip|no|none|na|n\/a|-)$/i.test(t)) return { ok: true, value: '' };
  if (type === 'file') {
    return hasMedia && ['document', 'image'].includes(messageType) ? { ok: true, value: fileName || 'File' } : no('Please send it as a PDF, document or photo.');
  }
  if (hasMedia || !t || ['sticker', 'location', 'contacts', 'audio', 'voice'].includes(messageType)) return no('Please type your answer.');
  if (type === 'name') {
    const n = t.replace(/^(my name is|i am|i'm|this is|name\s*[:-])\s*/i, '').replace(/[.!]+$/, '').replace(/\s+/g, ' ').trim();
    if (NOT_A_NAME.test(n) || !/^[\p{L}\p{M}][\p{L}\p{M}.' -]{1,59}$/u.test(n) || n.split(' ').length > 5) return no('Please type your full name.');
    return { ok: true, value: n };
  }
  if (type === 'email') {
    const m = /[^\s@<>,;:]+@[^\s@<>,;:]+\.[^\s@<>,;:]{2,}/.exec(t);
    return m ? { ok: true, value: m[0].replace(/[.,]+$/, '').toLowerCase() } : no('Please type a correct email, for example name@gmail.com.');
  }
  if (type === 'phone') {
    let d = t.replace(/\D/g, '').replace(/^00/, '');
    if (/^0?[6-9]\d{9}$/.test(d)) d = `91${d.slice(-10)}`; // Indian mobile typed without country code
    return d.length >= 10 && d.length <= 15 && !/[a-z]{4,}/i.test(t) ? { ok: true, value: d } : no('Please type a correct phone number with 10 digits.');
  }
  if (type === 'number') {
    const m = /^(?:rs\.?|inr|₹|\$)?\s*(-?\d[\d,]*(?:\.\d+)?)\s*[a-z.%]*(?:\s[a-z]+)?$/i.exec(t);
    const n = m ? Number(m[1].replace(/,/g, '')) : NaN;
    if (!Number.isFinite(n)) return no('Please type a number.');
    const lo = node.min === '' || node.min == null ? -Infinity : Number(node.min);
    const hi = node.max === '' || node.max == null ? Infinity : Number(node.max);
    if (n < lo || n > hi) return no(hi === Infinity ? `Please type ${lo} or more.` : lo === -Infinity ? `Please type ${hi} or less.` : `Please type a number from ${lo} to ${hi}.`);
    return { ok: true, value: String(n) };
  }
  if (type === 'date') {
    const base = today(tz, now); const d = parseDate(t, base);
    if (!d) return no('Please type a date, for example 25/12/2026 or tomorrow.');
    if (node.dateRule !== 'any' && node.dateRule !== 'past' && d < base) return no('This date has passed. Please choose a coming date.');
    if (node.dateRule === 'past' && d > base) return no('Please type a date that has passed.');
    if (node.dateRule !== 'any' && node.dateRule !== 'past' && (node.closedDays || []).map(Number).includes(d.getUTCDay())) return no('We are closed on that day. Please choose another date.');
    return { ok: true, value: show(d) };
  }
  if (type === 'multi') {
    const opts = (node.options || []).map(o => String((o && o.title) || '').trim()).filter(Boolean);
    const picked = new Set();
    if (/^all$/i.test(t)) opts.forEach(o => picked.add(o));
    else if (/^\d{1,2}(\s*(,|and|&|\s)\s*\d{1,2})*\.?$/i.test(t)) {
      for (const n of t.match(/\d+/g).map(Number)) { if (!opts[n - 1]) return no(`Please use the numbers 1 to ${opts.length}, for example 1,2.`); picked.add(opts[n - 1]); }
    } else {
      for (const part of t.split(/,|\n|;| and |&/i).map(s => s.trim().toLowerCase()).filter(Boolean)) {
        const o = opts.find(x => x.toLowerCase() === part);
        if (!o) return no('Please reply with the numbers, for example 1,2.');
        picked.add(o);
      }
    }
    return picked.size ? { ok: true, value: opts.filter(o => picked.has(o)).join(', ') } : no('Please reply with the numbers, for example 1,2.');
  }
  return t.length <= 1500 ? { ok: true, value: t } : no('Please send a shorter answer.');
}

module.exports = { readAnswer, parseDate, nextDays, today, TYPES };
