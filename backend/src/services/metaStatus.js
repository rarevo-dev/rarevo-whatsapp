// Asks Meta whether a WhatsApp number may send, and why not. Meta knows about problems that never
// show up as a failed message here (blocked app, payment error), so "no errors" is not "working".
//
// level:  ok        Meta is not blocking anything
//         limited   works, with a lower limit or a warning
//         partial   replies work; messages the business starts (broadcasts, login codes) are blocked
//         blocked   nothing can be sent
const pool = require('../db');
const { runAsPlatform } = require('../tenant');
const { decrypt } = require('../util/crypto');

const BAD_LEVELS = ['partial', 'blocked'];
const TITLES = {
  ok: 'Working. Meta is not blocking this number',
  limited: 'Working, with limits',
  partial: 'Partly blocked. Replies work, but broadcasts and login codes are blocked',
  blocked: 'Blocked by Meta. Messages cannot be sent',
};
const LINKS = {
  billing: 'https://business.facebook.com/billing_hub',
  manager: 'https://business.facebook.com/latest/whatsapp_manager',
  support: 'https://business.facebook.com/business-support-home',
  app: (id) => (/^\d+$/.test(String(id || '')) ? `https://developers.facebook.com/apps/${id}/dashboard/` : 'https://developers.facebook.com/apps/'),
};
const PAYMENT = 141006;
const isCalling = (e) => /\bSIP\b|calling/i.test(`${e.error_description || ''}`); // calls are not used here
const WHERE = { PHONE_NUMBER: 'the phone number', WABA: 'the WhatsApp account', BUSINESS: 'the business account', APP: 'the Meta app', MESSAGE_TEMPLATE: 'a template' };
const result = (level, reasons) => ({ level, title: TITLES[level], reasons });

/** Meta refused the question itself. Returns null when that says nothing about the number (busy, network). */
function fromError(httpStatus, error, appId) {
  const code = Number(error?.code); const said = String(error?.message || `HTTP ${httpStatus}`).slice(0, 300);
  if (code === 190 || httpStatus === 401) {
    return result('blocked', [{ code: 190, title: 'The access token has expired or was removed', fix: 'Open the business menu, choose Connect WhatsApp, and connect the number again.', link: null, blocks: true, said }]);
  }
  if (/api access blocked/i.test(said) || code === 368) {
    return result('blocked', [{ code, title: 'Meta is blocking the app that connects this number', fix: 'Open the app in Meta and look for a warning or a required action. Meta sometimes lifts this by itself.', link: LINKS.app(appId), blocks: true, said }]);
  }
  if ([10, 200, 3].includes(code)) {
    return result('blocked', [{ code, title: 'The app no longer has permission to use this number', fix: 'Check in Meta that the app and its system user still have access to this WhatsApp account.', link: LINKS.app(appId), blocks: true, said }]);
  }
  if (code === 100) {
    return result('blocked', [{ code, title: 'Meta cannot find this number, or the app cannot see it', fix: 'Check that the number is still in your WhatsApp account, then connect it again.', link: LINKS.manager, blocks: true, said }]);
  }
  return null;
}

/** Turn Meta's answer into a level and plain reasons. */
function describe(meta, appId) {
  const reasons = []; let worst = 'ok';
  const raise = (l) => { const o = ['ok', 'limited', 'partial', 'blocked']; if (o.indexOf(l) > o.indexOf(worst)) worst = l; };
  const add = (r) => { if (!reasons.some(x => x.title === r.title && x.said === r.said)) reasons.push({ link: null, blocks: false, said: null, ...r }); };

  const st = String(meta.status || '').toUpperCase();
  if (['BANNED', 'DISCONNECTED', 'DELETED', 'UNVERIFIED', 'MIGRATED', 'PENDING'].includes(st)) {
    raise('blocked'); add({ code: st, title: `Meta shows the number as ${st.toLowerCase()}`, fix: 'Open WhatsApp Manager and check the number.', link: LINKS.manager, blocks: true });
  } else if (['RESTRICTED', 'FLAGGED', 'RATE_LIMITED'].includes(st)) {
    raise('limited'); add({ code: st, title: `Meta has ${st === 'FLAGGED' ? 'flagged' : 'limited'} this number`, fix: 'Send fewer messages people did not ask for, and wait for Meta to lift it.', link: LINKS.manager });
  }

  const entities = meta.health_status?.entities || [];
  for (const e of entities) {
    const blocked = e.can_send_message === 'BLOCKED';
    const errors = (e.errors || []).filter(x => !isCalling(x));
    for (const x of errors) {
      const code = Number(x.error_code); const pay = code === PAYMENT || /payment/i.test(x.error_description || '');
      if (blocked) raise(pay ? 'partial' : 'blocked'); else raise('limited');
      add(pay
        ? { code, title: 'There is a problem with the payment method in Meta', fix: 'Add or fix the card or UPI payment in Meta billing. Broadcasts and login codes stay blocked until then.', link: LINKS.billing, blocks: blocked, said: x.error_description }
        : { code, title: String(x.error_description || 'Meta reports a problem').slice(0, 300), fix: String(x.possible_solution || 'Open Meta to see what is needed.').slice(0, 300), link: e.entity_type === 'APP' ? LINKS.app(appId) : LINKS.manager, blocks: blocked });
    }
    if (blocked && !errors.length) { raise('blocked'); add({ code: 'BLOCKED', title: `Meta is blocking ${WHERE[e.entity_type] || 'this account'}`, fix: 'Meta gave no reason here. Look for it in Business Support Home.', link: LINKS.support, blocks: true }); }
    for (const info of e.additional_info || []) {
      raise('limited');
      add(/display name/i.test(info)
        ? { code: 'NAME', title: 'The display name is not approved yet', fix: 'Your sending limit goes up after Meta approves the name. Check it in WhatsApp Manager.', link: LINKS.manager, said: info }
        : { code: 'INFO', title: String(info).slice(0, 300), fix: 'Open WhatsApp Manager for details.', link: LINKS.manager });
    }
    if (e.can_send_message === 'LIMITED' && !errors.length && !(e.additional_info || []).length) { raise('limited'); add({ code: 'LIMITED', title: `Meta limits sending for ${WHERE[e.entity_type] || 'this account'}`, fix: 'Open WhatsApp Manager to see the limit.', link: LINKS.manager }); }
  }
  // The overall answer wins if the details did not explain it.
  if (meta.health_status?.can_send_message === 'BLOCKED' && !BAD_LEVELS.includes(worst)) {
    raise('blocked'); add({ code: 'BLOCKED', title: 'Meta says this number cannot send', fix: 'Look for the reason in Business Support Home.', link: LINKS.support, blocks: true });
  }
  if (meta.quality_rating === 'RED') { raise('limited'); add({ code: 'QUALITY', title: 'Message quality is low (red)', fix: 'Many people blocked or reported your messages. Stop broadcasts for some days.', link: LINKS.manager }); }
  reasons.sort((a, b) => Number(b.blocks) - Number(a.blocks));
  return result(worst, reasons);
}

/**
 * Does the payment method in Meta work? From the stored answer of the last check.
 * active = Meta answered and reports no payment problem. problem = missing or failed (Meta does not say which).
 * unknown = not checked, or Meta blocks everything and says nothing about payment.
 * Card details and the UPI balance are never given by Meta.
 */
function paymentOf(status) {
  const bad = (status?.reasons || []).find(r => Number(r.code) === PAYMENT || /payment/i.test(r.title || ''));
  if (bad) return { state: 'problem', text: 'No working payment method. Add or fix the card or UPI payment in Meta.', link: LINKS.billing };
  if (['ok', 'limited', 'partial'].includes(status?.level)) return { state: 'active', text: 'Meta reports no payment problem.', link: LINKS.billing };
  return { state: 'unknown', text: 'Not checked with Meta yet.', link: LINKS.billing };
}

/**
 * Check one number now and store the answer. `row` is a whatsapp_accounts row.
 * Returns { checked: false, error } when Meta could not be asked; the last known answer is kept then.
 */
async function checkAccount(row, { fetchImpl = fetch } = {}) {
  let status;
  try {
    const version = process.env.META_API_VERSION || 'v21.0';
    const r = await fetchImpl(`https://graph.facebook.com/${version}/${encodeURIComponent(row.phone_number_id)}?fields=status,quality_rating,health_status`,
      { headers: { Authorization: `Bearer ${decrypt(row.access_token_encrypted)}` }, signal: AbortSignal.timeout(15000) });
    const body = await r.json().catch(() => ({}));
    status = r.ok && !body.error ? describe(body, row.meta_app_id) : fromError(r.status, body.error, row.meta_app_id);
    if (!status) return { checked: false, error: `Meta could not answer (${body.error?.message || `HTTP ${r.status}`}). Try again in a few minutes.` };
  } catch {
    return { checked: false, error: 'Could not reach Meta. Try again in a few minutes.' };
  }
  const apiFailed = status.level === 'blocked' && status.reasons.some(x => x.said && [190, 200, 10, 3, 368, 100].includes(Number(x.code)));
  const health = !apiFailed ? 'healthy' : Number(status.reasons[0].code) === 190 ? 'invalid_token' : 'unknown_error';
  await runAsPlatform(async () => {
    // Ignore the answer if the token was replaced while Meta was being asked.
    const { rows } = await pool.query(
      `UPDATE coexistence.whatsapp_accounts a
          SET meta_status = $2, meta_checked_at = NOW(), health_status = $3::text,
              last_success_at = CASE WHEN $3::text = 'healthy' THEN NOW() ELSE a.last_success_at END,
              last_error_at = CASE WHEN $3::text = 'healthy' OR a.health_status = $3::text THEN a.last_error_at ELSE NOW() END,
              last_error_message = $4
         FROM (SELECT id, meta_status FROM coexistence.whatsapp_accounts WHERE id = $1 FOR UPDATE) old
        WHERE a.id = old.id AND a.access_token_encrypted = $5
        RETURNING a.business_id, a.display_phone_number, a.display_name, old.meta_status->>'level' AS before`,
      [row.id, JSON.stringify(status), health, apiFailed ? status.reasons[0].said : null, row.access_token_encrypted]);
    const a = rows[0];
    if (a && a.business_id && a.before !== status.level && (BAD_LEVELS.includes(status.level) || BAD_LEVELS.includes(a.before))) await tell(a, row.id, status);
  });
  return { checked: true, ...status };
}

/** One alert when a number becomes blocked, and one when it works again. */
async function tell(a, id, status) {
  const { notify, ADMIN_ROLES } = require('./notifications');
  const name = a.display_phone_number ? `+${a.display_phone_number}` : a.display_name || `#${id}`;
  const bad = BAD_LEVELS.includes(status.level); const why = status.reasons.find(r => r.blocks) || status.reasons[0];
  await notify({ businessId: Number(a.business_id), roles: ADMIN_ROLES, superAdmins: true, kind: 'whatsapp',
    severity: status.level === 'blocked' ? 'critical' : bad ? 'warning' : 'info',
    title: status.level === 'blocked' ? `WhatsApp ${name} is blocked by Meta` : bad ? `WhatsApp ${name}: broadcasts and login codes are blocked` : `WhatsApp ${name} works again`,
    body: bad && why ? `${why.title}. ${why.fix}` : status.title, link: 'home', email: bad,
    dedupeKey: `meta:${id}:${status.level}:${new Date().toISOString().slice(0, 13)}` });
}

/**
 * May this number start chats (broadcasts) now? Returns null when it may, else the reason.
 * A stored block is asked again first, so fixing the payment works at once.
 */
async function blockedReason(accountId, opts) {
  const { rows } = await pool.query('SELECT * FROM coexistence.whatsapp_accounts WHERE id = $1', [accountId]);
  if (!rows[0] || !BAD_LEVELS.includes(rows[0].meta_status?.level)) return null;
  const now = await checkAccount(rows[0], opts);
  const s = now.checked ? now : rows[0].meta_status;
  if (!BAD_LEVELS.includes(s.level)) return null;
  const r = s.reasons.find(x => x.blocks) || s.reasons[0];
  return r ? `${r.title}. ${r.fix}` : s.title;
}

let running = false;
/** Every connected number of every open business, one after another. */
async function checkAll(opts) {
  if (running) return 0;
  running = true;
  try {
    const { rows } = await runAsPlatform(() => pool.query(
      `SELECT wa.* FROM coexistence.whatsapp_accounts wa JOIN coexistence.businesses b ON b.id = wa.business_id
        WHERE wa.is_active AND b.deleted_at IS NULL AND b.status IN ('onboarding','active') ORDER BY wa.meta_checked_at NULLS FIRST, wa.id`));
    for (const row of rows) await checkAccount(row, opts).catch(e => console.error(`[metaStatus] number ${row.id}:`, e.message));
    // Free replies, sending limit and charges for the Businesses page.
    const { runInBusiness } = require('../tenant');
    for (const id of new Set(rows.map(r => Number(r.business_id)))) {
      await runInBusiness(id, () => require('./metaBilling').billing({ ...opts, maxAge: 5 * 60 * 1000 })).catch(e => console.error(`[metaBilling] business ${id}:`, e.message));
    }
    return rows.length;
  } finally { running = false; }
}

module.exports = { paymentOf, blockedReason, describe, fromError, checkAccount, checkAll, BAD_LEVELS };
