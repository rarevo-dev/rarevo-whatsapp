// Reads the file WhatsApp makes with "Export chat" (Android .txt, iPhone .txt/.zip).
//   Android: 28/12/2026, 2:06 pm - Name: message
//   iPhone:  [28/12/26, 2:06:33 PM] Name: message
// Times in the file are the phone's local time and (on Android) have no seconds.
const DATE = String.raw`(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([ap])?\.?\s?(?:m\.?)?`;
const IOS = new RegExp(String.raw`^\[${DATE}\]\s?(.*)$`, 'i');
const ANDROID = new RegExp(String.raw`^${DATE}\s+-\s(.*)$`, 'i');
const MEDIA = /^<.*(omitted|weggelassen|omitido).*>$|^(image|video|audio|sticker|document|gif|contact card) omitted$|\(file attached\)$|^<attached: .*>$/i;

/** Local wall-clock time in `tz` -> Date (UTC). */
function zonedToUtc(y, mo, d, h, mi, s, tz) {
  const want = Date.UTC(y, mo - 1, d, h, mi, s);
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const offsetAt = (ms) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  };
  let ms = want - offsetAt(want);
  ms = want - offsetAt(ms); // second pass settles daylight-saving changes
  return new Date(ms);
}

/** Day-first unless the file itself proves otherwise. */
function detectOrder(heads) {
  if (heads.some(h => h[0].length === 4)) return 'ymd';
  if (heads.some(h => Number(h[0]) > 12)) return 'dmy';
  if (heads.some(h => Number(h[1]) > 12)) return 'mdy';
  return 'dmy';
}

/** -> { messages: [{ sender, body, timestamp: Date, media }], senders: [names], order } */
function parseChatExport(text, { tz = 'Asia/Kolkata' } = {}) {
  const clean = String(text || '').replace(/^\uFEFF/, '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/[\u202f\u00a0]/g, ' ');
  const raw = [];
  for (const line of clean.split(/\r?\n/)) {
    const m = IOS.exec(line) || ANDROID.exec(line);
    if (m) raw.push({ d: m.slice(1, 4), t: m.slice(4, 8), rest: m[8] });
    else if (raw.length) raw[raw.length - 1].rest += `\n${line}`; // continued message
  }
  const order = detectOrder(raw.map(r => r.d));
  const messages = [];
  for (const r of raw) {
    const cut = r.rest.indexOf(': ');
    const nl = r.rest.indexOf('\n');
    if (cut < 1 || (nl >= 0 && nl < cut)) continue; // "Messages are end-to-end encrypted" and similar notices
    const n = r.d.map(Number);
    let [y, mo, d] = order === 'ymd' ? n : order === 'dmy' ? [n[2], n[1], n[0]] : [n[2], n[0], n[1]];
    if (y < 100) y += 2000;
    let h = Number(r.t[0]);
    const ap = (r.t[3] || '').toLowerCase();
    if (ap === 'p' && h < 12) h += 12;
    if (ap === 'a' && h === 12) h = 0;
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23) continue;
    const body = r.rest.slice(cut + 2).trim();
    if (!body) continue;
    messages.push({
      sender: r.rest.slice(0, cut).trim(), body, media: MEDIA.test(body),
      timestamp: zonedToUtc(y, mo, d, h, Number(r.t[1]), Number(r.t[2] || 0), tz),
    });
  }
  return { messages, senders: [...new Set(messages.map(m => m.sender))], order };
}

module.exports = { parseChatExport, zonedToUtc };
