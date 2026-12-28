import { useEffect, useState } from 'react';
import { api } from '../api.js';

// What the signed-in user may do in the CURRENT business (from /me/permissions).
// UI convenience only: the server enforces every action itself.
export default function useBizActions(user) {
  const [actions, setActions] = useState(null);
  const [features, setFeatures] = useState(null); // options approved for this business; null = no limit
  useEffect(() => {
    let cancelled = false;
    api.myPermissions()
      .then(p => { if (cancelled) return; setFeatures(p?.features || null); setActions(new Set(Array.isArray(p?.actions) ? p.actions : [])); })
      .catch(() => { if (!cancelled) setActions(new Set()); });
    return () => { cancelled = true; };
  }, []);
  const admin = user?.role === 'admin';
  return {
    loaded: admin || actions !== null,
    sees: (page) => admin || !features || features.includes(page),
    can: (...needed) => admin || (!!actions && needed.some(a => actions.has(a))),
  };
}
