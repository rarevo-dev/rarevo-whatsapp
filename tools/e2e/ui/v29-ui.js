const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const acts = require('./acts.json');
const out = []; const ok = (n, c, d = '') => out.push(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`);
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' });
  const errs = [];
  const mk = async (user, actions, w = 1400) => { const ctx = await b.newContext({ viewport: { width: w, height: 950 } });
    await ctx.addInitScript((u) => { window.__TEST_USER = u; localStorage.setItem('forgechat.businessId', '1'); }, { user, actions });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|Failed to load resource/.test(m.text())) errs.push(m.text()); }); return p; };
  const A = await mk({ id: 2, role: 'bda_sales' }, acts.ba);
  // Bell
  await A.goto('http://localhost:5181/#bell'); await A.reload(); await A.waitForTimeout(900);
  const badge = await A.locator('[data-unread]').textContent().catch(() => '');
  ok('Bell shows unread count', Number(badge) >= 1, badge);
  await A.click('button[aria-label^="Notifications"]'); await A.waitForTimeout(600);
  const list = await A.locator('[data-notification]').count();
  ok('Bell opens the list with notifications and e-mail setting', list >= 3 && (await A.locator('input[aria-label="E-mail me notifications"]').count()) === 1, String(list));
  await A.screenshot({ path: 'out/n1-bell.png' });
  const firstTitle = await A.locator('[data-notification]').first().textContent();
  await A.locator('[data-notification]').first().click(); await A.waitForTimeout(500);
  const opened = await A.evaluate(() => window.__opened);
  ok('Clicking a notification opens its page in the right business', Array.isArray(opened) && opened[0] === 1 && !!opened[1], JSON.stringify(opened) + ' ' + firstTitle.slice(0, 60));
  await A.click('button[aria-label^="Notifications"]'); await A.waitForTimeout(400);
  await A.click('button:has-text("Mark all read")'); await A.waitForTimeout(700);
  ok('Mark all read clears the badge', (await A.locator('[data-unread]').count()) === 0);
  // Customer
  await A.goto('http://localhost:5181/#cust'); await A.reload(); await A.waitForTimeout(1000);
  const body = await A.textContent('body');
  ok('Customer page: name, assignee, 24h badge, leads, notes, messages, follow-ups, automation runs', /Ravi K/.test(body) && /Assigned to Sam/.test(body) && /24 h window open/.test(body) && /Wants delivery by Friday/.test(body) && /Need 50 bags/.test(body) && /Nurture/.test(body) && /Welcome/.test(body), body.slice(0, 300));
  await A.fill('textarea[aria-label="New note"]', 'Called, will confirm Monday'); await A.click('button:has-text("Add")'); await A.waitForTimeout(700);
  ok('Add note from the page', /Called, will confirm Monday/.test(await A.textContent('section[aria-label="Notes"]')));
  await A.click('button:has-text("Open chat")'); 
  ok('Open chat goes to the conversation', await A.evaluate(() => window.__nav) === 'chats/919000000001/919876500001');
  await A.screenshot({ path: 'out/n2-customer.png', fullPage: true });
  // Health (business errors)
  await A.goto('http://localhost:5181/#health'); await A.reload(); await A.waitForTimeout(1200);
  const hb = await A.textContent('body');
  ok('Errors page shows the new "Follow-ups" and "App errors" categories', /Follow-ups/.test(hb) && /App errors/.test(hb));
  await A.fill('input[aria-label="Search errors"]', 'token problem'); await A.waitForTimeout(1200);
  const items = await A.locator('text=token').count();
  ok('Search filters errors', items >= 1 && !/platform-wide/.test(await A.textContent('body')));
  await A.screenshot({ path: 'out/n3-errors.png', fullPage: true });
  // Storage + message usage
  await A.goto('http://localhost:5181/#sto'); await A.reload(); await A.waitForTimeout(1200);
  const su = await A.locator('[aria-label="Message usage"]').textContent().catch(() => '');
  ok('Storage page shows message usage with limit bar and 30-day chart', /Today/.test(su) && /12 \/ 10/.test(su) && /Limit reached/.test(su) && (await A.locator('[aria-label="Message usage"] rect').count()) === 30, su.slice(0, 160));
  await A.screenshot({ path: 'out/n4-usage.png', fullPage: true });
  // Reports → background export
  await A.goto('http://localhost:5181/#rep'); await A.reload(); await A.waitForTimeout(1000);
  await A.click('button:has-text("Excel in background")'); await A.waitForTimeout(500);
  ok('Background export appears in history', (await A.locator('[aria-label="Export history"]').count()) === 1);
  await A.waitForTimeout(3500);
  const st = await A.locator('[data-export]').evaluateAll(els => els.map(e => e.getAttribute('data-export')));
  ok('History shows each job (this sandbox has no ExcelJS, so the new .xlsx job ends failed with the reason)', st.length >= 3 && st.every(s => ['done', 'failed'].includes(s)), JSON.stringify(st));
  const dl = await A.getAttribute('[data-export="done"] a', 'href').catch(() => null);
  const txt = dl ? await A.evaluate(async (h) => (await fetch(h)).status, dl) : null;
  ok('Download link of a finished export works', txt === 200, String(dl));
  await A.screenshot({ path: 'out/n5-exports.png' });
  // Super admin: platform errors on Health overview
  const S = await mk({ id: 1, role: 'admin' }, []);
  await S.goto('http://localhost:5181/#hov'); await S.waitForTimeout(1200);
  ok('Super Admin sees platform errors box', /platform-wide failure/.test(await S.locator('[aria-label="Platform errors"]').textContent().catch(() => '')));
  ok('No page errors', errs.length === 0, errs.join(' | ').slice(0, 400));
  await b.close();
  console.log(out.join('\n')); console.log(`${out.filter(x => x.startsWith('PASS')).length}/${out.length} v29 UI checks passed`);
})().catch(e => { console.log(out.join('\n')); console.log('ERR', e.message); process.exit(1); });
