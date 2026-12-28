import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

// Loads the Facebook JS SDK once and resolves with window.FB.
let sdkPromise = null;
function loadFacebookSdk(appId, version) {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    if (window.FB) { window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version }); return resolve(window.FB); }
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB);
    };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js';
    s.async = true; s.defer = true; s.crossOrigin = 'anonymous';
    s.onerror = () => { sdkPromise = null; reject(new Error('Could not load the Facebook SDK (blocked by an ad-blocker or network?)')); };
    document.body.appendChild(s);
  });
  return sdkPromise;
}

/**
 * "Connect with Facebook" — WhatsApp Embedded Signup.
 * Props: businessId, onConnected(result), onError(message)
 */
export default function FacebookEmbeddedSignup({ businessId, onConnected, onError }) {
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [keepApp, setKeepApp] = useState(false); // number stays in the WhatsApp Business app too
  const session = useRef({});

  useEffect(() => {
    api.businesses.embeddedSignupConfig().then(setCfg).catch(() => setCfg({ enabled: false, missing: [] }));
  }, []);

  // The signup popup reports the chosen WABA + phone number via postMessage.
  useEffect(() => {
    const onMsg = (event) => {
      try {
        if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
        if (data.event === 'FINISH' || data.event === 'FINISH_ONLY_WABA' || data.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
          session.current = { wabaId: data.data?.waba_id, phoneNumberId: data.data?.phone_number_id };
        } else if (data.event === 'CANCEL') {
          session.current = { cancelledAt: data.data?.current_step };
        } else if (data.event === 'ERROR') {
          session.current = { error: data.data?.error_message };
        }
      } catch { /* not ours */ }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  if (!cfg) return null;
  if (!cfg.enabled || editing) {
    return <MetaAppSetup cfg={cfg} onSaved={(c) => { setCfg(c); setEditing(false); }} onCancel={cfg.enabled ? () => setEditing(false) : null} />;
  }

  const start = async () => {
    setBusy(true); session.current = {};
    try {
      const FB = await loadFacebookSdk(cfg.appId, cfg.graphVersion);
      FB.login((resp) => {
        const code = resp?.authResponse?.code;
        if (!code) {
          setBusy(false);
          const s = session.current;
          onError?.(s.error ? `Facebook: ${s.error}` : s.cancelledAt ? `Signup cancelled at step "${s.cancelledAt}".` : 'Signup was closed before finishing.');
          return;
        }
        // Give the FINISH postMessage a moment to arrive (it can trail the login callback).
        setTimeout(async () => {
          try {
            const r = await api.businesses.connectWhatsappEmbedded(businessId, { code, ...session.current, keepApp });
            onConnected?.(r);
          } catch (e) {
            onError?.(e?.message || String(e));
          } finally { setBusy(false); }
        }, 800);
      }, {
        config_id: cfg.configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: { setup: {}, featureType: keepApp ? 'whatsapp_business_app_onboarding' : '', sessionInfoVersion: '3' },
      });
    } catch (e) {
      setBusy(false); onError?.(e.message);
    }
  };

  return (
    <div style={{ marginBottom: 16 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 10, cursor: 'pointer' }}>
        <input type="checkbox" checked={keepApp} onChange={e => setKeepApp(e.target.checked)} />
        This number is used in the WhatsApp Business app on a phone (keep it there)
      </label>
      <button type="button" onClick={start} disabled={busy}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 38, padding: '0 16px', border: 'none', borderRadius: 4,
          background: '#1877F2', color: '#fff', fontWeight: 700, fontSize: 14, cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.7 : 1 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z"/></svg>
        {busy ? 'Waiting for Facebook…' : 'Connect with Facebook'}
      </button>
      <div style={{ fontSize: 11.5, color: '#6b7280', marginTop: 6 }}>
        One-click: log in, pick or create the WhatsApp Business account and number. Webhooks are subscribed automatically. Or enter the IDs manually below.
        {' '}<button type="button" onClick={() => setEditing(true)} style={{ background: 'none', border: 'none', padding: 0, color: '#1877F2', cursor: 'pointer', fontSize: 11.5, textDecoration: 'underline' }}>Facebook app settings</button>
      </div>
    </div>
  );
}

// One-time platform setup: the agency's Meta app details. Saved once, used by every business.
function MetaAppSetup({ cfg, onSaved, onCancel }) {
  const [f, setF] = useState({ appId: cfg.appId || '', appSecret: '', configId: cfg.configId || '', webhookVerifyToken: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const input = { width: '100%', height: 34, padding: '0 10px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 13, boxSizing: 'border-box' };
  const label = { fontSize: 11.5, fontWeight: 700, color: '#374151', margin: '10px 0 4px', display: 'block' };
  const hint = { fontSize: 11, color: '#6b7280', marginTop: 3 };
  const needSecret = (cfg.missing || []).includes('META_APP_SECRET');
  const save = async () => {
    setSaving(true); setErr('');
    try {
      const body = { appId: f.appId, configId: f.configId };
      if (f.appSecret.trim()) body.appSecret = f.appSecret;
      if (f.webhookVerifyToken.trim()) body.webhookVerifyToken = f.webhookVerifyToken;
      onSaved(await api.businesses.saveMetaSettings(body));
    } catch (e) { setErr(e?.message || String(e)); } finally { setSaving(false); }
  };
  return (
    <div style={{ border: '1px solid #bfdbfe', background: '#f8fbff', borderRadius: 4, padding: '12px 14px', marginBottom: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: '#1e3a8a' }}>Set up "Connect with Facebook" (one time, for all businesses)</div>
      <div style={{ fontSize: 11.5, color: '#4b5563', marginTop: 4, lineHeight: 1.45 }}>
        Enter your Meta app details once. After that every business gets a <b>Connect with Facebook</b> button here,
        and each client logs in with their own Facebook account to connect their own WhatsApp number.
      </div>
      {err && <div style={{ color: '#B91C1C', fontSize: 12, marginTop: 8 }}>{err}</div>}
      <label style={label}>Meta App ID</label>
      <input style={input} value={f.appId} onChange={set('appId')} placeholder="e.g. 1234567890123456" />
      <div style={hint}>developers.facebook.com → your app → App settings → Basic</div>
      <label style={label}>App Secret {needSecret ? '' : <span style={{ fontWeight: 400, color: '#6b7280' }}>(saved — leave blank to keep)</span>}</label>
      <input style={input} type="password" autoComplete="off" value={f.appSecret} onChange={set('appSecret')} placeholder={needSecret ? '32-character code' : '••••••••'} />
      <div style={hint}>Same page, click "Show" next to App Secret. Stored encrypted; never shown again.</div>
      <label style={label}>Embedded Signup Configuration ID</label>
      <input style={input} value={f.configId} onChange={set('configId')} placeholder="e.g. 987654321098765" />
      <div style={hint}>Facebook Login for Business → Configurations → create one with "WhatsApp Embedded Signup"</div>
      <label style={label}>Webhook verify token <span style={{ fontWeight: 400, color: '#6b7280' }}>(optional)</span></label>
      <input style={input} value={f.webhookVerifyToken} onChange={set('webhookVerifyToken')} placeholder={cfg.hasVerifyToken ? '(saved — leave blank to keep)' : 'any secret word, also entered in Meta → Webhooks'} />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" onClick={save} disabled={saving || !f.appId.trim() || !f.configId.trim() || (needSecret && !f.appSecret.trim())}
          style={{ height: 34, padding: '0 14px', border: 'none', borderRadius: 4, background: '#1877F2', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
          {saving ? 'Saving…' : 'Save and turn on'}
        </button>
        {onCancel && <button type="button" onClick={onCancel} style={{ height: 34, padding: '0 12px', border: '1px solid #d1d5db', borderRadius: 4, background: '#fff', fontSize: 13, cursor: 'pointer' }}>Cancel</button>}
      </div>
    </div>
  );
}
