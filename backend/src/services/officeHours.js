// Office hours for a business.
//   normalize(raw)          → a clean settings object (safe defaults)
//   isOpen(settings, date)  → true when the business is open (or office hours are off)
//   nextOpen(settings, date)→ Date of the next opening, or null
//   getForBusiness(id)      → settings stored on the business
const pool = require('../db');

const DAY_KEYS = ['0', '1', '2', '3', '4', '5', '6']; // Sunday = 0
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_MESSAGE = "Thanks for your message! We're closed right now. Our team will reply as soon as we open.";

function validTz(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

function normalize(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const days = {};
  for (const k of DAY_KEYS) {
    const d = (r.days && r.days[k]) || {};
    const weekday = k !== '0';
    days[k] = {
      on: d.on == null ? weekday : !!d.on,
      open: TIME_RE.test(d.open) ? d.open : '09:00',
      close: TIME_RE.test(d.close) ? d.close : '18:00',
    };
  }
  return {
    enabled: !!r.enabled,
    timezone: typeof r.timezone === 'string' && validTz(r.timezone) ? r.timezone : 'Asia/Kolkata',
    days,
    closedMessage: typeof r.closedMessage === 'string' && r.closedMessage.trim() ? r.closedMessage.trim().slice(0, 1000) : DEFAULT_MESSAGE,
    sendClosedMessage: r.sendClosedMessage == null ? true : !!r.sendClosedMessage,
    holdRequests: r.holdRequests == null ? true : !!r.holdRequests,
  };
}

// Day-of-week and minutes-since-midnight in the business's time zone.
function localParts(date, tz) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).reduce((a, p) => (a[p.type] = p.value, a), {});
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { day, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function isOpen(settings, date = new Date()) {
  const s = normalize(settings);
  if (!s.enabled) return true;
  const { day, minutes } = localParts(date, s.timezone);
  const today = s.days[String(day)];
  if (today.on) {
    const o = toMin(today.open), c = toMin(today.close);
    if (o < c ? (minutes >= o && minutes < c) : (minutes >= o || minutes < c)) return true; // c <= o: open past midnight
  }
  // Yesterday's overnight shift still running?
  const y = s.days[String((day + 6) % 7)];
  if (y.on) {
    const o = toMin(y.open), c = toMin(y.close);
    if (c <= o && minutes < c) return true;
  }
  return false;
}

// Next opening time (minute precision, looks up to 8 days ahead).
function nextOpen(settings, date = new Date()) {
  const s = normalize(settings);
  if (!s.enabled || isOpen(s, date)) return null;
  const t = new Date(Math.floor(date.getTime() / 60000) * 60000);
  for (let i = 0; i < 8 * 24 * 60; i += 1) {
    t.setTime(t.getTime() + 60000);
    if (isOpen(s, t)) return t;
  }
  return null;
}

async function getForBusiness(businessId) {
  const { rows } = await pool.query('SELECT office_hours FROM coexistence.businesses WHERE id = $1', [businessId]);
  return normalize(rows[0] && rows[0].office_hours);
}

// Incoming message while closed → send the "we're closed" reply, at most once per 12 h per customer.
// Runs inside the business context. Never throws.
async function sendClosedReplyIfNeeded(record, businessId) {
  try {
    const s = await getForBusiness(businessId);
    if (!s.enabled || !s.sendClosedMessage || isOpen(s)) return false;
    const { rowCount } = await pool.query(
      `UPDATE coexistence.contacts SET closed_reply_at = NOW()
        WHERE wa_number = $1 AND contact_number = $2
          AND (closed_reply_at IS NULL OR closed_reply_at < NOW() - INTERVAL '12 hours')`,
      [record.wa_number, record.contact_number]);
    if (!rowCount) return false;
    const { resolveAccount, insertPendingRow } = require('./messageSender');
    const { enqueueSend } = require('../queue/sendQueue');
    const { account, error } = await resolveAccount({ fromPhoneNumber: record.wa_number });
    if (error || !account) return false;
    const localId = await insertPendingRow({ account, toNumber: record.contact_number, messageType: 'text', messageBody: s.closedMessage });
    await enqueueSend({ kind: 'text', accountId: account.id, to: String(record.contact_number).replace(/\D/g, ''),
      localMessageId: localId, payload: { body: s.closedMessage, previewUrl: false } });
    return true;
  } catch (e) {
    console.error('[officeHours] closed reply failed:', e.message);
    return false;
  }
}

module.exports = { normalize, isOpen, nextOpen, getForBusiness, sendClosedReplyIfNeeded, DEFAULT_MESSAGE };
