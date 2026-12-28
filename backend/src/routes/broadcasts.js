const express = require('express');
const router = express.Router();
const pool = require('../db');
const { requirePermission, requireAction } = require('../middleware/access');
const { resolveAccount, insertPendingRow } = require('../services/messageSender');
const { enqueueSend } = require('../queue/sendQueue');
const { buildTemplateComponents, resolveTemplateText } = require('../services/templateComponents');

// Load per-recipient context (name + custom_fields + tags) so field-mapped
// template variables (custom_fields.X / category_tag.X) resolve to each
// contact's real value. Keyed by digits-only phone number.
async function loadContactContext(numbers) {
  const map = new Map();
  const list = [...new Set((numbers || []).map(n => String(n).replace(/\D/g, '')).filter(Boolean))];
  if (list.length === 0) return map;
  const { rows } = await pool.query(
    `SELECT regexp_replace(contact_number, '\\D', '', 'g') AS num, COALESCE(NULLIF(name, ''), NULLIF(profile_name, '')) AS name, custom_fields, tags
       FROM coexistence.contacts
      WHERE regexp_replace(contact_number, '\\D', '', 'g') = ANY($1::text[])`,
    [list]
  );
  for (const r of rows) { if (!map.has(r.num)) map.set(r.num, r); }
  return map;
}

async function enqueueBroadcastRecipient({ broadcast, template, account, recipient, broadcastLogId, resolvedMediaId }) {
  const msgType = broadcast.message_type || 'template';

  // ── Template ──────────────────────────────────────────────────────────
  if (msgType === 'template') {
    // resolvedMediaId doubles as the header image for media-header templates.
    const components = buildTemplateComponents({
      template,
      values: broadcast.variable_mapping,
      headerMediaId: resolvedMediaId,
      recipient,
    });
    // Store the RESOLVED body ({{1}} → the recipient's real value) so the Chats
    // view shows the actual message, exactly like WhatsApp — not raw {{1}}.
    const resolvedBody = resolveTemplateText(
      template.body, broadcast.variable_mapping, template.samples, recipient,
    );
    const localId = await insertPendingRow({
      account,
      toNumber: recipient.contact_number,
      messageType: 'template',
      messageBody: resolvedBody || `Template: ${template.name}`,
      templateMeta: {
        header_type: template.header_type || 'NONE',
        header_text: template.header_text || null,
        // Stable pointer to the header image so the Chats bubble renders the
        // real picture instead of a grey "Image header" placeholder.
        header_media_library_id: broadcast.media_library_id || (template && template.header_media_library_id) || null,
        footer: template.footer || null,
        buttons: Array.isArray(template.buttons) ? template.buttons : (template.buttons || []),
      },
    });
    await enqueueSend({
      kind: 'template',
      accountId: account.id,
      to: String(recipient.contact_number).replace(/\D/g, ''),
      localMessageId: localId,
      payload: {
        name: template.name,
        languageCode: template.language || 'en',
        components,
      },
      originRef: broadcastLogId ? { kind: 'broadcast_log', id: broadcastLogId } : undefined,
    });
    return;
  }

  // ── Text ──────────────────────────────────────────────────────────────
  if (msgType === 'text') {
    const body = (broadcast.body || '').replace(/\{\{contact\.name\}\}/g, recipient.name || '').replace(/\{\{contact\.number\}\}/g, recipient.contact_number || '');
    const localId = await insertPendingRow({
      account,
      toNumber: recipient.contact_number,
      messageType: 'text',
      messageBody: body,
    });
    await enqueueSend({
      kind: 'text',
      accountId: account.id,
      to: String(recipient.contact_number).replace(/\D/g, ''),
      localMessageId: localId,
      payload: { body },
      originRef: broadcastLogId ? { kind: 'broadcast_log', id: broadcastLogId } : undefined,
    });
    return;
  }

  // ── Link ──────────────────────────────────────────────────────────────
  if (msgType === 'link') {
    const body = (broadcast.url || '').replace(/\{\{contact\.name\}\}/g, recipient.name || '').replace(/\{\{contact\.number\}\}/g, recipient.contact_number || '');
    const localId = await insertPendingRow({
      account,
      toNumber: recipient.contact_number,
      messageType: 'text',
      messageBody: body,
    });
    await enqueueSend({
      kind: 'text',
      accountId: account.id,
      to: String(recipient.contact_number).replace(/\D/g, ''),
      localMessageId: localId,
      payload: { body, previewUrl: true },
      originRef: broadcastLogId ? { kind: 'broadcast_log', id: broadcastLogId } : undefined,
    });
    return;
  }

  // ── Media (image / video / audio / document) ──────────────────────────
  if (['image', 'video', 'audio', 'document'].includes(msgType)) {
    const caption = (broadcast.caption || '')
      .replace(/\{\{contact\.name\}\}/g, recipient.name || '')
      .replace(/\{\{contact\.number\}\}/g, recipient.contact_number || '');
    const localId = await insertPendingRow({
      account,
      toNumber: recipient.contact_number,
      messageType: msgType,
      messageBody: caption || `${msgType} message`,
    });
    await enqueueSend({
      kind: 'media',
      accountId: account.id,
      to: String(recipient.contact_number).replace(/\D/g, ''),
      localMessageId: localId,
      payload: {
        type: msgType,
        mediaId: resolvedMediaId || null,
        link: resolvedMediaId ? null : (broadcast.url || null),
        caption: caption || undefined,
      },
      originRef: broadcastLogId ? { kind: 'broadcast_log', id: broadcastLogId } : undefined,
    });
    return;
  }

  throw new Error(`Unsupported broadcast message_type: ${msgType}`);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function getBroadcastWithLogs(id) {
  const { rows: bRows } = await pool.query(
    `SELECT b.*, t.name AS template_name, t.category AS template_category,
            t.language AS template_language, t.header_type, t.header_text,
            t.media_handle, t.body AS template_body, t.footer AS template_footer,
            t.buttons AS template_buttons, t.samples AS template_samples,
            t.security_recommendation, t.code_expiry_minutes
     FROM coexistence.broadcasts b
     LEFT JOIN coexistence.message_templates t ON t.id = b.template_id
     WHERE b.id = $1`,
    [id]
  );
  if (bRows.length === 0) return null;

  // Aggregate BROADCAST logs into a single summary entry;
  // keep TEST logs as individual rows.
  const { rows: broadcastAgg } = await pool.query(
    `SELECT
       COUNT(*)::int AS recipient_count,
       MAX(sent_at) AS sent_at,
       CASE
         WHEN COUNT(*) FILTER (WHERE status = 'PENDING') > 0 THEN 'PENDING'
         WHEN COUNT(*) FILTER (WHERE status = 'failed') > 0
          AND COUNT(*) FILTER (WHERE status IN ('sent','delivered','read')) = 0 THEN 'failed'
         WHEN COUNT(*) FILTER (WHERE status = 'failed') > 0 THEN 'sent'
         WHEN COUNT(*) FILTER (WHERE status IN ('sent','delivered','read')) > 0 THEN 'sent'
         ELSE MAX(status)
       END AS status,
       ARRAY_AGG(DISTINCT error_message) FILTER (WHERE error_message IS NOT NULL) AS errors,
       COUNT(*) FILTER (WHERE upper(status) = 'FAILED')::int AS failed_count
     FROM coexistence.broadcast_logs
     WHERE broadcast_id = $1 AND action = 'BROADCAST' AND retried_at IS NULL`,
    [id]
  );

  const { rows: testLogs } = await pool.query(
    `SELECT id, action, sent_to, status, sent_at, wa_message_id, error_message
     FROM coexistence.broadcast_logs
     WHERE broadcast_id = $1 AND action = 'TEST'
     ORDER BY sent_at DESC`,
    [id]
  );

  // Cumulative funnel: a message that was read passed through delivered & sent
  // first. Counting only the *current* status (exclusive buckets) makes a fully
  // delivered broadcast look like "0 sent / 0 delivered / 2 read" — which is
  // semantically correct but confusing in a Delivery Summary. Users expect:
  //   sent      = ever-sent (sent OR delivered OR read)
  //   delivered = ever-delivered (delivered OR read)
  //   read      = read (terminal)
  const { rows: rollup } = await pool.query(
    `SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE bl.status = 'PENDING')::int AS pending,
        COUNT(*) FILTER (WHERE upper(bl.status) = 'FAILED')::int AS failed,
        COUNT(*) FILTER (WHERE ch.status IN ('sent','delivered','read'))::int AS sent,
        COUNT(*) FILTER (WHERE ch.status IN ('delivered','read'))::int AS delivered,
        COUNT(*) FILTER (WHERE ch.status = 'read')::int AS read
       FROM coexistence.broadcast_logs bl
       LEFT JOIN coexistence.chat_history ch ON ch.message_id = bl.wa_message_id
      WHERE bl.broadcast_id = $1 AND bl.action = 'BROADCAST' AND bl.retried_at IS NULL`,
    [id]
  );

  // Normalise aggregated BROADCAST row to match the log shape the frontend expects
  const logs = [];
  if (broadcastAgg[0]?.recipient_count > 0) {
    logs.push({
      id: `broadcast-${id}`,
      action: 'BROADCAST',
      sent_to: `${broadcastAgg[0].recipient_count} contact${broadcastAgg[0].recipient_count !== 1 ? 's' : ''}`,
      status: broadcastAgg[0].status,
      sent_at: broadcastAgg[0].sent_at,
      wa_message_id: null,
      error_message: broadcastAgg[0].errors?.length ? broadcastAgg[0].errors.join('; ') : null,
      _recipientCount: broadcastAgg[0].recipient_count,
    });
  }
  logs.push(...testLogs);
  logs.sort((a, b) => new Date(b.sent_at || 0) - new Date(a.sent_at || 0));

  return { ...bRows[0], logs, statusRollup: rollup[0] || {} };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /broadcasts — list all with template name and live status rollup
router.get('/broadcasts', requireAction('campaigns.view'), async (req, res) => {
  try {
    const { status } = req.query;

    const { rows } = await pool.query(
      `WITH base AS (
         SELECT b.*, t.name AS template_name,
                (SELECT COUNT(*) FROM coexistence.broadcast_logs WHERE broadcast_id = b.id) AS log_count,
                (SELECT MAX(sent_at) FROM coexistence.broadcast_logs WHERE broadcast_id = b.id) AS last_activity,
                (
                  SELECT
                    CASE
                      WHEN b.status = 'DRAFT' THEN 'DRAFT'
                      WHEN b.status = 'SENDING' THEN 'SENDING'
                      WHEN COUNT(*) FILTER (WHERE bl.status = 'PENDING') > 0 THEN 'SENDING'
                      WHEN COUNT(*) FILTER (WHERE bl.status = 'failed') > 0
                       AND COUNT(*) FILTER (WHERE bl.status IN ('sent','delivered','read')) = 0 THEN 'FAILED'
                      WHEN COUNT(*) FILTER (WHERE bl.status = 'failed') > 0 THEN 'PARTIAL'
                      WHEN COUNT(*) FILTER (WHERE bl.status IN ('sent','delivered','read')) > 0 THEN 'SENT'
                      ELSE b.status
                    END
                  FROM coexistence.broadcast_logs bl
                  WHERE bl.broadcast_id = b.id AND bl.action = 'BROADCAST'
                ) AS display_status
         FROM coexistence.broadcasts b
         LEFT JOIN coexistence.message_templates t ON t.id = b.template_id
       )
       SELECT * FROM base
       ${status && status !== 'all' ? 'WHERE display_status = $1' : ''}
       ORDER BY created_at DESC`,
      status && status !== 'all' ? [status] : []
    );
    // Map display_status over status for the frontend
    res.json(rows.map(r => ({ ...r, status: r.display_status || r.status })));
  } catch (err) {
    console.error('[broadcasts] /broadcasts error:', err.message);
    res.status(500).json({ error: 'Failed to fetch broadcasts' });
  }
});

// GET /broadcasts/:id — single broadcast with template and logs
router.get('/broadcasts/:id', requireAction('campaigns.view'), async (req, res) => {
  try {
    const data = await getBroadcastWithLogs(req.params.id);
    if (!data) return res.status(404).json({ error: 'Broadcast not found' });
    res.json(data);
  } catch (err) {
    console.error('[broadcasts] /broadcasts/:id error:', err.message);
    res.status(500).json({ error: 'Failed to fetch broadcast' });
  }
});

// POST /broadcasts — create broadcast + optional log entry
router.post('/broadcasts', requireAction(['campaigns.create', 'campaigns.send']), async (req, res) => {
  try {
    const {
      from_number, recipient_numbers, template_id, status, test_number,
      name, variable_mapping, message_type, body, url, media_library_id, caption,
    } = req.body;

    if (!from_number || !recipient_numbers) {
      return res.status(400).json({ error: 'from_number and recipient_numbers required' });
    }
    if (!Array.isArray(recipient_numbers) || recipient_numbers.length === 0) {
      return res.status(400).json({ error: 'recipient_numbers must be a non-empty array' });
    }
    if (recipient_numbers.length > 5000) {
      return res.status(400).json({ error: 'Too many recipients (max 5000 per broadcast)' });
    }

    const msgType = message_type || 'template';
    if (msgType === 'template' && !template_id) {
      return res.status(400).json({ error: 'template_id required for template broadcasts' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const { rows } = await client.query(
        `INSERT INTO coexistence.broadcasts
         (from_number, recipient_numbers, template_id, status, test_number, name,
          variable_mapping, message_type, body, url, media_library_id, caption, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
         RETURNING *`,
        [
          from_number,
          JSON.stringify(recipient_numbers || []),
          template_id || null,
          'DRAFT', // becomes SENDING / SENT only by really sending it
          test_number || null,
          name || null,
          JSON.stringify(variable_mapping || {}),
          msgType,
          body || null,
          url || null,
          media_library_id || null,
          caption || null,
        ]
      );
      const broadcast = rows[0];

      if (test_number) {
        await client.query(
          `INSERT INTO coexistence.broadcast_logs (broadcast_id, action, sent_to, status)
           VALUES ($1, $2, $3, $4)`,
          [broadcast.id, 'TEST', test_number, 'PENDING']
        );
      }

      await client.query('COMMIT');
      res.status(201).json(broadcast);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('[broadcasts] POST /broadcasts error:', err.message);
    res.status(500).json({ error: 'Failed to create broadcast' });
  }
});

// PUT /broadcasts/:id — update (only if DRAFT)
router.put('/broadcasts/:id', requireAction(['campaigns.create', 'campaigns.send']), async (req, res) => {
  try {
    const { rows: existing } = await pool.query(
      'SELECT status FROM coexistence.broadcasts WHERE id = $1', [req.params.id]
    );
    if (existing.length === 0) return res.status(404).json({ error: 'Broadcast not found' });
    if (existing[0].status !== 'DRAFT') {
      return res.status(403).json({ error: 'Only DRAFT broadcasts can be edited' });
    }

    const {
      from_number, recipient_numbers, template_id, test_number, name,
      variable_mapping, message_type, body, url, media_library_id, caption,
    } = req.body;

    const { rows } = await pool.query(
      `UPDATE coexistence.broadcasts SET
        from_number = COALESCE($1, from_number),
        recipient_numbers = COALESCE($2, recipient_numbers),
        template_id = COALESCE($3, template_id),
        test_number = COALESCE($4, test_number),
        name = COALESCE($5, name),
        variable_mapping = COALESCE($6, variable_mapping),
        message_type = COALESCE($7, message_type),
        body = COALESCE($8, body),
        url = COALESCE($9, url),
        media_library_id = COALESCE($10, media_library_id),
        caption = COALESCE($11, caption),
        updated_at = NOW()
       WHERE id = $12
       RETURNING *`,
      [
        from_number || null,
        recipient_numbers ? JSON.stringify(recipient_numbers) : null,
        template_id || null,
        test_number || null,
        name || null,
        variable_mapping ? JSON.stringify(variable_mapping) : null,
        message_type || null,
        body || null,
        url || null,
        media_library_id || null,
        caption || null,
        req.params.id,
      ]
    );
    res.json(rows[0]);
  } catch (err) {
    console.error('[broadcasts] PUT /broadcasts/:id error:', err.message);
    res.status(500).json({ error: 'Failed to update broadcast' });
  }
});

// DELETE /broadcasts/:id
router.delete('/broadcasts/:id', requireAction(['campaigns.create', 'campaigns.send']), async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      'DELETE FROM coexistence.broadcasts WHERE id = $1', [req.params.id]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Broadcast not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[broadcasts] DELETE /broadcasts/:id error:', err.message);
    res.status(500).json({ error: 'Failed to delete broadcast' });
  }
});

// POST /broadcasts/:id/send — real Meta send, one job per recipient via BullMQ
const sendBroadcast = (retryFailed) => async (req, res) => {
  try {
    const { rows: bRows } = await pool.query(
      `SELECT b.*, t.id AS t_id, t.name AS t_name, t.language AS t_language, t.body AS t_body,
              t.header_type AS t_header_type, t.header_text AS t_header_text, t.footer AS t_footer, t.buttons AS t_buttons, t.samples AS t_samples,
              t.header_media_library_id AS t_header_media_library_id, t.status AS t_status
         FROM coexistence.broadcasts b
         LEFT JOIN coexistence.message_templates t ON t.id = b.template_id
        WHERE b.id = $1`,
      [req.params.id]
    );
    if (bRows.length === 0) return res.status(404).json({ error: 'Broadcast not found' });
    const broadcast = bRows[0];
    // "Repeat broadcast" sends a finished one again on purpose; a plain second Send never does.
    const repeat = !retryFailed && req.body?.repeat === true && broadcast.status === 'SENT';
    if (!retryFailed && !repeat && ['SENDING', 'SENT'].includes(broadcast.status)) return res.status(409).json({ error: 'This broadcast was already sent.' });
    if (broadcast.message_type === 'template' && broadcast.t_status !== 'APPROVED') return res.status(400).json({ error: 'Meta has not approved this template yet, so it cannot be sent.' });
    const template = broadcast.message_type === 'template'
      ? { id: broadcast.t_id, name: broadcast.t_name, language: broadcast.t_language, body: broadcast.t_body,
          header_type: broadcast.t_header_type, header_text: broadcast.t_header_text, footer: broadcast.t_footer, buttons: broadcast.t_buttons, samples: broadcast.t_samples,
          header_media_library_id: broadcast.t_header_media_library_id }
      : null;

    const { account, error } = await resolveAccount({ fromPhoneNumber: broadcast.from_number });
    if (error) return res.status(400).json({ error });
    // Meta would refuse every message, so do not start.
    const blocked = await require('../services/metaStatus').blockedReason(account.id);
    if (blocked) return res.status(409).json({ error: `Not sent: Meta is blocking broadcasts. ${blocked}`, code: 'META_BLOCKED' });

    let recipients = Array.isArray(broadcast.recipient_numbers) ? broadcast.recipient_numbers : [];
    if (recipients.length === 0) return res.status(400).json({ error: 'No recipients selected' });
    // Retry: only people whose latest attempt failed and who can still be messaged. Customers who
    // opted out, or whom Meta reported as unreachable / stopped marketing, are not sent to again.
    let retryRows = [];
    if (retryFailed) {
      const { rows } = await pool.query(
        `SELECT DISTINCT ON (l.sent_to) l.id, l.sent_to, l.status, l.error_message
           FROM coexistence.broadcast_logs l WHERE l.broadcast_id = $1 AND l.action = 'BROADCAST' AND l.retried_at IS NULL
          ORDER BY l.sent_to, l.id DESC`, [req.params.id]);
      const PERMANENT = /\b(131050|131026|131049)\b|opted out|stopped marketing/i;
      const { rows: opted } = await pool.query(`SELECT contact_number FROM coexistence.contacts WHERE opted_out`);
      const optedSet = new Set(opted.map(r => r.contact_number));
      retryRows = rows.filter(r => /^failed$/i.test(r.status) && !PERMANENT.test(r.error_message || '') && !optedSet.has(r.sent_to));
      const skipped = rows.filter(r => /^failed$/i.test(r.status)).length - retryRows.length;
      if (!retryRows.length) return res.status(400).json({ error: skipped ? `Nothing to retry: ${skipped} failed number(s) cannot be messaged again (opted out or unreachable).` : 'No failed messages to retry' });
      const want = new Set(retryRows.map(r => r.sent_to));
      recipients = recipients.filter(r => want.has(String(typeof r === 'string' ? r : r.contact_number)));
      for (const r of retryRows) if (!recipients.some(x => String(typeof x === 'string' ? x : x.contact_number) === r.sent_to)) recipients.push(r.sent_to);
      req.__retrySkipped = skipped;
    }

    // Never message anyone who opted out (also after the list was made), and nobody twice.
    {
      const num = (r) => String(typeof r === 'string' ? r : r.contact_number || '').replace(/\D/g, '');
      const { rows: out } = await pool.query(`SELECT regexp_replace(contact_number, '\\D', '', 'g') AS n FROM coexistence.contacts WHERE opted_out`);
      const seen = new Set(out.map(r => r.n));
      recipients = recipients.filter(r => { const n = num(r); if (!n || seen.has(n)) return false; seen.add(n); return true; });
      if (!recipients.length) return res.status(400).json({ error: 'Everyone in this list has opted out' });
    }

    // For template broadcasts, preload each recipient's contact context so
    // field-mapped variables (name / custom_fields / category_tag) resolve to
    // real per-contact values.
    const contactCtx = broadcast.message_type === 'template'
      ? await loadContactContext(recipients.map(r => (typeof r === 'string' ? r : r.contact_number)))
      : new Map();

    // Resolve media once for media-type broadcasts
    let resolvedMediaId = null;
    // Resolve the media id for media-type broadcasts AND for template broadcasts
    // whose template has a media header (IMAGE/VIDEO/DOCUMENT) — both pull from
    // broadcast.media_library_id.
    const _tplHt = template ? String(template.header_type || '').toUpperCase() : '';
    const _needsHeaderMedia = broadcast.message_type === 'template' && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(_tplHt);
    // A media-header template carries its own image in header_media_library_id.
    // Fall back to it when the broadcast has no explicitly-attached media, so a
    // template broadcast resolves the header exactly like a template test-send
    // instead of failing at Meta with #131008 (missing required header param).
    const mediaSourceId = broadcast.media_library_id
      || (_needsHeaderMedia && template ? template.header_media_library_id : null);
    if ((['image', 'video', 'audio', 'document'].includes(broadcast.message_type) || _needsHeaderMedia) && mediaSourceId) {
      const { syncMediaToAccount } = require('./mediaLibrary');
      const { rows: mRows } = await pool.query(
        `SELECT * FROM coexistence.media_library WHERE id = $1 AND deleted_at IS NULL`,
        [mediaSourceId]
      );
      if (mRows.length) {
        const media = mRows[0];
        const { rows: sRows } = await pool.query(
          `SELECT * FROM coexistence.media_meta_sync WHERE media_id = $1 AND account_id = $2`,
          [media.id, account.id]
        );
        let sync = sRows[0];
        const needsSync = !sync || sync.status !== 'synced' || !sync.meta_media_id || (sync.expires_at && new Date(sync.expires_at) <= new Date());
        if (needsSync) {
          sync = await syncMediaToAccount(media.id, account.id);
          sync = {
            meta_media_id: sync.metaMediaId,
            expires_at: sync.expiresAt,
            status: sync.status,
          };
        }
        resolvedMediaId = sync.meta_media_id;
      }
    }

    // Only one click (or one person) can start it: a second Send must not message everyone again.
    const { rowCount: mine } = await pool.query(
      `UPDATE coexistence.broadcasts SET status = 'SENDING', updated_at = NOW() WHERE id = $1 AND ($2 OR status NOT IN ('SENDING','SENT') OR ($3 AND status = 'SENT'))`,
      [req.params.id, retryFailed, repeat]
    );
    if (!mine) return res.status(409).json({ error: 'This broadcast was already sent.' });

    let enqueued = 0;
    for (const r of recipients) {
      const base = typeof r === 'string' ? { contact_number: r, name: '' } : r;
      const ctx = contactCtx.get(String(base.contact_number || '').replace(/\D/g, '')) || {};
      const recipient = {
        ...base,
        // Meta refuses an empty value, and line breaks inside one.
        name: String(base.name || ctx.name || '').replace(/\s+/g, ' ').trim() || 'there',
        custom_fields: ctx.custom_fields || base.custom_fields || {},
        tags: Array.isArray(ctx.tags) ? ctx.tags : (Array.isArray(base.tags) ? base.tags : []),
      };
      const prev = retryFailed ? retryRows.find(x => x.sent_to === String(recipient.contact_number)) : null;
      const { rows: logRows } = await pool.query(
        `INSERT INTO coexistence.broadcast_logs (broadcast_id, action, sent_to, status, retry_of)
         VALUES ($1, 'BROADCAST', $2, 'PENDING', $3) RETURNING id`,
        [req.params.id, recipient.contact_number, prev ? prev.id : null]
      );
      if (prev) await pool.query(`UPDATE coexistence.broadcast_logs SET retried_at = NOW() WHERE id = $1`, [prev.id]);
      try {
        await enqueueBroadcastRecipient({
          broadcast, template, account, recipient, broadcastLogId: logRows[0].id, resolvedMediaId,
        });
        enqueued++;
      } catch (jobErr) {
        await pool.query(
          `UPDATE coexistence.broadcast_logs SET status='failed', error_message=$1 WHERE id=$2`,
          [jobErr.message.slice(0, 500), logRows[0].id]
        );
      }
    }

    await pool.query(
      `UPDATE coexistence.broadcasts SET status = 'SENT', updated_at = NOW() WHERE id = $1`,
      [req.params.id]
    );

    const data = await getBroadcastWithLogs(req.params.id);
    res.json({ ...data, enqueued, ...(retryFailed ? { retried: enqueued, skipped: req.__retrySkipped || 0 } : {}) });
  } catch (err) {
    console.error('[broadcasts] POST /broadcasts/:id/send error:', err.message);
    res.status(500).json({ error: retryFailed ? 'Failed to retry the broadcast' : 'Failed to send broadcast' });
  }
};
router.post('/broadcasts/:id/send', requireAction('campaigns.send'), sendBroadcast(false));
// POST /broadcasts/:id/retry-failed — re-send only the failed messages (keeps the old rows as history)
router.post('/broadcasts/:id/retry-failed', requireAction('campaigns.send'), sendBroadcast(true));

// POST /broadcasts/:id/test — real Meta send to a single test number
router.post('/broadcasts/:id/test', requireAction(['campaigns.create', 'campaigns.send']), async (req, res) => {
  try {
    const { test_number } = req.body;
    if (!test_number) return res.status(400).json({ error: 'test_number required' });

    const { rows: bRows } = await pool.query(
      `SELECT b.*, t.id AS t_id, t.name AS t_name, t.language AS t_language, t.body AS t_body,
              t.header_type AS t_header_type, t.header_text AS t_header_text, t.footer AS t_footer, t.buttons AS t_buttons, t.samples AS t_samples,
              t.header_media_library_id AS t_header_media_library_id
         FROM coexistence.broadcasts b
         LEFT JOIN coexistence.message_templates t ON t.id = b.template_id
        WHERE b.id = $1`,
      [req.params.id]
    );
    if (bRows.length === 0) return res.status(404).json({ error: 'Broadcast not found' });
    const broadcast = bRows[0];
    const template = broadcast.message_type === 'template'
      ? { id: broadcast.t_id, name: broadcast.t_name, language: broadcast.t_language, body: broadcast.t_body,
          header_type: broadcast.t_header_type, header_text: broadcast.t_header_text, footer: broadcast.t_footer, buttons: broadcast.t_buttons, samples: broadcast.t_samples,
          header_media_library_id: broadcast.t_header_media_library_id }
      : null;

    const { account, error } = await resolveAccount({ fromPhoneNumber: broadcast.from_number });
    if (error) return res.status(400).json({ error });

    // Resolve media once for media-type broadcasts
    let resolvedMediaId = null;
    // Resolve the media id for media-type broadcasts AND for template broadcasts
    // whose template has a media header (IMAGE/VIDEO/DOCUMENT) — both pull from
    // broadcast.media_library_id.
    const _tplHt = template ? String(template.header_type || '').toUpperCase() : '';
    const _needsHeaderMedia = broadcast.message_type === 'template' && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(_tplHt);
    // A media-header template carries its own image in header_media_library_id.
    // Fall back to it when the broadcast has no explicitly-attached media, so a
    // template broadcast resolves the header exactly like a template test-send
    // instead of failing at Meta with #131008 (missing required header param).
    const mediaSourceId = broadcast.media_library_id
      || (_needsHeaderMedia && template ? template.header_media_library_id : null);
    if ((['image', 'video', 'audio', 'document'].includes(broadcast.message_type) || _needsHeaderMedia) && mediaSourceId) {
      const { syncMediaToAccount } = require('./mediaLibrary');
      const { rows: mRows } = await pool.query(
        `SELECT * FROM coexistence.media_library WHERE id = $1 AND deleted_at IS NULL`,
        [mediaSourceId]
      );
      if (mRows.length) {
        const media = mRows[0];
        const { rows: sRows } = await pool.query(
          `SELECT * FROM coexistence.media_meta_sync WHERE media_id = $1 AND account_id = $2`,
          [media.id, account.id]
        );
        let sync = sRows[0];
        const needsSync = !sync || sync.status !== 'synced' || !sync.meta_media_id || (sync.expires_at && new Date(sync.expires_at) <= new Date());
        if (needsSync) {
          sync = await syncMediaToAccount(media.id, account.id);
          sync = {
            meta_media_id: sync.metaMediaId,
            expires_at: sync.expiresAt,
            status: sync.status,
          };
        }
        resolvedMediaId = sync.meta_media_id;
      }
    }

    const { rows: logRows } = await pool.query(
      `INSERT INTO coexistence.broadcast_logs (broadcast_id, action, sent_to, status)
       VALUES ($1, 'TEST', $2, 'PENDING') RETURNING id`,
      [req.params.id, test_number]
    );

    await enqueueBroadcastRecipient({
      broadcast, template, account,
      recipient: { contact_number: test_number, name: 'Test' },
      broadcastLogId: logRows[0].id,
      resolvedMediaId,
    });

    await pool.query(
      `UPDATE coexistence.broadcasts SET test_number = $1, updated_at = NOW() WHERE id = $2`,
      [test_number, req.params.id]
    );

    const data = await getBroadcastWithLogs(req.params.id);
    res.json(data);
  } catch (err) {
    console.error('[broadcasts] POST /broadcasts/:id/test error:', err.message);
    res.status(500).json({ error: 'Failed to send test' });
  }
});

// ── Scheduling + category audiences ─────────────────────────────────────────
const digitsOnly = (v) => String(v || '').replace(/\D/g, '');
const cleanTagIds = (v) => (Array.isArray(v) ? v : []).map(String).filter(x => /^[\w-]{1,64}$/.test(x)).slice(0, 50);

// Customers on this WhatsApp number who are in any of these categories (and did not opt out).
async function categoryAudience(fromNumber, tagIds) {
  const ids = cleanTagIds(tagIds);
  if (!ids.length) return [];
  const { rows } = await pool.query(
    `SELECT c.contact_number FROM coexistence.contacts c
      WHERE c.wa_number = $1 AND c.opted_out IS NOT TRUE
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(c.tags, '[]'::jsonb)) t WHERE t->>'id' = ANY($2::text[]))
      ORDER BY c.contact_number`, [digitsOnly(fromNumber), ids]);
  return rows.map(r => r.contact_number);
}

// GET /category-audience?fromNumber=&tagIds=a,b → how many customers a category broadcast reaches now.
router.get('/category-audience', requireAction(['campaigns.view', 'campaigns.create']), async (req, res) => {
  try {
    const list = await categoryAudience(req.query.fromNumber, String(req.query.tagIds || '').split(','));
    res.json({ count: list.length });
  } catch (err) {
    console.error('[broadcasts] category-audience error:', err.message);
    res.status(500).json({ error: 'Failed to count the audience' });
  }
});

// POST /broadcasts/:id/schedule { scheduledAt, audienceTagIds? } — send later. With categories,
// the people are picked again at send time (anyone who joined the category since is included).
router.post('/broadcasts/:id/schedule', requireAction('campaigns.send'), async (req, res) => {
  try {
    const when = new Date(req.body?.scheduledAt);
    if (Number.isNaN(when.getTime())) return res.status(400).json({ error: 'Pick a date and time' });
    if (when.getTime() < Date.now() + 60 * 1000) return res.status(400).json({ error: 'Pick a time at least 1 minute from now' });
    if (when.getTime() > Date.now() + 180 * 86400000) return res.status(400).json({ error: 'You can schedule up to 180 days ahead' });
    const tagIds = cleanTagIds(req.body?.audienceTagIds);
    const { rows } = await pool.query(
      `UPDATE coexistence.broadcasts SET status = 'SCHEDULED', scheduled_at = $2, audience_tag_ids = $3, schedule_error = NULL, updated_at = NOW()
        WHERE id = $1 AND status IN ('DRAFT', 'SCHEDULED') RETURNING *`,
      [req.params.id, when.toISOString(), tagIds.length ? JSON.stringify(tagIds) : null]);
    if (!rows[0]) return res.status(409).json({ error: 'Only a draft broadcast can be scheduled' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[broadcasts] schedule error:', err.message);
    res.status(500).json({ error: 'Failed to schedule the broadcast' });
  }
});

// POST /broadcasts/:id/unschedule — back to draft.
router.post('/broadcasts/:id/unschedule', requireAction('campaigns.send'), async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE coexistence.broadcasts SET status = 'DRAFT', scheduled_at = NULL, updated_at = NOW()
        WHERE id = $1 AND status = 'SCHEDULED' RETURNING *`, [req.params.id]);
    if (!rows[0]) return res.status(409).json({ error: 'This broadcast is not scheduled' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[broadcasts] unschedule error:', err.message);
    res.status(500).json({ error: 'Failed to cancel the schedule' });
  }
});

// Scheduler (every minute, inside a business): send broadcasts whose time has come.
async function runDueScheduled() {
  const { rows } = await pool.query(
    `UPDATE coexistence.broadcasts SET status = 'DRAFT', updated_at = NOW()
      WHERE id IN (SELECT id FROM coexistence.broadcasts WHERE status = 'SCHEDULED' AND scheduled_at <= NOW()
                    ORDER BY scheduled_at LIMIT 5 FOR UPDATE SKIP LOCKED)
      RETURNING *`);
  let sent = 0;
  for (const b of rows) {
    const fail = async (msg) => {
      await pool.query(`UPDATE coexistence.broadcasts SET status = 'FAILED', schedule_error = $2, updated_at = NOW() WHERE id = $1`, [b.id, String(msg).slice(0, 500)]);
      try { require('../services/errorLog').logError({ businessId: require('../tenant').getBusinessId(), source: 'scheduler', message: `Scheduled broadcast #${b.id} failed: ${msg}` }); } catch { /* best-effort */ }
    };
    try {
      if (Array.isArray(b.audience_tag_ids) && b.audience_tag_ids.length) {
        const people = await categoryAudience(b.from_number, b.audience_tag_ids);
        if (!people.length) { await fail('Nobody is in the chosen categories'); continue; }
        await pool.query(`UPDATE coexistence.broadcasts SET recipient_numbers = $2 WHERE id = $1`, [b.id, JSON.stringify(people)]);
      }
      let status = 200; let body = null;
      const fakeRes = { status(c) { status = c; return this; }, json(x) { body = x; return this; } };
      await sendBroadcast(false)({ params: { id: String(b.id) }, body: {}, user: null }, fakeRes);
      if (status >= 400) await fail((body && body.error) || `Send failed (${status})`);
      else sent++;
    } catch (e) { await fail(e.message); }
  }
  return sent;
}

module.exports = { router, runDueScheduled, categoryAudience };
