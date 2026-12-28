import { useState } from 'react';
import { FONT } from '../constants.js';

/** The business's logo, or its first letters when there is none (or it cannot load). */
export default function BusinessLogo({ name, logoUrl, size = 44 }) {
  const [broken, setBroken] = useState(false);
  if (logoUrl && !broken) return <img src={logoUrl} alt="" onError={() => setBroken(true)} style={{ width: size, height: size, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />;
  const letters = String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return <span aria-hidden style={{ width: size, height: size, borderRadius: 8, background: '#dc2626', color: '#fff', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT, fontWeight: 800, fontSize: size * 0.38 }}>{letters}</span>;
}
