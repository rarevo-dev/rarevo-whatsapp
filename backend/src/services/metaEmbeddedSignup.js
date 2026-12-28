// Facebook / WhatsApp Embedded Signup (Meta "Tech Provider" onboarding).
//
// Flow:
//   1. Frontend loads the Facebook JS SDK and calls FB.login({ config_id, response_type: 'code',
//      override_default_response_type: true, extras: { sessionInfoVersion: '3', ... } }).
//   2. The popup posts a WA_EMBEDDED_SIGNUP "FINISH" message with { waba_id, phone_number_id }
//      and FB.login returns a short-lived `code`.
//   3. Backend (this file) exchanges the code for a business integration access token,
//      discovers the WABA + phone numbers if the frontend didn't capture them, subscribes our
//      app to the WABA's webhooks, and optionally registers the number for Cloud API.
//
// Env:
//   META_APP_ID            Facebook App ID (required)
//   META_APP_SECRET        App secret (required; also used for webhook signatures)
//   META_ES_CONFIG_ID      Embedded Signup configuration ID (Facebook Login for Business → Configurations)
//   META_API_VERSION       Graph API version (default v21.0)
//   META_ES_REGISTER_PIN   Optional 6-digit PIN; if set, new numbers are registered for Cloud API

const graphVersion = () => process.env.META_API_VERSION || 'v21.0';
const GRAPH = () => `https://graph.facebook.com/${graphVersion()}`;

function embeddedSignupConfig() {
  const appId = (process.env.META_APP_ID || '').trim();
  const configId = (process.env.META_ES_CONFIG_ID || '').trim();
  const hasSecret = !!(process.env.META_APP_SECRET || '').trim();
  return {
    enabled: !!(appId && configId && hasSecret),
    appId: appId || null,
    configId: configId || null,
    graphVersion: graphVersion(),
    missing: [!appId && 'META_APP_ID', !configId && 'META_ES_CONFIG_ID', !hasSecret && 'META_APP_SECRET'].filter(Boolean),
  };
}

async function graph(method, path, { token, params, body } = {}) {
  const url = new URL(`${GRAPH()}/${path.replace(/^\//, '')}`);
  for (const [k, v] of Object.entries(params || {})) if (v != null) url.searchParams.set(k, v);
  const resp = await fetch(url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  if (!resp.ok) {
    const e = new Error(json?.error?.message || text || `HTTP ${resp.status}`);
    e.meta = json?.error; throw e;
  }
  return json;
}

/** Exchange the FB.login `code` for a business integration system-user token. */
async function exchangeCode(code) {
  const cfg = embeddedSignupConfig();
  if (!cfg.enabled) throw Object.assign(new Error(`Embedded Signup is not configured (missing ${cfg.missing.join(', ')})`), { status: 400 });
  const out = await graph('GET', 'oauth/access_token', {
    params: { client_id: cfg.appId, client_secret: process.env.META_APP_SECRET.trim(), code },
  });
  if (!out.access_token) throw new Error('Meta did not return an access token');
  return out.access_token;
}

/** Find the WABA IDs the user granted, via debug_token granular scopes. */
async function discoverWabaIds(userToken) {
  const appToken = `${process.env.META_APP_ID.trim()}|${process.env.META_APP_SECRET.trim()}`;
  const dbg = await graph('GET', 'debug_token', { params: { input_token: userToken, access_token: appToken } });
  const scopes = dbg?.data?.granular_scopes || [];
  const ids = new Set();
  for (const s of scopes) {
    if (s.scope === 'whatsapp_business_management' || s.scope === 'whatsapp_business_messaging') {
      (s.target_ids || []).forEach(id => ids.add(String(id)));
    }
  }
  return [...ids];
}

async function listPhoneNumbers(wabaId, token) {
  const out = await graph('GET', `${wabaId}/phone_numbers`, {
    token, params: { fields: 'id,display_phone_number,verified_name,code_verification_status,quality_rating' },
  });
  return out.data || [];
}

/** Subscribe our app to the WABA so its message webhooks reach us. Idempotent. */
async function subscribeApp(wabaId, token) {
  return graph('POST', `${wabaId}/subscribed_apps`, { token });
}

/** Register a phone number for Cloud API (needed for numbers that were never registered). */
async function registerNumber(phoneNumberId, token, pin) {
  return graph('POST', `${phoneNumberId}/register`, { token, body: { messaging_product: 'whatsapp', pin: String(pin) } });
}

/**
 * Complete the signup: returns [{ phoneNumberId, wabaId, accessToken, displayName, displayPhoneNumber, warnings[] }].
 * If phoneNumberId is given, only that number is returned; otherwise every number on the WABA(s).
 */
async function completeEmbeddedSignup({ code, wabaId, phoneNumberId, keepApp }) {
  const token = await exchangeCode(String(code));
  const wabaIds = wabaId ? [String(wabaId)] : await discoverWabaIds(token);
  if (wabaIds.length === 0) throw Object.assign(new Error('No WhatsApp Business Account was shared during signup. Please run the signup again and select a WhatsApp account.'), { status: 400 });

  // A number that stays in the WhatsApp Business app is already registered: registering it again could disconnect the phone.
  const pin = keepApp ? '' : (process.env.META_ES_REGISTER_PIN || '').trim();
  const results = [];
  for (const w of wabaIds) {
    const warnings = [];
    try { await subscribeApp(w, token); }
    catch (e) { warnings.push(`Webhook subscription failed: ${e.message}`); }
    const phones = await listPhoneNumbers(w, token);
    for (const p of phones) {
      if (phoneNumberId && String(p.id) !== String(phoneNumberId)) continue;
      const pw = [...warnings];
      if (pin) {
        try { await registerNumber(p.id, token, pin); }
        catch (e) { pw.push(`Cloud API registration: ${e.message}`); }
      }
      results.push({
        phoneNumberId: String(p.id),
        wabaId: w,
        accessToken: token,
        displayName: p.verified_name || null,
        displayPhoneNumber: String(p.display_phone_number || '').replace(/\D/g, ''),
        warnings: pw,
      });
    }
  }
  if (results.length === 0) throw Object.assign(new Error('The shared WhatsApp account has no phone numbers yet. Add a number in WhatsApp Manager and try again.'), { status: 400 });
  return results;
}

module.exports = { embeddedSignupConfig, completeEmbeddedSignup, subscribeApp };

// ── Settings stored in the database (editable in the app) ───────────────────────────────
// Values saved in the UI are copied into process.env so every part of the app (signup,
// webhook signature check, verify token) sees them. Values set in .env are used when the
// database has none.
const DB_TO_ENV = { app_id: 'META_APP_ID', config_id: 'META_ES_CONFIG_ID', webhook_verify_token: 'META_WEBHOOK_VERIFY_TOKEN' };

async function loadMetaSettings() {
  const pool = require('../db');
  const { decrypt } = require('../util/crypto');
  const { runAsPlatform } = require('../tenant');
  try {
    const { rows } = await runAsPlatform(() => pool.query('SELECT * FROM coexistence.meta_app_settings WHERE id = 1'));
    const r = rows[0];
    if (!r) return;
    for (const [col, env] of Object.entries(DB_TO_ENV)) if (r[col]) process.env[env] = r[col];
    if (r.app_secret_encrypted) process.env.META_APP_SECRET = decrypt(r.app_secret_encrypted);
  } catch (err) {
    console.warn('[meta-settings] load skipped:', err.message);
  }
}

async function saveMetaSettings({ appId, appSecret, configId, webhookVerifyToken }, userId) {
  const pool = require('../db');
  const { encrypt } = require('../util/crypto');
  const { runAsPlatform } = require('../tenant');
  const clean = (v) => (v == null ? undefined : String(v).trim());
  const a = clean(appId), s = clean(appSecret), c = clean(configId), w = clean(webhookVerifyToken);
  if (a !== undefined && a && !/^\d{5,25}$/.test(a)) throw Object.assign(new Error('App ID should be digits only'), { status: 400 });
  if (c !== undefined && c && !/^\d{5,25}$/.test(c)) throw Object.assign(new Error('Configuration ID should be digits only'), { status: 400 });
  if (s !== undefined && s && !/^[a-f0-9]{16,64}$/i.test(s)) throw Object.assign(new Error('App Secret looks wrong (it is a 32-character code from App settings → Basic)'), { status: 400 });
  await runAsPlatform(() => pool.query(
    `INSERT INTO coexistence.meta_app_settings (id, app_id, config_id, app_secret_encrypted, webhook_verify_token, updated_by, updated_at)
     VALUES (1, $1, $2, $3, $4, $5, NOW())
     ON CONFLICT (id) DO UPDATE SET
       app_id = COALESCE($1, coexistence.meta_app_settings.app_id),
       config_id = COALESCE($2, coexistence.meta_app_settings.config_id),
       app_secret_encrypted = COALESCE($3, coexistence.meta_app_settings.app_secret_encrypted),
       webhook_verify_token = COALESCE($4, coexistence.meta_app_settings.webhook_verify_token),
       updated_by = $5, updated_at = NOW()`,
    [a || null, c || null, s ? encrypt(s) : null, w || null, userId || null]));
  await loadMetaSettings();
}

module.exports.loadMetaSettings = loadMetaSettings;
module.exports.saveMetaSettings = saveMetaSettings;
