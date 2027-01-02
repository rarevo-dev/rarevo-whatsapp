// Automations and the team's own chats: the setting on the Automations page, and the line under the name in a chat.
import { useCallback, useEffect, useState } from 'react';
import { BotOff } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

export function QuietSetting() {
  const [on, setOn] = useState(null); const [days, setDays] = useState(7); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { api.teamChats.settings().then(r => { setOn(r.quietInTeamChats); setDays(r.days); }).catch(() => {}); }, []);
  if (on === null) return null;
  const change = async () => { setBusy(true); setErr(''); try { setOn((await api.teamChats.saveSettings(!on)).quietInTeamChats); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return <section style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '14px 18px', marginBottom: 16, background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 8, fontFamily: FONT }}>
    <div style={{ flex: 1, minWidth: 0 }}><h2 id="quiet-title" style={{ margin: 0, fontSize: 15, fontWeight: 700, color: C.text }}>Stay silent in chats your team started</h2>
      <p style={{ margin: '3px 0 0', fontSize: 13.5, lineHeight: 1.45, color: C.textSecondary }}>{on ? `Automations and AI do not answer when your team wrote first, or wrote in the last ${days} days. New customers who write first still get them.` : 'Off: automations and AI also answer in chats your team started.'}</p>{err && <p role="alert" style={{ margin: '4px 0 0', fontSize: 13.5, color: '#B91C1C' }}>{err}</p>}</div>
    <button type="button" role="switch" aria-checked={on} aria-labelledby="quiet-title" disabled={busy} onClick={change} style={{ position: 'relative', width: 52, height: 30, flexShrink: 0, border: 'none', borderRadius: 15, background: on ? '#15803D' : '#A1A1AA', cursor: 'pointer', transition: 'background .15s' }}><span style={{ position: 'absolute', top: 3, left: on ? 25 : 3, width: 24, height: 24, borderRadius: 12, background: '#fff', transition: 'left .15s' }} /></button>
  </section>;
}

/** What automations do in this chat, and how to change it. Loads again when a message is added (`count`). */
export function useChatAutomation(waNumber, contactNumber, count) {
  const [state, setState] = useState(null);
  useEffect(() => { setState(null); }, [waNumber, contactNumber]);
  useEffect(() => {
    if (!waNumber || !contactNumber || !api.teamChats) return undefined;
    let on = true; api.teamChats.chat(waNumber, contactNumber).then(s => { if (on) setState(s); }).catch(() => {});
    return () => { on = false; };
  }, [waNumber, contactNumber, count]);
  const set = useCallback(async (mode) => { try { setState(await api.teamChats.setChat(waNumber, contactNumber, mode)); } catch (e) { alert(e.message); } }, [waNumber, contactNumber]);
  return [state, set];
}
const WHY = { chat_off: 'Automation is off in this chat.', team_started: 'Automation is silent here: your team started this chat.', team_talking: 'Automation is silent here: your team is talking to this customer.' };
export function AutomationLine({ state, onSet }) {
  if (!state || state.answers) return null;
  return <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap', padding: '6px 14px', background: '#F4F4F5', borderBottom: `1px solid ${C.border}`, fontFamily: FONT, fontSize: 13.5, color: '#3F3F46' }}><BotOff size={16} style={{ flexShrink: 0 }} /><span style={{ flex: '1 1 200px' }}>{WHY[state.why]}</span><button type="button" onClick={() => onSet('on')} style={{ border: 'none', background: 'none', padding: '4px 0', color: '#15803D', fontFamily: FONT, fontSize: 13.5, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>Turn it on here</button></div>;
}
