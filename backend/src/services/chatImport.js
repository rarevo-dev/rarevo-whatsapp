// Old WhatsApp chats -> Rarevo.
//   Meta history sync: webhooks are kept in history_messages (Meta sends them only once),
//                      then importRange() copies the chosen dates into chat_history.
//   Phone export file: importFile() writes the chosen dates straight into chat_history.
// Neither path runs automations, AI agents, follow-ups or office-hours replies.
const crypto = require('crypto');
const pool = require('../db');
const { zonedToUtc } = require('../util/chatExport');

const HISTORY_FIELDS = new Set(['history', 'smb_app_state_sync']);
const DECLINED = 2593109; // the business turned chat history sharing off on the phone
const digits = (s) => String(s || '').replace(/\D/g, '');
const bad = (status, message) => Object.assign(new Error(message), { status, expose: true });

const historyChanges = (body) => (body?.entry || []).flatMap(e => (e.changes || []).filter(c => HISTORY_FIELDS.has(c.field)));

/**
 * Turn one history change into plain records. `parse` is the webhook's own
 * message parser, so old messages read exactly like live ones.
 */
function readHistoryChange(change, parse) {
  const value = change.value || {};
  const metadata = value.metadata || {};
  const business = digits(metadata.display_phone_number);
  const out = { phoneNumberId: String(metadata.phone_number_id || ''), waNumber: business, records: [], contacts: [], progress: null, error: null, skipped: 0 };

  if (change.field === 'smb_app_state_sync') {
    for (const s of value.state_sync || []) {
      const number = digits(s.contact?.phone_number);
      const name = s.contact?.full_name || s.contact?.first_name;
      if (s.type === 'contact' && s.action !== 'remove' && number && name) out.contacts.push({ number, name: String(name).slice(0, 200) });
    }
    return out;
  }

  const add = (msg, contact, outgoing) => {
    if (!msg?.id || !Number(msg.timestamp) || !contact) { out.skipped++; return; }
    const [r] = parse({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ value: { messaging_product: 'whatsapp', metadata, [outgoing ? 'message_echoes' : 'messages']: [{ ...msg, from: outgoing ? business : contact, to: outgoing ? contact : business }] } }] }],
    });
    if (!r || r.message_type === 'reaction') { out.skipped++; return; }
    if (r.message_type === 'media_placeholder') r.message_body = 'Photo or file';
    const st = msg.history_context?.status;
    r.status = !outgoing ? 'received'
      : ({ read: 'read', played: 'read', delivered: 'delivered', error: 'failed' }[String(st || '').toLowerCase()] || 'sent');
    out.records.push(r);
  };

  for (const h of value.history || []) {
    if (h.errors?.length) out.error = h.errors[0];
    if (h.metadata?.progress != null) out.progress = Math.max(out.progress ?? 0, Number(h.metadata.progress) || 0);
    for (const t of h.threads || []) {
      const contact = digits(t.id || t.context?.wa_id);
      for (const msg of t.messages || []) add(msg, contact, digits(msg.from) === business);
    }
  }
  // Photos and files of the last 14 days arrive afterwards, one by one.
  for (const msg of value.message_echoes || []) add(msg, digits(msg.to), true);
  for (const msg of value.messages || []) add(msg, digits(msg.from), false);
  return out;
}

/** Keep one history change. Must run inside the business context. */
async function stageHistory(h) {
  if (h.contacts.length) {
    await pool.query(
      `INSERT INTO coexistence.history_contacts (wa_number, contact_number, name)
       SELECT DISTINCT ON (x.number) $1, x.number, x.name FROM jsonb_to_recordset($2::jsonb) AS x(number text, name text)
       ON CONFLICT (business_id, wa_number, contact_number) DO UPDATE SET name = EXCLUDED.name, updated_at = NOW()`,
      [h.waNumber, JSON.stringify(h.contacts)]);
  }
  if (h.records.length) {
    const rows = [...new Map(h.records.map(r => [r.message_id, r])).values()]
      .map(({ raw_payload, ...r }) => r); // the raw payload is already in webhook_events
    // A repeat delivery changes nothing, except a photo/file replacing its placeholder.
    await pool.query(
      `INSERT INTO coexistence.history_messages
         (message_id, phone_number_id, wa_number, contact_number, to_number, direction, message_type, message_body,
          media_url, media_mime_type, media_filename, status, timestamp)
       SELECT message_id, phone_number_id, wa_number, contact_number, to_number, direction, message_type, message_body,
              media_url, media_mime_type, media_filename, status, timestamp
         FROM jsonb_to_recordset($1::jsonb) AS x(message_id text, phone_number_id text, wa_number text, contact_number text,
              to_number text, direction text, message_type text, message_body text, media_url text, media_mime_type text,
              media_filename text, status text, timestamp timestamptz)
       ON CONFLICT (business_id, message_id) DO UPDATE SET
         message_type = EXCLUDED.message_type, message_body = EXCLUDED.message_body, media_url = EXCLUDED.media_url,
         media_mime_type = EXCLUDED.media_mime_type, media_filename = EXCLUDED.media_filename
       WHERE EXCLUDED.media_url IS NOT NULL AND history_messages.media_url IS NULL`,
      [JSON.stringify(rows)]);
    // The placeholder may already have been added to Chats.
    const media = rows.filter(r => r.media_url);
    if (media.length) {
      const { rows: fixed } = await pool.query(
        `UPDATE coexistence.chat_history c
            SET message_type = x.message_type, message_body = x.message_body, media_url = x.media_url,
                media_mime_type = x.media_mime_type, media_filename = x.media_filename
           FROM jsonb_to_recordset($1::jsonb) AS x(message_id text, message_type text, message_body text, media_url text, media_mime_type text, media_filename text)
          WHERE c.message_id = x.message_id AND c.media_url IS NULL AND c.message_type = 'media_placeholder'
          RETURNING c.message_id`, [JSON.stringify(media)]);
      await queueMedia(fixed.map(r => r.message_id));
    }
  }
  if (h.phoneNumberId && (h.progress != null || h.error)) {
    const declined = Number(h.error?.code) === DECLINED;
    const status = declined ? 'declined' : h.error ? 'failed' : h.progress >= 100 ? 'complete' : 'receiving';
    const message = declined ? 'Chat history sharing was not allowed on the phone.'
      : h.error ? String(h.error.error_data?.details || h.error.message || h.error.title || 'Meta could not send the chats').slice(0, 500) : null;
    // Parts can arrive out of order: progress never goes back, and "complete" stays complete.
    await pool.query(
      `INSERT INTO coexistence.history_syncs (phone_number_id, status, progress, error_message) VALUES ($1,$2,$3,$4)
       ON CONFLICT (business_id, phone_number_id) DO UPDATE SET
         progress = GREATEST(history_syncs.progress, EXCLUDED.progress),
         status = CASE WHEN history_syncs.status = 'complete' AND EXCLUDED.status = 'receiving' THEN 'complete' ELSE EXCLUDED.status END,
         error_message = EXCLUDED.error_message, updated_at = NOW()`,
      [h.phoneNumberId, status, h.progress || 0, message]);
  }
  return h.records.length;
}

async function queueMedia(ids) {
  if (!ids.length) return;
  const { markPending } = require('./mediaDownloader');
  const { enqueueMediaDownload } = require('../queue/mediaQueue');
  for (const id of ids) { await markPending(id); enqueueMediaDownload(id).catch(() => {}); }
}

/** '2026-12-17','2026-12-28' in the business time zone -> [start, end) as Dates. */
function dayRange(from, to, tz) {
  const read = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    const probe = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
    return probe.getUTCMonth() === m[2] - 1 && probe.getUTCDate() === +m[3] ? probe : null;
  };
  const a = read(from); const b = read(to);
  if (!a || !b) throw bad(400, 'Choose a start date and an end date');
  if (a > b) throw bad(400, 'The start date must be before the end date');
  const next = new Date(b.getTime() + 86400000);
  const at = (d) => zonedToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, 0, 0, tz);
  return [at(a), at(next)];
}

/** Chats Meta sent for these dates, newest first. */
async function previewRange({ waNumber, start, end }) {
  const { rows } = await pool.query(
    `SELECT m.contact_number, COALESCE(MAX(c.name), MAX(c.profile_name), MAX(n.name)) AS name,
            COUNT(*)::int AS messages,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM coexistence.chat_history h WHERE h.message_id = m.message_id))::int AS already,
            MAX(m.timestamp) AS last_at
       FROM coexistence.history_messages m
       LEFT JOIN coexistence.contacts c ON c.wa_number = m.wa_number AND c.contact_number = m.contact_number
       LEFT JOIN coexistence.history_contacts n ON n.wa_number = m.wa_number AND n.contact_number = m.contact_number
      WHERE m.wa_number = $1 AND m.timestamp >= $2 AND m.timestamp < $3
      GROUP BY m.contact_number ORDER BY MAX(m.timestamp) DESC`, [waNumber, start, end]);
  return rows;
}

/** Add the chosen dates (and optionally only some chats) to Chats. Safe to repeat. */
async function importRange({ waNumber, start, end, contacts }) {
  const only = Array.isArray(contacts) ? contacts.map(digits).filter(Boolean) : null;
  const client = await pool.connect();
  let added;
  try {
    await client.query('BEGIN');
    ({ rows: added } = await client.query(
      `INSERT INTO coexistence.chat_history
         (message_id, phone_number_id, wa_number, contact_number, to_number, direction, message_type, message_body,
          media_url, media_mime_type, media_filename, status, timestamp)
       SELECT message_id, phone_number_id, wa_number, contact_number, to_number, direction, message_type, message_body,
              media_url, media_mime_type, media_filename, status, timestamp
         FROM coexistence.history_messages
        WHERE wa_number = $1 AND timestamp >= $2 AND timestamp < $3 AND ($4::text[] IS NULL OR contact_number = ANY($4))
       ON CONFLICT (message_id) DO NOTHING
       RETURNING message_id, contact_number, media_url`, [waNumber, start, end, only]));
    await client.query(
      `UPDATE coexistence.history_messages SET imported_at = NOW()
        WHERE wa_number = $1 AND timestamp >= $2 AND timestamp < $3 AND ($4::text[] IS NULL OR contact_number = ANY($4)) AND imported_at IS NULL`,
      [waNumber, start, end, only]);
    await client.query(
      `INSERT INTO coexistence.contacts (wa_number, contact_number, profile_name)
       SELECT n.wa_number, n.contact_number, n.name FROM coexistence.history_contacts n
        WHERE n.wa_number = $1 AND n.contact_number = ANY($2)
       ON CONFLICT (wa_number, contact_number) DO UPDATE SET profile_name = COALESCE(contacts.profile_name, EXCLUDED.profile_name)`,
      [waNumber, [...new Set(added.map(r => r.contact_number))]]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  await queueMedia(added.filter(r => r.media_url).map(r => r.message_id));
  return { added: added.length, chats: new Set(added.map(r => r.contact_number)).size };
}

/** Records for one exported chat. Ids are stable, so importing the same file twice adds nothing. */
function fileRecords(messages, { waNumber, contactNumber, businessSender, start, end }) {
  const seen = new Map();
  const out = [];
  for (const m of messages) {
    const direction = m.sender === businessSender ? 'outgoing' : 'incoming';
    const key = [waNumber, contactNumber, direction, m.timestamp.toISOString(), m.body].join('\n');
    const n = seen.get(key) || 0; // the same text twice in one minute is two messages
    seen.set(key, n + 1);
    if (m.timestamp < start || m.timestamp >= end) continue;
    out.push({
      message_id: `import:${crypto.createHash('sha256').update(`${key}\n${n}`).digest('hex').slice(0, 40)}`,
      direction, body: m.media ? 'Photo or file (not in the exported chat)' : m.body, media: m.media,
      status: direction === 'incoming' ? 'received' : 'sent', ts: m.timestamp.toISOString(),
    });
  }
  return out;
}

async function importFile({ waNumber, phoneNumberId, contactNumber, contactName, records }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Skip messages Rarevo already received live. The file has no message ids (and on Android
    // no seconds), so compare chat, direction, text and minute.
    const { rowCount } = await client.query(
      `INSERT INTO coexistence.chat_history
         (message_id, phone_number_id, wa_number, contact_number, to_number, direction, message_type, message_body, status, timestamp)
       SELECT x.message_id, $2, $1, $3, CASE WHEN x.direction = 'outgoing' THEN $3 ELSE $1 END, x.direction, 'text', x.body, x.status, x.ts
         FROM jsonb_to_recordset($4::jsonb) AS x(message_id text, direction text, body text, media boolean, status text, ts timestamptz)
        WHERE NOT EXISTS (
          SELECT 1 FROM coexistence.chat_history h
           WHERE h.wa_number = $1 AND h.contact_number = $3 AND h.direction = x.direction AND h.message_id NOT LIKE 'import:%'
             AND h.timestamp >= date_trunc('minute', x.ts) - INTERVAL '5 seconds' AND h.timestamp < date_trunc('minute', x.ts) + INTERVAL '65 seconds'
             AND (btrim(h.message_body) = x.body OR (x.media AND h.media_url IS NOT NULL)))
       ON CONFLICT (message_id) DO NOTHING`,
      [waNumber, phoneNumberId, contactNumber, JSON.stringify(records)]);
    if (contactName) {
      await client.query(
        `INSERT INTO coexistence.contacts (wa_number, contact_number, profile_name) VALUES ($1,$2,$3)
         ON CONFLICT (wa_number, contact_number) DO UPDATE SET profile_name = COALESCE(contacts.profile_name, EXCLUDED.profile_name)`,
        [waNumber, contactNumber, String(contactName).slice(0, 200)]);
    }
    await client.query('COMMIT');
    return { added: rowCount, skipped: records.length - rowCount };
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

module.exports = { historyChanges, readHistoryChange, stageHistory, dayRange, previewRange, importRange, fileRecords, importFile, digits, bad };
