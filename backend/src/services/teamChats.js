// Should automations and AI agents answer in this chat? Not when a person of our team started it, or wrote in it during
// the last days: then the customer is talking to that person. Must run inside a business context.
//   businesses.quiet_in_team_chats   the setting of the business, on by default
//   contacts.automation_mode         'on' or 'off' for one chat, chosen by hand; it wins over the setting
const pool = require('../db');
const { runAsPlatform, getBusinessId } = require('../tenant');

const TALKING_DAYS = 7;
// Written by a person: sent by someone signed in to Rarevo, or from the WhatsApp Business app on the phone.
// What Rarevo sends itself (automations, broadcasts, follow-ups) has a local id or is marked "outbound".
const BY_PERSON = `(h.sent_by_user_id IS NOT NULL OR (h.local_message_id IS NULL AND h.message_id NOT LIKE 'local-%' AND h.raw_payload->>'origin' IS DISTINCT FROM 'outbound'))`;

async function quietSetting(businessId = getBusinessId()) {
  const { rows } = await runAsPlatform(() => pool.query('SELECT quiet_in_team_chats AS quiet FROM coexistence.businesses WHERE id = $1', [businessId]));
  return rows[0] ? rows[0].quiet !== false : true;
}
async function setQuiet(on, businessId = getBusinessId()) {
  await runAsPlatform(() => pool.query('UPDATE coexistence.businesses SET quiet_in_team_chats = $2, updated_at = NOW() WHERE id = $1', [businessId, !!on]));
}

/** @returns { answers, why } — why: 'chat_off' | 'chat_on' | 'team_started' | 'team_talking' | null */
async function automationState(waNumber, contactNumber) {
  const { rows: [c] } = await pool.query('SELECT automation_mode AS mode FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2', [waNumber, contactNumber]);
  if (c?.mode === 'off') return { answers: false, why: 'chat_off' };
  if (c?.mode === 'on') return { answers: true, why: 'chat_on' };
  if (!(await quietSetting())) return { answers: true, why: null };
  const { rows: [r] } = await pool.query(
    `SELECT (SELECT h.direction = 'outgoing' AND ${BY_PERSON} FROM coexistence.chat_history h
              WHERE h.wa_number = $1 AND h.contact_number = $2 AND h.message_type NOT IN ('status','reaction') AND h.template_meta->>'otp' IS NULL
              ORDER BY h.timestamp, h.id LIMIT 1) AS started,
            EXISTS (SELECT 1 FROM coexistence.chat_history h
              WHERE h.wa_number = $1 AND h.contact_number = $2 AND h.direction = 'outgoing' AND h.message_type NOT IN ('status','reaction')
                AND h.timestamp > NOW() - make_interval(days => $3) AND ${BY_PERSON}) AS talking`, [waNumber, contactNumber, TALKING_DAYS]);
  if (r.started) return { answers: false, why: 'team_started' };
  if (r.talking) return { answers: false, why: 'team_talking' };
  return { answers: true, why: null };
}

async function setChatMode(waNumber, contactNumber, mode) {
  await pool.query(
    `INSERT INTO coexistence.contacts (wa_number, contact_number, automation_mode) VALUES ($1,$2,$3)
     ON CONFLICT (wa_number, contact_number) DO UPDATE SET automation_mode = EXCLUDED.automation_mode, updated_at = NOW()`, [waNumber, contactNumber, mode]);
  if (mode === 'off') await require('../engine/automationEngine').stopWaitingFlows(waNumber, contactNumber);
}

/**
 * A person of our team answered: in Rarevo (userId), from the phone app, or outside WhatsApp ("already handled").
 * Everything that says "this customer waits" up to that moment is cleared: a waiting flow, the request to the team with
 * its notifications, and the unread number. `at` is when they answered, so a late copy of an old message clears nothing newer.
 */
async function teamAnswered(waNumber, contactNumber, { userId = null, at = new Date(), handled = false } = {}) {
  await require('../engine/automationEngine').stopWaitingFlows(waNumber, contactNumber);
  await pool.query(
    `INSERT INTO coexistence.conversation_reads (wa_number, contact_number, last_read_at) VALUES ($1,$2,$3)
     ON CONFLICT (wa_number, contact_number) DO UPDATE SET last_read_at = GREATEST(coexistence.conversation_reads.last_read_at, EXCLUDED.last_read_at)`, [waNumber, contactNumber, at]);
  if (handled) {
    await pool.query(
      `INSERT INTO coexistence.contacts (wa_number, contact_number, handled_at) VALUES ($1,$2,$3)
       ON CONFLICT (wa_number, contact_number) DO UPDATE SET handled_at = EXCLUDED.handled_at, updated_at = NOW()`, [waNumber, contactNumber, at]);
  }
  await require('./chatRequests').closeAnswered(waNumber, contactNumber, { userId, at });
}

// Words that end a talk ("ok", "thank you sir"). After our answer they need no reply, so they do not count as waiting.
const ENDS = 'ok+|okay+|okey|k+|thanks?( you)?|thank ?u|thx|tnx|tq|ty|done|noted|got it|sure|fine|great|welcome|good ?night|theek hai|thik hai|👍|🙏|👌|😊|❤️';
const POLITE = `${ENDS}|so much|very much|a lot|sir|ma''?a?m|madam|mam|bro|ji|🏻|🏼|🏽|🏾|🏿`;
/** SQL: is this text only such words? */
const endsTalk = (col) => `(btrim(lower(COALESCE(${col}, ''))) ~ '^(${ENDS})([ .,!]*(${POLITE}))*[ .,!]*$')`;

module.exports = { teamAnswered, endsTalk, automationState, quietSetting, setQuiet, setChatMode, TALKING_DAYS };
