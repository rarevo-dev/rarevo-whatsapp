// Leads from Meta ads: which ad, which category, and the lead's source.
const pool = require('../db');
const { applyTag } = require('./contactTags');

/**
 * The category (tag) of an ad. A person's choice always wins. A new ad is sorted by the words in its
 * own headline and text, using the tags marked "auto-set" and their keywords (Settings → Tags).
 */
async function categoryForAd(adId, { headline, body } = {}) {
  const { rows } = await pool.query(
    `SELECT a.tag_id, t.id, t.name, t.color, t.category_id FROM coexistence.ad_categories a LEFT JOIN coexistence.tags t ON t.id = a.tag_id WHERE a.ad_id = $1`, [adId]);
  if (rows[0]) return rows[0].id ? rows[0] : null;
  const words = [headline, body].filter(Boolean);
  if (!words.length) return null;
  const { rows: tags } = await pool.query(
    `SELECT t.id, t.name, t.color, t.category_id, t.keywords, c.name AS category_name
       FROM coexistence.tags t LEFT JOIN coexistence.categories c ON c.id = t.category_id WHERE t.auto_apply = TRUE`);
  const best = require('../routes/categories').suggestTags(tags, words, []);
  // Two categories equally likely: leave it for a person instead of guessing.
  if (!best[0] || (best[1] && best[1].score === best[0].score)) return null;
  await pool.query(`INSERT INTO coexistence.ad_categories (ad_id, tag_id, auto) VALUES ($1, $2, TRUE) ON CONFLICT (business_id, ad_id) DO NOTHING`, [adId, best[0].id]);
  return best[0];
}

/** A message came from an ad: give the customer the ad's category and mark the lead's source. */
async function onAdMessage(record) {
  const adId = record.referral?.source_id ? String(record.referral.source_id) : null;
  if (adId) {
    const tag = await categoryForAd(adId, record.referral);
    if (tag) await applyTag(pool, record.wa_number, record.contact_number, tag);
  }
  await pool.query(
    `UPDATE coexistence.leads SET source = 'Meta ads', updated_at = NOW()
      WHERE phone = $1 AND source = 'WhatsApp' AND COALESCE(enquiry_at, created_at) > NOW() - INTERVAL '1 day'`, [record.contact_number]);
}

/** Sort every ad that has no category yet, and tag the people who came from it. */
async function sortAds() {
  const { rows: ads } = await pool.query(
    `SELECT r.source_id AS id, MAX(r.headline) AS headline, MAX(r.body) AS body FROM coexistence.ad_referrals r
      WHERE r.source_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM coexistence.ad_categories a WHERE a.ad_id = r.source_id) GROUP BY 1 LIMIT 200`);
  let sorted = 0; let people = 0;
  for (const ad of ads) {
    const tag = await categoryForAd(ad.id, ad);
    if (!tag) continue;
    sorted++;
    const { rows } = await pool.query('SELECT DISTINCT wa_number, contact_number FROM coexistence.ad_referrals WHERE source_id = $1', [ad.id]);
    for (const p of rows) if ((await applyTag(pool, p.wa_number, p.contact_number, tag)).changed) people++;
  }
  return { checked: ads.length, sorted, people };
}

module.exports = { categoryForAd, onAdMessage, sortAds };
