// Finds out when a newer version of the app is live. Needed most on iPhones: a web app opened from
// the home screen stays in memory for days, so without this it keeps showing the old version.

const SCRIPT = /<script[^>]+src="([^"]*\/assets\/index-[^"]+\.js)"/;
const TRIED = 'rarevo.updateTried';

export const versionIn = (html) => SCRIPT.exec(String(html || ''))?.[1] || null;
export const runningVersion = () => document.querySelector('script[src*="/assets/index-"]')?.getAttribute('src') || null;

/** The newer version's name, or null when up to date, offline, or the server is restarting. */
export async function newerVersion() {
  const mine = runningVersion();
  if (!mine) return null; // development server
  try {
    const res = await fetch('/', { cache: 'no-store' });
    const live = res.ok ? versionIn(await res.text()) : null;
    return live && live !== mine ? live : null;
  } catch { return null; }
}

/** True when reloading now cannot lose anything the person typed or has open. */
export function safeToReload() {
  if (/^#\/(chatbot-builder|template-builder|ai-agent-builder|bulk-message)/.test(window.location.hash)) return false;
  if (document.querySelector('[role="dialog"], [contenteditable="true"]')) return false;
  return ![...document.querySelectorAll('textarea, input')].some(e => !/^(checkbox|radio|hidden|file|button|submit|date)$/.test(e.type) && e.value);
}

/** Reload by itself at most once per version, so a stubborn cache can never cause a reload loop. */
export function firstTry(version) {
  try {
    if (sessionStorage.getItem(TRIED) === version) return false;
    sessionStorage.setItem(TRIED, version);
    return true;
  } catch { return false; }
}
