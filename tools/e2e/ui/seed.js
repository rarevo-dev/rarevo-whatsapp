const path = require('path'); const B = process.argv[2];
const Module = require('module'); const o = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { try { return o.call(this, r, ...a); } catch (e) { if (!r.startsWith('.') && !r.startsWith('/')) return '/home/claude/harness/stub.js'; throw e; } };
const pool = require(path.join(B, 'src/db.js')); const { runMigrations } = require(path.join(B, 'src/db/migrate.js'));
(async () => {
  await runMigrations(pool);
  const bcrypt = require('bcryptjs'); const pw = await bcrypt.hash('Asha#Pass2026');
  await pool.query(`INSERT INTO coexistence.forgecrm_users (id, username, email, password, role, display_name, last_login_at) VALUES
    (1,'super','super@rarevo.in',$1,'admin','Super Admin',NOW()), (2,'asha@shop-a.in','asha@shop-a.in',$1,'bda_sales','Asha Rao',NOW() - interval '2 hours'),
    (3,'ravi@shared.in','ravi@shared.in',$1,'bda_sales','Ravi Kumar',NOW() - interval '1 day'), (4,'priya@shop-a.in','priya@shop-a.in',$1,'bda_sales','Priya Sharma',NOW() - interval '3 days')
    ON CONFLICT (id) DO NOTHING`, [pw]);
  await pool.query(`SELECT setval('coexistence.forgecrm_users_id_seq', 100)`);
  await pool.query(`INSERT INTO coexistence.businesses (id, name, slug, status) VALUES (1,'Rarevo Bags','rarevo-bags','active'),(2,'Other Shop','other','active')
    ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, slug=EXCLUDED.slug, status=EXCLUDED.status`);
  await pool.query(`SELECT setval('coexistence.businesses_id_seq', 10)`);
  await pool.query(`INSERT INTO coexistence.business_members (business_id, user_id, role, title) VALUES (1,2,'business_admin','Owner'),(1,3,'support_agent',NULL),(2,3,'support_agent',NULL),(1,4,'supervisor','Team lead')`);
  await pool.query(`INSERT INTO coexistence.contacts (business_id, wa_number, contact_number, profile_name, assigned_user_id) VALUES (1,'919','91981','C1',3),(1,'919','91982','C2',3),(1,'919','91983','C3',4)`);
  const { encrypt } = require(path.join(B, 'src/util/crypto.js'));
  await pool.query(`INSERT INTO coexistence.forgecrm_users (id, username, email, password, role, display_name) VALUES (5,'sam@shop-a.in','sam@shop-a.in',$1,'bda_sales','Sam Patel') ON CONFLICT DO NOTHING`, [pw]);
  await pool.query(`INSERT INTO coexistence.business_members (business_id, user_id, role) VALUES (1,5,'sales_agent')`);
  await pool.query(`INSERT INTO coexistence.whatsapp_accounts (business_id, display_name, display_phone_number, phone_number_id, waba_id, access_token_encrypted, is_default, is_active) VALUES (1,'A','919000000001','PA','W',$1,TRUE,TRUE)`, [encrypt('T')]);
  await pool.query(`INSERT INTO coexistence.leads (business_id,name,phone,enquiry_at,status,source,product) VALUES (1,'Kiran (existing)','919876543299','2025-01-20 10:00+05:30','new','Google Ads','Tote')`);
  await pool.end();
})();
