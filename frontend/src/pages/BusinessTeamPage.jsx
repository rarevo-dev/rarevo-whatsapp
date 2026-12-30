// Team (inside a business): the Business Admin manages its own employees.
// Tabs: Members · Invitations · Audit log. Everything is limited to the selected business by the server.
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Users, UserPlus, Mail, Shield, History, Search, RefreshCw, X, Copy, KeyRound, Power, Trash2, Pencil } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';
import { LoginLinks } from '../components/BusinessAccess.jsx';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadowSm, fontFamily: FONT };
const btn = (kind = 'ghost') => ({ height: 34, padding: '0 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT,
  display: 'inline-flex', alignItems: 'center', gap: 6, border: kind === 'primary' ? 'none' : `1.5px solid ${kind === 'danger' ? '#FCA5A5' : C.border}`,
  background: kind === 'primary' ? C.primary : C.cardBg, color: kind === 'primary' ? '#fff' : kind === 'danger' ? '#B91C1C' : C.text });
const inp = { border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '8px 10px', fontSize: 13, fontFamily: FONT, width: '100%', background: C.cardBg, color: C.text, boxSizing: 'border-box' };
const lbl = { fontSize: 12, fontWeight: 700, color: C.textSecondary, display: 'block', margin: '10px 0 4px' };
const when = (t) => (t ? new Date(t).toLocaleString() : '—');
const ROLE_COLORS = { business_admin: ['#FEE2E2', '#991B1B'], business_manager: ['#E0E7FF', '#3730A3'], supervisor: ['#EDE9FE', '#5B21B6'],
  support_agent: ['#DCFCE7', '#166534'], sales_agent: ['#FEF3C7', '#92400E'], campaign_manager: ['#E0F2FE', '#075985'], analyst: ['#F1F5F9', '#334155'], custom: ['#FCE7F3', '#9D174D'] };

function Modal({ title, onClose, children, width = 520 }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div role="dialog" aria-label={title} onClick={e => e.stopPropagation()} style={{ ...card, width, maxWidth: '94vw', maxHeight: '92vh', overflowY: 'auto', padding: '18px 22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h3 style={{ margin: 0, fontSize: 17, color: C.text }}>{title}</h3>
          <button aria-label="Close" onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function SecretBox({ label, value, note }) {
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ background: '#F0FDF4', border: '1px solid #86EFAC', borderRadius: 6, padding: 12, margin: '10px 0' }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: '#166534' }}>{label}</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
        <code data-secret style={{ flex: 1, fontSize: 13, wordBreak: 'break-all', background: '#fff', padding: '6px 8px', borderRadius: 6 }}>{value}</code>
        <button style={btn()} onClick={() => { navigator.clipboard?.writeText(value).catch(() => {}); setCopied(true); }}><Copy size={13} />{copied ? 'Copied' : 'Copy'}</button>
      </div>
      {note && <div style={{ fontSize: 11.5, color: '#166534', marginTop: 6 }}>{note}</div>}
    </div>
  );
}

// Role picker + (for Custom, or "customise") a permission checklist built from the server catalog.
function RoleEditor({ catalog, value, onChange }) {
  const role = catalog.roles.find(r => r.key === value.role) || catalog.roles[0];
  const [custom, setCustom] = useState(value.role === 'custom' || !!value.customised);
  const actions = new Set(value.actions || role.actions);
  const toggle = (a) => { const s = new Set(actions); s.has(a) ? s.delete(a) : s.add(a); onChange({ ...value, actions: [...s], customised: true }); };
  return (
    <>
      <label style={lbl} htmlFor="role">Role</label>
      <select id="role" value={value.role} style={inp} onChange={e => { const r = catalog.roles.find(x => x.key === e.target.value); setCustom(e.target.value === 'custom'); onChange({ ...value, role: e.target.value, actions: [...r.actions], customised: false }); }}>
        {catalog.roles.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
      </select>
      <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 4 }}>{role.description}</div>
      {value.role === 'custom' && (<>
        <label style={lbl} htmlFor="crn">Custom role name</label>
        <input id="crn" style={inp} value={value.customRoleName || ''} placeholder="e.g. Accounts" onChange={e => onChange({ ...value, customRoleName: e.target.value })} />
      </>)}
      {value.role !== 'custom' && !custom && <button type="button" style={{ ...btn(), marginTop: 8 }} onClick={() => setCustom(true)}>Customise permissions</button>}
      {(custom || value.role === 'custom') && (
        <div data-perms style={{ border: `1px solid ${C.border}`, borderRadius: 6, padding: 10, marginTop: 8, maxHeight: 260, overflowY: 'auto' }}>
          {catalog.groups.map(g => (
            <div key={g.key} style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: C.text, textTransform: 'uppercase', letterSpacing: '.04em' }}>{g.label}</div>
              {g.actions.filter(a => a.key !== 'limits.edit').map(a => (
                <label key={a.key} style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 12.5, color: C.textSecondary, padding: '2px 0' }}>
                  <input type="checkbox" checked={actions.has(a.key)} onChange={() => toggle(a.key)} data-action={a.key} />{a.label}
                </label>))}
            </div>))}
        </div>
      )}
    </>
  );
}

function MemberForm({ catalog, member, onClose, onSaved }) {
  const editing = !!member;
  const [f, setF] = useState(() => editing
    ? { name: member.name, email: member.email, title: member.title || '', role: member.role, actions: member.actions, customRoleName: member.customRoleName || '' }
    : { name: '', email: '', title: '', role: catalog.defaultRole || 'support_agent', password: '', actions: (catalog.roles.find(r => r.key === (catalog.defaultRole || 'support_agent')) || {}).actions, customRoleName: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [secret, setSecret] = useState(null);
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const body = { title: f.title, role: f.role, actions: f.actions, customRoleName: f.customRoleName };
      if (!editing) { body.name = f.name; body.email = f.email; }
      else if (!member.sharedAccount) {   // send account details only when they changed
        if (f.name !== member.name) body.name = f.name;
        if (f.email !== member.email) body.email = f.email;
      }
      if (!editing && f.password) body.password = f.password;
      const r = editing ? await api.businessTeam.update(member.id, body) : await api.businessTeam.create(body);
      if (r.temporaryPassword) { setSecret(r.temporaryPassword); onSaved(); return; }
      onSaved(); onClose();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  if (secret) return (
    <Modal title="Team member added" onClose={onClose}>
      <SecretBox label={`Temporary password for ${f.email}`} value={secret} note="Shown only now. Share it privately; they must set their own password at first login." />
      <div style={{ textAlign: 'right' }}><button style={btn('primary')} onClick={onClose}>Done</button></div>
    </Modal>);
  return (
    <Modal title={editing ? `Edit ${member.name}` : 'Add team member'} onClose={onClose}>
      {editing && member.sharedAccount && <div style={{ fontSize: 12, background: '#FEF3C7', color: '#92400E', padding: '7px 9px', borderRadius: 6, marginTop: 6 }}>This person also works for another business, so their name, email and password can only be changed by the Super Admin. You can change their role here.</div>}
      <label style={lbl} htmlFor="nm">Name</label>
      <input id="nm" style={inp} value={f.name} disabled={editing && member.sharedAccount} onChange={e => setF({ ...f, name: e.target.value })} />
      <label style={lbl} htmlFor="em">Email (login)</label>
      <input id="em" style={inp} type="email" value={f.email} disabled={editing && member.sharedAccount} onChange={e => setF({ ...f, email: e.target.value })} />
      <label style={lbl} htmlFor="tt">Job title (optional)</label>
      <input id="tt" style={inp} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} />
      {!editing && (<>
        <label style={lbl} htmlFor="pw">Password (optional)</label>
        <input id="pw" style={inp} type="password" autoComplete="new-password" value={f.password} placeholder="Leave empty to generate a temporary password" onChange={e => setF({ ...f, password: e.target.value })} />
      </>)}
      <RoleEditor catalog={catalog} value={f} onChange={v => setF({ ...f, ...v })} />
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5, marginTop: 10 }}>{err}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
        <button style={btn()} onClick={onClose}>Cancel</button>
        <button style={btn('primary')} disabled={busy} onClick={save}>{busy ? 'Saving…' : editing ? 'Save' : 'Add member'}</button>
      </div>
    </Modal>);
}

function InviteForm({ catalog, onClose, onSaved }) {
  const [f, setF] = useState({ name: '', email: '', title: '', role: catalog.defaultRole || 'support_agent', actions: null, customRoleName: '' });
  const [link, setLink] = useState(null);
  const [err, setErr] = useState('');
  const send = async () => {
    setErr('');
    try { const r = await api.businessTeam.invite({ ...f, actions: f.actions || undefined }); setLink(r.link); onSaved(); }
    catch (e) { setErr(e.message); }
  };
  return (
    <Modal title="Invite by link" onClose={onClose}>
      {link ? (<>
        <SecretBox label={`Invitation link for ${f.email}`} value={link} note="Send it to them (WhatsApp/email). It works once and expires in 7 days. They choose their own password." />
        <div style={{ textAlign: 'right' }}><button style={btn('primary')} onClick={onClose}>Done</button></div>
      </>) : (<>
        <label style={lbl} htmlFor="in">Name (optional)</label><input id="in" style={inp} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        <label style={lbl} htmlFor="ie">Email</label><input id="ie" style={inp} type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
        <RoleEditor catalog={catalog} value={{ ...f, actions: f.actions || (catalog.roles.find(r => r.key === f.role) || {}).actions }} onChange={v => setF({ ...f, ...v })} />
        {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5, marginTop: 10 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button style={btn()} onClick={onClose}>Cancel</button><button style={btn('primary')} onClick={send}>Create link</button>
        </div>
      </>)}
    </Modal>);
}

function AuditTable({ entries }) {
  if (!entries.length) return <div style={{ padding: 20, color: C.textMuted, fontSize: 12.5 }}>No activity yet.</div>;
  return (
    <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
      <table style={{ width: '100%', minWidth: 760, borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead><tr>{['When', 'Who', 'As', 'Action', 'Details', 'IP'].map(h => <th key={h} style={{ textAlign: 'left', padding: '7px 8px', position: 'sticky', top: 0, background: C.surfaceAlt, color: C.textSecondary, fontSize: 11.5 }}>{h}</th>)}</tr></thead>
        <tbody>{entries.map(e => (
          <tr key={e.id} style={{ borderTop: `1px solid ${C.border}`, verticalAlign: 'top' }}>
            <td style={{ padding: '6px 8px', whiteSpace: 'nowrap', color: C.textMuted }}>{when(e.created_at)}</td>
            <td style={{ padding: '6px 8px' }}>{e.user_name || e.user_email || '—'}</td>
            <td style={{ padding: '6px 8px' }}>{e.actor_role === 'super_admin' ? <b style={{ color: '#991B1B' }}>Super Admin</b> : (e.actor_role || '—')}</td>
            <td style={{ padding: '6px 8px', fontWeight: 700 }}>{e.action}</td>
            <td style={{ padding: '6px 8px', color: C.textSecondary, maxWidth: 320, wordBreak: 'break-word', fontSize: 11.5 }}>{JSON.stringify(e.details)}</td>
            <td style={{ padding: '6px 8px', color: C.textMuted }}>{e.ip || ''}</td>
          </tr>))}</tbody>
      </table>
    </div>);
}

export default function BusinessTeamPage({ slug, bizActions = [], user }) {
  const isSuper = user?.role === 'admin';
  const can = (a) => isSuper || bizActions.includes(a);
  const [tab, setTab] = useState('members');
  const [data, setData] = useState(null);
  const [invites, setInvites] = useState([]);
  const [audit, setAudit] = useState([]);
  const [err, setErr] = useState('');
  const [modal, setModal] = useState(null);
  const [q, setQ] = useState('');
  const [secret, setSecret] = useState(null);
  const load = useCallback(() => {
    setErr('');
    api.businessTeam.list().then(setData).catch(e => setErr(e.message));
    if (can('team.manage')) api.businessTeam.invites().then(r => setInvites(r.invites)).catch(() => {});
    if (can('audit.view')) api.businessTeam.auditLog().then(r => setAudit(r.entries)).catch(() => {});
  }, [bizActions.join(','), isSuper]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const members = useMemo(() => (data?.members || []).filter(m => !q || `${m.name} ${m.email} ${m.roleLabel} ${m.title || ''}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  const act = async (fn, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    try { const r = await fn(); if (r && r.temporaryPassword) setSecret(r.temporaryPassword); load(); }
    catch (e) { setErr(e.message); }
  };
  if (!data && !err) return <div style={{ padding: 40, textAlign: 'center', color: C.textMuted, fontFamily: FONT }}>Loading team…</div>;
  const manage = can('team.manage');
  const seats = data?.seats;
  const full = !!(seats && seats.limit != null && seats.used >= seats.limit);
  const fullTip = full ? `Team limit reached (${seats.used}/${seats.limit}). Ask the platform admin to raise it, or remove someone.` : undefined;
  const tabs = [['members', `Members (${data?.members.length || 0})`, Users], manage && ['invites', `Invitations (${invites.filter(i => i.state === 'pending').length})`, Mail], can('audit.view') && ['audit', 'Audit log', History]].filter(Boolean);
  return (
    <div style={{ padding: 24, fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: C.text, display: 'flex', gap: 8, alignItems: 'center' }}><Shield size={20} /> Team</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.textMuted }}>People who work in this business, their roles and permissions. Changes apply on their next click.</p>
          {seats && seats.limit != null && (
            <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: full ? '#991B1B' : C.textSecondary }}>
              <div style={{ width: 140, height: 6, borderRadius: 6, background: C.border, overflow: 'hidden' }}>
                <div style={{ width: `${Math.min(100, (seats.used / seats.limit) * 100)}%`, height: '100%', background: full ? '#DC2626' : '#16A34A' }} />
              </div>
              <span><b>{seats.used} of {seats.limit}</b> team seats used{seats.invites ? ` (incl. ${seats.invites} pending invite${seats.invites === 1 ? '' : 's'})` : ''}{full ? ' · limit reached' : ''}</span>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={btn()} onClick={load}><RefreshCw size={14} /> Refresh</button>
          {manage && <button style={{ ...btn(), opacity: full ? 0.5 : 1 }} disabled={full} title={fullTip} onClick={() => setModal({ type: 'invite' })}><Mail size={14} /> Invite by link</button>}
          {manage && <button style={{ ...btn('primary'), opacity: full ? 0.5 : 1 }} disabled={full} title={fullTip} onClick={() => setModal({ type: 'add' })}><UserPlus size={14} /> Add member</button>}
        </div>
      </div>
      {err && <div role="alert" style={{ ...card, padding: 10, color: '#991B1B', background: '#FEF2F2' }}>{err} <button style={{ ...btn(), height: 26, marginLeft: 8 }} onClick={() => setErr('')}>Dismiss</button></div>}
      {secret && <SecretBox label="New temporary password" value={secret} note="Shown only now. Their other sessions were signed out and they must choose a new password." />}
      {manage && slug && <details style={{ ...card, padding: '12px 14px' }}><summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 700, color: C.text }}>Login pages to share</summary><div style={{ marginTop: 12, marginBottom: -20 }}><LoginLinks slug={slug} /></div></details>}
      <div role="tablist" style={{ display: 'flex', gap: 6 }}>
        {tabs.map(([k, label, Icon]) => <button role="tab" aria-selected={tab === k} key={k} style={{ ...btn(tab === k ? 'primary' : 'ghost') }} onClick={() => setTab(k)}><Icon size={13} /> {label}</button>)}
      </div>

      {tab === 'members' && (
        <div style={card}>
          <div style={{ padding: 10, borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Search size={14} color={C.textMuted} /><input aria-label="Search team" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, email, role" style={{ border: 'none', outline: 'none', flex: 1, fontFamily: FONT, fontSize: 13, background: 'transparent', color: C.text }} />
          </div>
          {members.length === 0 ? <div style={{ padding: 24, textAlign: 'center', color: C.textMuted, fontSize: 13 }}>No team members yet.{manage ? ' Use "Add member" or "Invite by link".' : ''}</div> : (
            <div style={{ maxHeight: '65vh', overflow: 'auto' }}>
              <table style={{ width: '100%', minWidth: 900, borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead><tr>{['Member', 'Role', 'Status', 'Last login', 'Workload', manage ? 'Actions' : ''].map(h => <th key={h} style={{ textAlign: 'left', padding: '8px 10px', position: 'sticky', top: 0, background: C.surfaceAlt, color: C.textSecondary, fontSize: 11.5, zIndex: 1 }}>{h}</th>)}</tr></thead>
                <tbody>{members.map(m => {
                  const [bg, fg] = ROLE_COLORS[m.role] || ROLE_COLORS.analyst;
                  const self = Number(m.id) === Number(user?.id);
                  return (
                    <tr key={m.id} data-member={m.id} style={{ borderTop: `1px solid ${C.border}`, opacity: m.active ? 1 : 0.6 }}>
                      <td style={{ padding: '8px 10px' }}><b style={{ color: C.text }}>{m.name}</b>{self && <span style={{ color: C.textMuted }}> (you)</span>}<br /><span style={{ color: C.textMuted }}>{m.email}{m.title ? ` · ${m.title}` : ''}</span></td>
                      <td style={{ padding: '8px 10px' }}><span style={{ background: bg, color: fg, fontWeight: 700, fontSize: 11.5, padding: '2px 8px', borderRadius: 6 }}>{m.roleLabel}</span>{(m.grant.length + m.revoke.length) > 0 && m.role !== 'custom' && <span style={{ fontSize: 11, color: C.textMuted }}> · customised</span>}</td>
                      <td style={{ padding: '8px 10px' }}>{m.active ? <span style={{ color: '#166534', fontWeight: 700 }}>● Active</span> : <span style={{ color: '#B91C1C', fontWeight: 700 }}>● Deactivated</span>}{m.mustChangePassword && <div style={{ fontSize: 11, color: C.textMuted }}>must set password</div>}</td>
                      <td style={{ padding: '8px 10px', color: C.textSecondary, whiteSpace: 'nowrap' }}>{when(m.lastLoginAt)}</td>
                      <td style={{ padding: '8px 10px', color: C.textSecondary }}>{m.workload.assignedContacts} customers</td>
                      <td style={{ padding: '8px 10px' }}>{manage && !self && (
                        <span style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          <button title="Edit role and details" style={btn()} onClick={() => setModal({ type: 'edit', member: m })}><Pencil size={12} /></button>
                          <button title={m.memberActive ? 'Deactivate' : 'Activate'} style={btn(m.memberActive ? 'danger' : 'ghost')} onClick={() => act(() => api.businessTeam.setActive(m.id, !m.memberActive), m.memberActive ? `Deactivate ${m.name}? They lose access to this business right away.` : null)}><Power size={12} /> {m.memberActive ? 'Deactivate' : 'Activate'}</button>
                          {!m.sharedAccount && <button title="Reset password" style={btn()} onClick={() => act(() => api.businessTeam.resetPassword(m.id), `Reset ${m.name}'s password? They will be signed out.`)}><KeyRound size={12} /></button>}
                          <button title="Activity" style={btn()} onClick={() => api.businessTeam.activity(m.id).then(r => setModal({ type: 'activity', member: m, entries: r.activity })).catch(e => setErr(e.message))}><History size={12} /></button>
                          <button title="Remove from this business" style={btn('danger')} onClick={() => act(() => api.businessTeam.remove(m.id), `Remove ${m.name} from this business? Their customers and deals become unassigned. Their records stay.`)}><Trash2 size={12} /></button>
                        </span>)}</td>
                    </tr>);
                })}</tbody>
              </table>
            </div>)}
        </div>)}

      {tab === 'invites' && (
        <div style={card}>
          {invites.length === 0 ? <div style={{ padding: 20, color: C.textMuted, fontSize: 12.5 }}>No invitations yet.</div> : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr>{['Email', 'Role', 'State', 'Expires', ''].map(h => <th key={h} style={{ textAlign: 'left', padding: '8px 10px', background: C.surfaceAlt, color: C.textSecondary, fontSize: 11.5 }}>{h}</th>)}</tr></thead>
              <tbody>{invites.map(i => (
                <tr key={i.id} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={{ padding: '7px 10px' }}>{i.email}{i.name ? ` (${i.name})` : ''}</td>
                  <td style={{ padding: '7px 10px' }}>{i.role === 'custom' ? i.custom_role_name : (data.catalog.roles.find(r => r.key === i.role) || {}).label}</td>
                  <td style={{ padding: '7px 10px', textTransform: 'capitalize', fontWeight: 700 }}>{i.state}</td>
                  <td style={{ padding: '7px 10px', color: C.textMuted }}>{when(i.expires_at)}</td>
                  <td style={{ padding: '7px 10px' }}>{i.state === 'pending' && <button style={btn('danger')} onClick={() => act(() => api.businessTeam.revokeInvite(i.id), 'Revoke this invitation link?')}>Revoke</button>}</td>
                </tr>))}</tbody>
            </table>)}
        </div>)}

      {tab === 'audit' && <div style={card}><AuditTable entries={audit} /></div>}

      {(modal?.type === 'add' || modal?.type === 'edit') && <MemberForm catalog={data.catalog} member={modal.member} onClose={() => setModal(null)} onSaved={load} />}
      {modal?.type === 'invite' && <InviteForm catalog={data.catalog} onClose={() => setModal(null)} onSaved={load} />}
      {modal?.type === 'activity' && <Modal title={`Activity: ${modal.member.name}`} onClose={() => setModal(null)} width={820}><AuditTable entries={modal.entries} /></Modal>}
    </div>
  );
}
