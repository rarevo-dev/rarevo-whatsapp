// The number's sending limit, free replies used and charges this month, asked from Meta and kept for
// 10 minutes. Meta's own figures arrive with some delay.
const pool = require('../db');
const { getBusinessId, runAsPlatform } = require('../tenant');
const { decrypt } = require('../util/crypto');
const { safeTz } = require('../util/timezone');
const RATES = require('../library/metaRates');

const FRESH_MS = 10 * 60 * 1000;
/** 'TIER_10K' → 10000, 'TIER_UNLIMITED' → 'unlimited', unknown → null */
function tierSize(tier) {
  const t = String(tier || '').toUpperCase();
  if (t.includes('UNLIMITED')) return 'unlimited';
  const m = /^TIER_(\d+)(K?)$/.exec(t);
  return m ? Number(m[1]) * (m[2] ? 1000 : 1) : null;
}
/** Meta's list of data points → this month's totals. */
function sumPoints(points) {
  const by = {}; let freeReplies = 0;
  for (const p of points || []) {
    const cat = String(p.pricing_category || '').toLowerCase(); const n = Number(p.volume) || 0;
    if (cat === 'service' && p.pricing_type === 'FREE_CUSTOMER_SERVICE') freeReplies += n;
    const c = by[cat] = by[cat] || { delivered: 0, free: 0, cost: 0 };
    c.delivered += n; if (p.pricing_type !== 'REGULAR') c.free += n; c.cost += Number(p.cost) || 0;
  }
  return { freeReplies, by, cost: Math.round(Object.values(by).reduce((s, c) => s + c.cost, 0) * 100) / 100 };
}

async function ask(row, monthStart, { fetchImpl = fetch } = {}) {
  const headers = { Authorization: `Bearer ${decrypt(row.access_token_encrypted)}` };
  const get = async (path) => {
    const r = await fetchImpl(`https://graph.facebook.com/v23.0/${path}`, { headers, signal: AbortSignal.timeout(12000) });
    const b = await r.json(); if (!r.ok || b.error) throw new Error(b.error?.message || `HTTP ${r.status}`); return b;
  };
  const now = Math.floor(Date.now() / 1000);
  const phone = String(row.display_phone_number || '').replace(/\D/g, '');
  const [limit, use] = await Promise.all([
    get(`${encodeURIComponent(row.phone_number_id)}?fields=whatsapp_business_manager_messaging_limit`),
    get(`${encodeURIComponent(row.waba_id)}?fields=currency,pricing_analytics.start(${monthStart}).end(${now}).granularity(DAILY)${phone ? `.phone_numbers(["${phone}"])` : ''}.dimensions(["PRICING_CATEGORY","PRICING_TYPE"])`),
  ]);
  return { tier: limit.whatsapp_business_manager_messaging_limit || null, currency: use.currency || null,
    ...sumPoints((use.pricing_analytics?.data || []).flatMap(d => d.data_points || [])) };
}

/** Everything the Broadcasts page shows about cost, for the business in context. */
async function billing(opts = {}) {
  const bid = getBusinessId();
  const { rows: [b] } = await runAsPlatform(() => pool.query('SELECT timezone FROM coexistence.businesses WHERE id = $1', [bid]));
  const tz = safeTz(b?.timezone);
  const { rows: [m] } = await pool.query(
    `SELECT to_char(NOW() AT TIME ZONE $1, 'YYYY-MM') AS month, to_char(date_trunc('month', NOW() AT TIME ZONE $1) + INTERVAL '1 month', 'YYYY-MM-DD') AS next,
            EXTRACT(EPOCH FROM date_trunc('month', NOW() AT TIME ZONE $1) AT TIME ZONE $1)::bigint AS start`, [tz]);
  const { rows } = await pool.query('SELECT * FROM coexistence.whatsapp_accounts WHERE is_active ORDER BY is_default DESC, id');
  const numbers = await Promise.all(rows.map(async (row) => {
    let data = row.meta_billing?.month === m.month ? row.meta_billing : null; let at = data ? row.meta_billing_at : null; let error = null;
    if (!at || Date.now() - new Date(at).getTime() > (opts.maxAge ?? FRESH_MS)) {
      try {
        data = { month: m.month, ...(await ask(row, Number(m.start), opts)) }; at = new Date();
        await pool.query('UPDATE coexistence.whatsapp_accounts SET meta_billing = $2, meta_billing_at = $3 WHERE id = $1 AND access_token_encrypted = $4', [row.id, JSON.stringify(data), at, row.access_token_encrypted]);
      } catch (e) { error = 'Meta did not answer, so these numbers may be old or missing.'; console.warn('[metaBilling]', row.id, e.message); }
    }
    // People this number started a chat with in the last 24 hours (Meta's limit counts these).
    const { rows: [u] } = await pool.query(
      `SELECT COUNT(DISTINCT h.contact_number)::int AS n FROM coexistence.chat_history h
        WHERE h.wa_number = $1 AND h.direction = 'outgoing' AND h.message_type = 'template' AND h.status <> 'failed' AND h.timestamp > NOW() - INTERVAL '24 hours'
          AND NOT EXISTS (SELECT 1 FROM coexistence.chat_history i WHERE i.wa_number = h.wa_number AND i.contact_number = h.contact_number AND i.direction = 'incoming'
                             AND i.timestamp BETWEEN h.timestamp - INTERVAL '24 hours' AND h.timestamp)`, [String(row.display_phone_number || '').replace(/\D/g, '')]);
    return {
      number: row.display_phone_number, status: row.meta_status || null, checkedAt: at, error,
      limit: tierSize(data?.tier), startedLast24h: u.n, currency: data?.currency || null,
      freeUsed: data ? data.freeReplies : null, freeLeft: data ? Math.max(0, RATES.freeReplies - data.freeReplies) : null,
      cost: data ? data.cost : null, by: data?.by || {},
    };
  }));
  return { month: m.month, renewsOn: m.next, rates: RATES, numbers };
}

/** The stored numbers of one account for the Businesses page; null when there are none for this month yet. */
function usageView(account, timezone, now = new Date()) {
  const b = account.metaBilling; if (!b) return null;
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: safeTz(timezone), year: 'numeric', month: '2-digit' }).format(now).split('-').map(Number);
  if (b.month !== `${y}-${String(m).padStart(2, '0')}`) return null; // last month's numbers must not look like this month's
  const used = Number(b.freeReplies) || 0;
  return { freeTotal: RATES.freeReplies, freeUsed: used, freeLeft: Math.max(0, RATES.freeReplies - used), limit: tierSize(b.tier), cost: b.cost, currency: b.currency || null,
    renewsOn: m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01` };
}

module.exports = { usageView, billing, tierSize, sumPoints };
