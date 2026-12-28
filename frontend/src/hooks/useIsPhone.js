import { useState, useEffect } from 'react';
import { PHONE_QUERY } from '../constants.js';

/** True on phone-size screens; follows rotation and window resizing. */
export function useIsPhone() {
  const mq = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE_QUERY) : null);
  const [phone, setPhone] = useState(() => !!mq()?.matches);
  useEffect(() => {
    const m = mq();
    if (!m) return undefined;
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}
