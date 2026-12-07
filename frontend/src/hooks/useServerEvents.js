// Subscribe to the backend SSE stream (/api/events) for the selected business.
// Pass a stable `onEvent` callback and the event types you care about. The auth
// cookie rides along automatically; EventSource cannot send headers, so the
// business goes in ?businessId= (the tenant middleware accepts it there).
// The browser auto-reconnects (~3s) on transient drops.
//
//   const onEvent = useCallback((ev) => {
//     if (ev.type === 'message-status') applyTick(ev.data);
//   }, [...]);
//   useServerEvents(onEvent);                                 // message-status
//   useServerEvents(onEvent, ['chat-request', 'chat-request-closed']);

import { useEffect } from 'react';
import { getBusinessId } from '../tenant.js';

const DEFAULT_EVENTS = ['message-status', 'hello'];

export function useServerEvents(onEvent, events = DEFAULT_EVENTS, businessId = getBusinessId()) {
  const key = events.join(',');
  useEffect(() => {
    if (!onEvent || !businessId) return undefined;
    let es;
    try {
      es = new EventSource(`/api/events?businessId=${encodeURIComponent(businessId)}`, { withCredentials: true });
    } catch (err) {
      console.warn('[useServerEvents] EventSource unsupported:', err.message);
      return undefined;
    }

    const types = key.split(',');
    const handlers = {};
    for (const type of types) {
      handlers[type] = (e) => {
        let data = {};
        try { data = JSON.parse(e.data); } catch { /* leave empty */ }
        onEvent({ type, data });
      };
      es.addEventListener(type, handlers[type]);
    }

    return () => {
      for (const type of types) {
        try { es.removeEventListener(type, handlers[type]); } catch { /* ignore */ }
      }
      try { es.close(); } catch { /* ignore */ }
    };
  }, [onEvent, key, businessId]);
}
