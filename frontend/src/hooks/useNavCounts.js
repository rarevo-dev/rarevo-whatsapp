import { useState, useEffect, useCallback } from 'react';
import { api } from '../api.js';
import { useServerEvents } from './useServerEvents.js';

const EVENTS = ['chat-request', 'chat-request-closed'];
const CHANGED = 'rarevo:counts-changed';
/** Call after something that changes a menu badge (e.g. an application was handled). */
export const refreshNavCounts = () => window.dispatchEvent(new Event(CHANGED));

/**
 * Numbers shown in the menu: { chats, 'support-desk', submissions }.
 * Support requests arrive at once (server events); everything is also checked every 30 seconds.
 */
export function useNavCounts(businessId, canSeeChats) {
  const [counts, setCounts] = useState({});
  const load = useCallback(() => {
    if (!businessId || document.visibilityState === 'hidden') return;
    api.navCounts().then(c => setCounts(p => ({ ...p, 'support-desk': c.support, submissions: c.applications, shop: c.shop }))).catch(() => {});
    if (canSeeChats) {
      api.numbers().then(rows => setCounts(p => ({ ...p, chats: (Array.isArray(rows) ? rows : []).reduce((s, r) => s + (Number(r.unread_chats) || 0), 0) }))).catch(() => {});
    }
  }, [businessId, canSeeChats]);
  useEffect(() => {
    setCounts({});
    load();
    const t = setInterval(load, 30000);
    window.addEventListener(CHANGED, load);
    document.addEventListener('visibilitychange', load);
    return () => { clearInterval(t); window.removeEventListener(CHANGED, load); document.removeEventListener('visibilitychange', load); };
  }, [load]);
  useServerEvents(load, EVENTS, businessId);
  return counts;
}
