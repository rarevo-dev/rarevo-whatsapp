import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

const small = { fontSize: 13, color: C.textSecondary, lineHeight: 1.5 };
const btn = (primary, off) => ({ height: 36, padding: '0 14px', borderRadius: 6, fontSize: 13, fontWeight: 600, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? C.primary : C.cardBg, color: primary ? '#fff' : C.text });
const input = { width: '100%', boxSizing: 'border-box', height: 38, marginTop: 4, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '0 11px', fontSize: 14, fontFamily: FONT, background: C.cardBg, color: C.text };
const h3 = { fontSize: 15, fontWeight: 700, color: C.text, margin: '0 0 8px' };
const box = { border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 };

export const loginLink = (slug, type = 'business') => `${window.location.origin}/#/login/${slug}${type === 'support' ? '/support' : ''}`;

export function CopyButton({ value, children }) {
  const [state, setState] = useState('');
  const copy = async () => { try { await navigator.clipboard.writeText(value); setState('Copied'); } catch { setState('Select and copy it'); } setTimeout(() => setState(''), 2000); };
  return <button type="button" onClick={copy} style={btn(false)}>{state || children}</button>;
}

/** Tick list of everything a business can be shown. value: array of option keys. */
export function OptionPicker({ catalog, value, onChange, presets = [], supportTeam = [] }) {
  const on = new Set(value);
  const put = (set) => onChange(catalog.map(x => x.key).filter(k => set.has(k)));
  const same = (list) => list.length === on.size && list.every(k => on.has(k));
  const team = supportTeam.length > 0 && on.has('support-desk');
  const setTeam = (yes) => { const next = new Set(on); supportTeam.forEach(k => (yes ? next.add(k) : next.delete(k))); if (yes) next.add('chats'); put(next); };
  const toggle = (f) => {
    const next = new Set(on);
    if (next.has(f.key)) {
      next.delete(f.key);
      catalog.filter(x => x.needs.includes(f.key)).forEach(x => next.delete(x.key)); // cannot work without it
    } else { next.add(f.key); [...f.needs, ...f.goesWith].forEach(k => next.add(k)); } // turning one on also shows what it works with
    onChange(catalog.map(x => x.key).filter(k => next.has(k)));
  };
  const ORDER = ['Daily work', 'Grow', 'Reports', 'Manage', 'Settings']; // same sections as the menu
  const groups = [...new Set(catalog.map(f => f.group))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return (
    <div>
      {presets.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 8, marginBottom: 14 }}>
          {presets.map(p => { const sel = same(p.features); return (
            <button key={p.key} type="button" aria-pressed={sel} onClick={() => onChange(catalog.map(x => x.key).filter(k => p.features.includes(k)))} style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 8, cursor: 'pointer', fontFamily: FONT, border: `1.5px solid ${sel ? C.primary : C.border}`, background: sel ? C.primaryLight : C.cardBg }}>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: C.text }}>{p.label}</span><span style={{ fontSize: 12.5, color: C.textSecondary }}>{p.hint}</span>
            </button>); })}
        </div>
      )}
      {supportTeam.length > 0 && (
        <label style={{ ...box, display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 14, cursor: 'pointer' }}>
          <input type="checkbox" role="switch" checked={team} onChange={e => setTeam(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18, flexShrink: 0 }} />
          <span><span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: C.text }}>Support team: several people share the chats</span>
            <span style={{ fontSize: 12.5, color: C.textSecondary }}>{team ? 'On. Waiting customers ring for the whole team, and the first to accept gets the chat. Turn it off if one person answers everything.' : 'Off. One person answers. Turn it on to show Support desk, Support tools and Team, with a sound for waiting customers.'}</span></span>
        </label>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ ...small, flex: 1 }}>{on.size} of {catalog.length} shown</span>
        <button type="button" onClick={() => onChange(catalog.map(f => f.key))} style={btn(false)}>All</button>
        <button type="button" onClick={() => onChange([])} style={btn(false)}>None</button>
      </div>
      {groups.map(g => (
        <fieldset key={g} style={{ border: 'none', padding: 0, margin: '0 0 12px' }}>
          <legend style={{ fontSize: 13, fontWeight: 700, color: C.textSecondary, padding: '0 0 6px' }}>{g}</legend>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: 6 }}>
            {catalog.filter(f => f.group === g).map(f => (
              <label key={f.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '9px 11px', borderRadius: 8, cursor: 'pointer', border: `1px solid ${on.has(f.key) ? C.primary : C.border}`, background: on.has(f.key) ? C.primaryLight : C.cardBg }}>
                <input type="checkbox" checked={on.has(f.key)} onChange={() => toggle(f)} style={{ marginTop: 3, flexShrink: 0 }} />
                <span><span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: C.text }}>{f.label}</span><span style={{ fontSize: 12.5, color: C.textSecondary }}>{f.hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** Name, login ID and password for the person who runs the business. */
export function LoginFields({ value, onChange, allowEmpty = true }) {
  const [show, setShow] = useState(false);
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const lab = { display: 'block', fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 12 };
  return (
    <>
      <label style={lab}>Their name<input value={value.name} onChange={set('name')} autoComplete="off" style={input} /></label>
      <label style={lab}>Login ID (email)<input type="email" value={value.email} onChange={set('email')} autoComplete="off" placeholder="owner@business.com" style={input} /></label>
      <label style={{ ...lab, marginBottom: 6 }}>Password<input type={show ? 'text' : 'password'} value={value.password} onChange={set('password')} autoComplete="new-password" placeholder={allowEmpty ? 'Leave empty to make one for you' : ''} style={input} /></label>
      <label style={{ ...small, display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Show password</label>
    </>
  );
}

/** The two login pages of a business. */
export function LoginLinks({ slug, only }) {
  return <div style={{ display: 'grid', gap: 10, marginBottom: 20 }}>
    {[['business', 'Business admin'], ['support', 'Support team']].filter(([t]) => !only || t === only).map(([t, label]) => { const link = loginLink(slug, t); return (
      <div key={t} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label style={{ flex: '1 1 260px', fontSize: 13, fontWeight: 600, color: C.text }}>{label}<input readOnly value={link} onFocus={e => e.target.select()} style={{ ...input, fontSize: 13 }} /></label>
        <CopyButton value={link}>Copy link</CopyButton>
      </div>); })}
  </div>;
}

/** What to send to the business. The password is shown only here, once. */
export function LoginDetails({ slug, email, password, existing }) {
  const link = loginLink(slug);
  const text = [`Login page: ${link}`, `Login ID: ${email}`, password && `Password: ${password}`].filter(Boolean).join('\n');
  return (
    <div style={{ ...box, borderColor: C.green, marginBottom: 14 }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 8 }}>Send this to the business</div>
      <pre style={{ margin: '0 0 10px', fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'ui-monospace, monospace', color: C.text }}>{text}</pre>
      <CopyButton value={text}>Copy all</CopyButton>
      <p style={{ ...small, margin: '10px 0 0' }}>{existing ? 'This person already has a login, so they use the password they have now.' : 'Copy the password now. It is not shown again. Ask them to change it after their first login.'}</p>
    </div>
  );
}

/** Super Admin: one business's login page, its people's logins, and the options it is shown. */
export default function BusinessAccess({ biz, onSaved }) {
  const [d, setD] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [extra, setExtra] = useState({ presets: [], supportTeam: [] });
  const [team, setTeam] = useState([]);
  const [opts, setOpts] = useState([]);
  const [form, setForm] = useState(null); // new login
  const [reset, setReset] = useState(null); // { id, email, password }
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const loadTeam = () => api.businessTeam.list(biz.id).then(r => setTeam(r.members));
  useEffect(() => {
    Promise.all([api.businesses.get(biz.id), api.permissionCatalog(), api.businessTeam.list(biz.id)]).then(([b, cat, t]) => {
      setD(b); setCatalog(cat.features || []); setExtra({ presets: cat.presets || [], supportTeam: cat.supportTeam || [], categories: cat.categories || [] }); setTeam(t.members);
      // Nothing chosen yet: everything except settings is ticked, ready to be reduced.
      setOpts(b.features || (cat.features || []).filter(f => f.group !== 'Settings').map(f => f.key));
    }).catch(e => setErr(e.message));
  }, [biz.id]);
  const run = async (what, fn) => { setBusy(what); setErr(''); setMsg(''); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const changeCategory = (key) => {
    const c = extra.categories.find(x => x.key === key); const swap = key === 'otp' || d.category === 'otp';
    if (swap && !window.confirm(key === 'otp' ? 'Change to OTP only? This business will see only the login code panel. Chats, leads and automations stay saved but are hidden.' : `Change to ${c.label}? This business gets the normal menu.`)) return;
    run('options', async () => { const b = await api.businesses.update(biz.id, { category: key }); setD(p => ({ ...p, category: b.category, features: b.features })); if (b.features) setOpts(b.features); setMsg('Category saved.'); onSaved?.(); });
  };
  const saveOptions = () => run('options', async () => { const b = await api.businesses.update(biz.id, { features: opts }); setD(p => ({ ...p, features: b.features })); setOpts(b.features); setMsg('Options saved. People see the change when they reload the page.'); onSaved?.(); });
  const create = () => run('create', async () => {
    const r = await api.businessTeam.create({ ...form, password: form.password || undefined, role: 'business_admin' }, biz.id);
    setDone({ email: r.member.email, password: r.existingAccount ? '' : (form.password || r.temporaryPassword), existing: r.existingAccount }); setForm(null); await loadTeam(); onSaved?.();
  });
  const doReset = () => run('reset', async () => {
    const r = await api.businessTeam.resetPassword(reset.id, reset.password, biz.id);
    setDone({ email: reset.email, password: r.temporaryPassword }); setReset(null);
  });
  const setActive = (m) => run(`a${m.id}`, async () => { await api.businessTeam.setActive(m.id, !m.memberActive, biz.id); await loadTeam(); });
  if (!d) return err ? <p role="alert" style={{ color: '#B91C1C', fontSize: 14 }}>{err}</p> : <p style={small}>Loading…</p>;
  const changed = JSON.stringify(opts) !== JSON.stringify(d.features);
  return (
    <div style={{ fontFamily: FONT }}>
      {err && <p role="alert" style={{ color: '#B91C1C', fontSize: 14, margin: '0 0 12px' }}>{err}</p>}
      {done && <LoginDetails slug={d.slug} {...done} />}
      <h3 style={h3}>Login pages for this business</h3>
      <LoginLinks slug={d.slug} />

      <h3 style={h3}>Logins</h3>
      <div style={{ ...box, padding: 0, marginBottom: 10 }}>
        {!team.length && <div style={{ ...small, padding: 14 }}>No login yet. Create one so the business can sign in.</div>}
        {team.map((m, i) => (
          <div key={m.id} style={{ padding: '11px 14px', borderTop: i ? `1px solid ${C.border}` : 'none' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{m.name}{!m.active && <span style={{ color: '#B91C1C', fontWeight: 600 }}> (off)</span>}</div>
                <div style={{ ...small, overflowWrap: 'anywhere' }}>{m.email} · {m.roleLabel}</div>
              </div>
              <button style={btn(false)} onClick={() => setReset(reset?.id === m.id ? null : { id: m.id, email: m.email, password: '' })}>New password</button>
              <button style={btn(false, !!busy)} disabled={!!busy} onClick={() => setActive(m)}>{m.memberActive ? 'Turn off' : 'Turn on'}</button>
            </div>
            {reset?.id === m.id && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
                <input aria-label={`New password for ${m.email}`} value={reset.password} onChange={e => setReset({ ...reset, password: e.target.value })} placeholder="Leave empty to make one for you" autoComplete="new-password" style={{ ...input, marginTop: 0, flex: '1 1 200px', width: 'auto' }} />
                <button style={btn(true, !!busy)} disabled={!!busy} onClick={doReset}>Set password</button>
                <span style={{ ...small, flexBasis: '100%' }}>They are signed out everywhere{m.sharedAccount ? ', including the other businesses they use' : ''}.</span>
              </div>
            )}
          </div>
        ))}
      </div>
      {form ? (
        <div style={{ ...box, marginBottom: 20 }}>
          <LoginFields value={form} onChange={setForm} />
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button style={btn(true, !!busy)} disabled={!!busy} onClick={create}>{busy === 'create' ? 'Creating…' : 'Create login'}</button>
            <button style={btn(false)} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      ) : <button style={{ ...btn(false), marginBottom: 20 }} onClick={() => { setDone(null); setForm({ name: d.contactName || '', email: '', password: '' }); }}>Create a login</button>}

      <h3 style={h3}>Category</h3>
      <select aria-label="Category" value={d.category || 'full'} disabled={!!busy} onChange={e => changeCategory(e.target.value)} style={{ ...input, marginTop: 0, marginBottom: 20 }}>{(extra.categories || []).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</select>
      {d.category === 'otp' ? <p style={small}>This business has the login code panel only. {msg}</p> : <>
      <h3 style={h3}>Options this business can see</h3>
      <p style={{ ...small, margin: '0 0 10px' }}>{d.features ? 'Only ticked options appear, and the server refuses the rest.' : 'Nothing is saved yet, so this business still sees everything its people\'s roles allow. Untick what it should not see, then save.'}</p>
      <OptionPicker {...extra} catalog={catalog} value={opts} onChange={(v) => { setOpts(v); setMsg(''); }} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button style={btn(true, !!busy || !opts.length || !changed)} disabled={!!busy || !opts.length || !changed} onClick={saveOptions}>{busy === 'options' ? 'Saving…' : 'Save options'}</button>
        {msg && <span role="status" style={{ ...small, color: C.green }}>{msg}</span>}
        {!opts.length && <span style={{ ...small, color: '#B91C1C' }}>Tick at least one option.</span>}
      </div></>}
    </div>
  );
}
