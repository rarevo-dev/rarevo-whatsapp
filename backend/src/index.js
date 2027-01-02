require('dotenv').config();
// Resolve/auto-generate JWT_SECRET + FORGECRM_ENCRYPTION_KEY into process.env
// BEFORE any module that reads them at require-time (./auth, crypto consumers).
require('./util/instanceSecrets').bootstrapSecrets();

const express = require('express');
require('./util/asyncErrors'); // must load before any router is created
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const pool = require('./db');
const { router: authRouter, authMiddleware, ensureTables } = require('./auth');
const { router: messagesRouter } = require('./routes/messages');
const { router: webhookRouter } = require('./routes/webhook');
const { router: categoriesRouter } = require('./routes/categories');
const { router: contactFieldsRouter } = require('./routes/contactFields');
const { router: usersRouter } = require('./routes/users');
const { router: uploadsRouter, UPLOAD_DIR } = require('./routes/uploads');
const { router: templatesRouter, syncAllAccountTemplates } = require('./routes/templates');
const { router: broadcastsRouter } = require('./routes/broadcasts');
const { router: chatbotsRouter } = require('./routes/chatbots');
const { router: mediaRouter } = require('./routes/media');
const { router: mediaLibraryRouter } = require('./routes/mediaLibrary');
const mediaStorage = require('./util/pgStorage');
const { router: whatsappAccountsRouter } = require('./routes/whatsappAccounts');
const {
  router: googleIntegrationsRouter,
  publicRouter: googleIntegrationsPublicRouter,
} = require('./routes/googleIntegrations');
const { router: agentsRouter } = require('./routes/agents');
const { router: agentConversationRouter } = require('./routes/agentConversation');
const { router: aiModelsRouter } = require('./routes/aiModels');
const { router: eventsRouter } = require('./routes/events');
const { router: businessesRouter } = require('./routes/businesses');
const { router: recordsRouter } = require('./routes/records');
const { router: recordsExportRouter } = require('./routes/recordsExport');
const { router: meRouter } = require('./routes/me');
const { router: teamRouter } = require('./routes/team');
const { router: healthRouter } = require('./routes/health');
const { adminRouter: crmConnectRouter, apiRouter: crmApiRouter } = require('./routes/crmConnect');
const { tenantMiddleware, forEachActiveBusiness, runInBusiness } = require('./tenant');
const { router: dashboardRouter } = require('./routes/dashboard');
const { router: pipelinesRouter } = require('./routes/pipelines');
const { adminRouter: mcpAdminRouter, apiRouter: mcpApiRouter, ensureMcpTables } = require('./routes/mcp');
const { mcpHttpHandler } = require('./mcpHttp');
const { startWorker: startMediaWorker, shutdown: shutdownMediaQueue } = require('./queue/mediaQueue');
const { startSendWorker, shutdownSendQueue } = require('./queue/sendQueue');
const { startAgentWorker, shutdownAgentQueue } = require('./queue/agentQueue');
const { reconcileMessageStatuses } = require('./services/statusReconciler');

const app = express();
// Number of reverse proxies in front of this server (needed for the real client IP: rate limits, audit IPs).
// Local compose = 1 (nginx). docker-compose.prod.yml sets 2 (Caddy -> nginx). Never set higher than the real
// chain: extra hops would let clients spoof X-Forwarded-For.
app.set('trust proxy', Number.isInteger(parseInt(process.env.TRUST_PROXY, 10)) ? parseInt(process.env.TRUST_PROXY, 10) : 1);
const PORT = parseInt(process.env.PORT || '3001', 10);

const ALLOWED_ORIGINS = [
  process.env.CORS_ORIGIN,
  'http://localhost:5173',
].filter(Boolean);

// A local `docker compose up -d` serves the app at http://localhost:8080 (or a
// custom HTTP_PORT) behind a same-origin nginx proxy, so requests carry an
// Origin like http://localhost:8080 that won't match CORS_ORIGIN. Allow any
// localhost / 127.0.0.1 origin (any port) so the documented local install works
// out of the box without needing CORS_ORIGIN; production still restricts to the
// explicit CORS_ORIGIN domain. Safe because auth cookies are sameSite=strict.
const isLocalOrigin = (o) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

const CORS_DOMAIN = (process.env.CORS_ORIGIN || '').replace(/^https?:\/\//, '');

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'", ...(CORS_DOMAIN ? [`wss://${CORS_DOMAIN}`] : [])],
      mediaSrc: ["'self'", "blob:"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
  crossOriginEmbedderPolicy: false,
}));

// Website lead forms post from other websites: mounted BEFORE the global CORS rule,
// with their own per-form allowed-sites check, body parsers and rate limit.
const { router: leadsRouter, publicRouter: leadFormsPublicRouter } = require('./routes/leads');
app.use('/api/public/lead-forms', rateLimit({ windowMs: 10 * 60 * 1000, max: parseInt(process.env.LEAD_FORM_RATE_LIMIT || '20', 10), standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: 'Too many submissions. Please try again in a few minutes.' }) }));
app.use('/api/public/lead-forms', express.json({ limit: '32kb' }), express.urlencoded({ extended: false, limit: '32kb' }));
app.use('/api', leadFormsPublicRouter);

app.use(cors({
  credentials: true,
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (ALLOWED_ORIGINS.includes(origin) || isLocalOrigin(origin)) return callback(null, true);
    callback(new Error('Not allowed by CORS'));
  },
}));

app.use(cookieParser());
app.use(require('./middleware/originCheck').originCheck); // CSRF: data-changing requests must come from this app
require('./services/errorLog').installConsoleCapture();     // "[tag] …" errors are stored per business
// Capture the raw request body so the webhook route can verify Meta's
// X-Hub-Signature-256 HMAC over the exact bytes Meta signed.
// Meta's old-chat webhooks can hold thousands of messages in one request.
app.use('/api/webhook/whatsapp', express.json({ limit: '20mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

// Serve uploaded files statically
app.use('/uploads', express.static(UPLOAD_DIR));

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health',
  keyGenerator: (req) => {
    try {
      const token = req.cookies?.forgecrm_token;
      if (token) {
        const decoded = require('jsonwebtoken').decode(token);
        if (decoded?.username) return `user:${decoded.username}`;
      }
    } catch {}
    return req.ip;
  },
  handler: (req, res) => {
    res.status(429).json({ error: 'Too many requests, please try again later' });
  },
});
app.use(apiLimiter);

// Health check
app.get('/health', (req, res) => res.json({ ok: true }));

// Public routes (Meta webhook — no auth)
app.use('/api', webhookRouter);
// Google OAuth callback is public: Google redirects the user's browser back
// here, and we re-derive the user from the signed `state` param (see
// routes/googleIntegrations.js). Everything else under /google-integrations is
// auth-required and mounted further down.
app.use('/api', googleIntegrationsPublicRouter);
// MCP API — authenticates via its OWN bearer middleware (not the JWT cookie)
app.use('/api/mcp/v1', mcpApiRouter);
app.use('/api/messages/v1', require('./routes/appMessages').apiRouter); // offers and alerts asked for by the business's own backend (own key)
app.use('/api/otp/v1', require('./routes/otp').apiRouter); // WhatsApp login codes for the business's own website (own key)
app.use('/api/crm/v1', crmApiRouter); // read-only external CRM API (own key + password auth)
// Remote (Streamable HTTP) MCP connector — key in the URL path, public.
app.all('/api/mcp/http/:key', mcpHttpHandler);

// Auth routes (public)
// Invitation links (public, no login): tight rate limit against token guessing.
const { router: businessTeamRouter, publicRouter: invitePublicRouter } = require('./routes/businessTeam');
app.use('/api/invites', rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false }));
app.use('/api', invitePublicRouter);
const { router: accountRequestsRouter, publicRouter: accountRequestsPublicRouter } = require('./routes/accountRequests');
app.use('/api/public/account-requests', rateLimit({ windowMs: 60 * 60 * 1000, max: parseInt(process.env.ACCOUNT_REQUEST_RATE_LIMIT || '8', 10), standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: 'Too many requests. Please try again in an hour, or message us on WhatsApp.' }) }));
app.use('/api', accountRequestsPublicRouter); // "Create account" on the home page
app.use('/api', authRouter);

// Protected routes
// ── Platform level (no business context): our team, the businesses dashboard ──
app.use('/api', authMiddleware, usersRouter);
app.use('/api', authMiddleware, businessesRouter);
app.use('/api', authMiddleware, crmConnectRouter);
app.use('/api', authMiddleware, teamRouter);
app.use('/api', authMiddleware, accountRequestsRouter); // new account requests (Rarevo team and super admin)
app.use('/api', authMiddleware, healthRouter); // Health & Errors (platform level)
const { router: storageRouter, platformRouter: storagePlatformRouter } = require('./routes/storage');
app.use('/api', authMiddleware, storagePlatformRouter); // Super Admin storage (platform level)
const { router: reportsRouter, platformRouter: reportsPlatformRouter } = require('./routes/reports');
app.use('/api', authMiddleware, reportsPlatformRouter); // Super Admin reports (platform level)
app.use('/api', authMiddleware, require('./routes/notifications').router); // per-person notification centre

// ── Business workspace: every route below runs inside ONE business (X-Business-Id) ──
app.use('/api', authMiddleware, tenantMiddleware()); // runs once; sets the business context for all routers below
app.use('/api', require('./services/errorLog').captureServerErrors); // 5xx answers are stored in the error log
app.use('/api', messagesRouter);
app.use('/api', recordsRouter);
app.use('/api', require('./routes/chatImport').router); // old WhatsApp chats, by date
app.use('/api', require('./routes/submissions').router); // answers collected by automations
app.use('/api', require('./routes/library').router); // ready-made automations and templates
app.use('/api', require('./routes/appMessages').adminRouter); // messages from their website or backend: settings and list
app.use('/api', require('./routes/accountRequests').businessRouter); // a business asks for a new service
app.use('/api', require('./routes/otp').adminRouter); // WhatsApp login codes: settings
app.use('/api', recordsExportRouter);
app.use('/api', reportsRouter);
app.use('/api', require('./routes/customers').router);
app.use('/api', require('./routes/exports').router);
app.use('/api', require('./routes/usage').router);
app.use('/api', meRouter);
app.use('/api', require('./routes/optionStatus').router); // what works, why not, and Meta's prices
app.use('/api', categoriesRouter);
app.use('/api', contactFieldsRouter);
app.use('/api', uploadsRouter);
app.use('/api', templatesRouter);
app.use('/api', broadcastsRouter);
app.use('/api', chatbotsRouter);
app.use('/api', mediaRouter);
app.use('/api', mediaLibraryRouter);
app.use('/api', whatsappAccountsRouter);
app.use('/api', googleIntegrationsRouter);
app.use('/api', agentsRouter);
app.use('/api', agentConversationRouter);
app.use('/api', require('./routes/teamChats').router); // automations stay out of the team's own chats
app.use('/api', mcpAdminRouter);
app.use('/api', aiModelsRouter);
app.use('/api', eventsRouter);
app.use('/api', dashboardRouter);
app.use('/api', pipelinesRouter);
app.use('/api', storageRouter); // business storage dashboard
app.use('/api', businessTeamRouter); // business-owned team + audit log
app.use('/api', require('./routes/chatRequests').router); // chat requests (accept popup) + My work
app.use('/api', require('./routes/teamTools')); // quick replies, notes, office hours, chat templates, team report
app.use('/api', leadsRouter); // leads, imports, website forms
const { router: followUpsRouter } = require('./routes/followUps');
app.use('/api', followUpsRouter); // follow-up sequences
const { router: supportDeskRouter } = require('./routes/supportDesk');
app.use('/api', supportDeskRouter); // support team dashboard
app.use('/api', require('./routes/marketing').router); // marketing: repeated messages, categories, ads, numbers

// Error handler
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err); // response already started — let Express close it
  // Full error (with stack) in dev for debugging; message-only in production.
  if (process.env.NODE_ENV !== 'production') console.error('[Error]', err);
  else console.error('[Error]', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// Start server
async function start() {
  // Apply any pending SQL migrations before touching the schema or serving.
  await require('./db/migrate').runMigrations(pool);
  await ensureTables();
  await require('./services/metaEmbeddedSignup').loadMetaSettings(); // Facebook app details saved in the UI
  await ensureMcpTables().catch(err =>
    console.error('[mcp] table ensure failed (apply migration 057):', err.message)
  );
  mediaStorage.ensureBucket().catch(err =>
    console.error('[media-storage] table ensure failed (will retry on first upload):', err.message)
  );
  startMediaWorker();
  startSendWorker();
  startAgentWorker();

  // Self-healing delivery/read ticks: re-derive each outbound message's true
  // status from the stored webhook receipts and upgrade any chat_history row
  // that's behind (monotonic). On boot we sweep a wider 7-day window to backfill
  // anything missed while the process was down; then every 60s a cheap 2-day pass.
  reconcileMessageStatuses({ windowDays: 7 })
    .then(n => { if (n > 0) console.log(`[status-reconcile] boot: fixed ${n} tick(s)`); })
    .catch(err => console.error('[status-reconcile] boot error:', err.message));
  setInterval(async () => {
    try {
      const n = await reconcileMessageStatuses({ windowDays: 2 });
      if (n > 0) console.log(`[status-reconcile] fixed ${n} tick(s)`);
    } catch (err) {
      console.error('[status-reconcile] error:', err.message);
    }
  }, 60 * 1000).unref();

  // Stale-pause sweeper: mark paused automation executions that have outlived
  // their expires_at as error. Resume already inline-checks expires_at, so
  // this is purely hygiene against forever-paused rows accumulating.
  setInterval(async () => {
    try {
      const { rowCount } = await pool.query(
        `UPDATE coexistence.automation_executions
            SET status='error',
                error_message='Paused execution expired (no reply within timeout)',
                completed_at=NOW()
          WHERE status='paused' AND expires_at < NOW()`
      );
      if (rowCount > 0) console.log(`[sweeper] expired ${rowCount} paused execution(s)`);

      // Reap orphaned 'running' executions: the engine runs synchronously and
      // finishes in ms, so anything 'running' for >15m means the process died
      // mid-walk (e.g. a restart) and the status was never updated to error.
      const { rowCount: orphans } = await pool.query(
        `UPDATE coexistence.automation_executions
            SET status='error',
                error_message='Execution interrupted (no completion within 15 minutes)',
                completed_at=NOW()
          WHERE status='running' AND started_at < NOW() - INTERVAL '15 minutes'`
      );
      if (orphans > 0) console.log(`[sweeper] reaped ${orphans} orphaned running execution(s)`);
    } catch (err) {
      console.error('[sweeper] error:', err.message);
    }
  }, 30 * 60 * 1000).unref();

  // Agent close-summary sweeper: when an idle-summary agent's conversation goes
  // quiet (no new message for its idle window) and no human has taken over, ask
  // the agent to write its final summary to the sheet/CRM. Every 2 min.
  const { sweepClosedConversations } = require('./services/agentCloseSummary');
  setInterval(() => {
    forEachActiveBusiness(async (bid) => {
      const n = await sweepClosedConversations();
      if (n > 0) console.log(`[closeSummary] business ${bid}: summarised ${n} closed conversation(s)`);
    }).catch(err => console.error('[closeSummary] sweep error:', err.message));
  }, 2 * 60 * 1000).unref();

  require('./routes/exports').failInterrupted().then(n => n && console.log(`[exports] ${n} export(s) interrupted by the restart marked failed`)).catch(e => console.error('[exports] startup:', e.message));
  // Every minute: resume automations whose timed delay is over, and send due follow-up steps.
  setInterval(() => {
    forEachActiveBusiness(async (bid) => {
      const resumed = await require('./engine/automationEngine').resumeDueDelays();
      const f = await require('./services/followUps').runDue();
      await require('./routes/broadcasts').runDueScheduled().catch(e => console.error('[broadcasts] scheduled:', e.message)); // scheduled category offers
      await require('./services/chatRequests').sweep().catch(e => console.error('[chatRequests] sweep:', e.message)); // office-hours release + overdue alerts
      await require('./services/usageAlerts').checkAll(bid);         // message-limit / storage warnings
      await require('./routes/exports').expireOld();                 // drop export files past their keep date
      if (resumed || f.sent || f.failed || f.stopped) console.log(`[scheduler] business ${bid}: ${resumed} delayed run(s) resumed; follow-ups`, JSON.stringify(f));
    }).catch(err => console.error('[scheduler] error:', err.message));
  }, parseInt(process.env.SCHEDULER_INTERVAL_MS || '60000', 10)).unref();

  // Storage reconciliation: once a day compare each business's storage ledger with
  // the real stored objects (Postgres bytes + files on disk) and fix any drift.
  const STORAGE_RECONCILE_MS = parseInt(process.env.STORAGE_RECONCILE_INTERVAL_MS || '', 10) || 24 * 60 * 60 * 1000;
  const runStorageReconcile = async () => {
    try {
      const storageSvc = require('./services/storage');
      const { runAsPlatform } = require('./tenant');
      const { rows } = await runAsPlatform(() => pool.query(`SELECT id FROM coexistence.businesses WHERE deleted_at IS NULL`));
      for (const r of rows) {
        const rep = await storageSvc.reconcile(r.id).catch(e => ({ error: e.message }));
        if (rep.error || rep.added || rep.removed || rep.resized || (rep.missingObjects || []).length) console.log(`[storage] reconcile business ${r.id}:`, JSON.stringify(rep));
      }
    } catch (err) { console.error('[storage] reconcile error:', err.message); }
  };
  setTimeout(runStorageReconcile, 5 * 60 * 1000).unref();
  setInterval(runStorageReconcile, STORAGE_RECONCILE_MS).unref();

  // Template status auto-sync: Meta does NOT push template approval/rejection
  // status — we must poll. The tick fires every 10 min but only calls Meta while
  // at least one template is still awaiting review (status='SUBMITTED'). Once all
  // are resolved (approved/rejected/etc.) it idles with zero Meta calls, and
  // auto-resumes when a new template is submitted. Override interval with
  // TEMPLATE_SYNC_INTERVAL_MS.
  const TEMPLATE_SYNC_MS = parseInt(process.env.TEMPLATE_SYNC_INTERVAL_MS || '', 10) || 10 * 60 * 1000;
  const runTemplateSync = async () => {
    try {
      await forEachActiveBusiness(async (bid) => {
        const { rows } = await pool.query(
          `SELECT COUNT(*)::int AS pending FROM coexistence.message_templates WHERE status = 'SUBMITTED'`
        );
        const pending = rows[0]?.pending || 0;
        if (pending === 0) return; // all resolved → skip Meta entirely (idle)
        const r = await syncAllAccountTemplates();
        if (r.totalUpdated > 0) {
          console.log(`[template-sync] business ${bid}: ${pending} pending → updated ${r.totalUpdated} template(s)`);
        }
      }, { onlyIfExists: `SELECT 1 FROM coexistence.message_templates t WHERE t.business_id = businesses.id AND t.status = 'SUBMITTED'` });
    } catch (err) {
      console.error('[template-sync] error:', err.message);
    }
  };
  setTimeout(runTemplateSync, 60 * 1000).unref();        // initial catch-up ~1 min after startup
  setInterval(runTemplateSync, TEMPLATE_SYNC_MS).unref(); // every 10 min (gated by pending count)

  // Ask Meta whether each number is blocked, and why (services/metaStatus.js).
  const runMetaStatus = () => require('./services/metaStatus').checkAll().catch(e => console.error('[metaStatus]', e.message));
  setTimeout(runMetaStatus, 20 * 1000).unref();
  setInterval(runMetaStatus, 10 * 60 * 1000).unref();

  const server = app.listen(PORT, () => {
    console.log(`[Rarevo] Backend running on port ${PORT}`);
  });

  // Graceful shutdown so BullMQ marks in-flight jobs as stalled (not lost)
  const shutdown = async (sig) => {
    console.log(`[Rarevo] ${sig} received, draining…`);
    server.close(() => {});
    await shutdownMediaQueue();
    await shutdownSendQueue();
    await shutdownAgentQueue();
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
}

start().catch(err => {
  console.error('[Fatal] Failed to start:', err.message);
  process.exit(1);
});
