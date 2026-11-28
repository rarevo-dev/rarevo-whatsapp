# Changelog

All notable changes to Rarevo are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Notifications, error log, usage warnings, customer profile, background exports, campaign retry (v29, migration 071).** Bell with unread count and e-mail copies through your SMTP server (lead assigned, handoff, message-limit 70/85/95/100 %, storage, WhatsApp number disconnected, export ready); the *Send Email* automation action and handoff e-mails now really send. Health & Errors gains **Follow-ups** and **App errors** (server errors, webhook, scheduler, e-mail, exports — counted, secrets masked, search, re-open on repeat; platform errors for the Super Admin) and an **Errors** link for members. Message usage card with 30-day chart. **Customer profile** page (leads, notes, messages, follow-ups, automation and AI runs, deals, campaigns). **Background exports** with progress, history, notification and 7-day keep. **Retry failed** for broadcasts (skips opted-out and permanent failures, keeps history). See `docs/NOTIFICATIONS-AND-OPERATIONS.md`.

### Security (v29)
- Cross-site request check for every data-changing request with the login cookie (CSRF defence on top of SameSite=strict).
- Files received on WhatsApp or uploaded were served inline with whatever type they claimed, so an HTML/SVG file could open as a page on the app's own address. Now only images, video, audio and PDF open inline; everything else downloads in a sandbox. Uploads of web pages, scripts, programs and fake images are refused.

### Fixed (v29)
- A finished background export could show 99 % (late progress update) — progress now only changes while running.

- **Reports (v28).** New **Reports** page per business: customer growth, lead sources, enquiry trend, WhatsApp conversations, agent performance, campaign performance, automation performance, conversion rates and storage — with date range, charts, and Excel/CSV export (whole report or per section, audit-logged). **Super Admin → Reports**: total / active / suspended businesses, employees, customers, conversations, storage, daily platform activity and business-wise usage, with export. See `docs/REPORTS.md`.

### Fixed (v28)
- The **Follow-ups** page added in v27 could not be opened (the page was missing from the app's list of pages, so the link went to Home).

- **Automation engine + follow-up sequences (v27, migration 070).** API Request, AI Step, Human Handoff and Run-another-automation blocks now execute; branches are kept on save; every save is checked (loops, missing keyword/message/URL, unreachable blocks) and an active automation with problems is refused with reasons; delays are stored and survive restarts (scheduler every 60 s, business time zone); every change is versioned with restore; failed runs can be retried from the failed block. New lead/sequence actions (Create Lead, Update Lead Status, Lead Score +/−, Start/Stop Follow-up, Subscribe/Unsubscribe). New **Follow-ups** page: timed sequences with approved templates outside the 24 h window, working hours, stop on reply / won-lost / STOP keyword, enrolments with send history. See `docs/AUTOMATIONS.md`.

### Fixed (v27)
- Saving an automation, sequence or enrolment failed when the person saving was not a row in the users table (e.g. a platform admin created by the installer): the "saved by" link is now left empty instead of failing.
- Builder: the API block's settings were a static mock-up; the AI block offered fallbacks the engine never ran (template / handoff); *Email to team member* on handoff is not sent and is now marked Coming soon; *Start/Pause/End Sequence* had no way to pick a sequence.
- Lead score action now adds/subtracts as the builder shows, instead of overwriting.
- Follow-up phone numbers are normalised like imports (10-digit numbers get the country code), so STOP from a customer matches their enrolment.

- **Leads, Excel/CSV import wizard and website lead forms (v26, migration 069).** New **Leads** page: leads with their ORIGINAL enquiry date/time (kept in the business time zone, plus the text as written), source, product, requirement, status, assignee, tags, notes, custom fields; filters (status, source, assignee, enquiry date range), inline status/assignment, manual add; Sales Agents see only their own leads. **Import wizard**: upload .xlsx/.csv/.tsv/.txt (new built-in reader, reads Excel dates; .xls refused with instructions) → automatic column mapping (editable, custom fields) → check every row without saving (new / update / skipped / rejected with reasons and warnings) → import in one transaction (runs once) → summary + downloadable error report; duplicate handling skip / update / merge / separate; import history; uploaded files counted in storage. **Website forms**: public endpoint per form with allowed websites (CORS) or secret key, rate limit, daily cap, honeypot, 24 h duplicate merging, round-robin or fixed assignment, optional approved WhatsApp welcome template, copy-paste embed code. See `docs/LEADS.md`.

### Fixed (v26)
- **Uploads over 1 MB failed through the bundled nginx** (its default `client_max_body_size`), although the Media Library allows 50 MB. Raised to 55 MB for `/api`; imports get 25 MB and a 5-minute timeout.
- **Business Admin and business teams (v25, migration 068).** New roles **Business Admin** (full control of its own business incl. team and audit log, not limits), **Sales Agent** and **Custom role** (named, starts empty, tick exactly what it may do). New **Team** page in every business: add members (own or one-time temporary password), edit role/permissions/title, activate/deactivate per business, reset password (signs out, forces new password), remove (unassigns their customers/deals), per-member activity and workload, **invite by one-time link** (hashed token, expiry, revoke; public join page). Safety rules: no self-changes, always one active Business Admin, platform admins untouchable, people shared with another business can only have their account details changed by the Super Admin. **Every write inside a business is now audit-logged** automatically (user, role or `super_admin`, IP, method, path, result, field names — never secrets); the log is append-only for the business role. Business Manager keeps everything except changing the team. See `docs/TEAM.md`.

### Fixed (v25)
- New-role check constraint widened so the new roles can be saved.
- **Storage management (v24, migration 067).** Per-business allocation (default 5 GB, `DEFAULT_STORAGE_LIMIT_GB`) and exact-byte usage kept by database triggers (Media Library + WhatsApp media), by file type and source. Warnings at 80 %/90 % (configurable per business), uploads blocked at 100 % with a clear reason (413 `STORAGE_LIMIT`), incoming WhatsApp media not saved when full (the message is kept). Daily reconciliation against the real files + *Recheck usage*. **Super Admin → Storage** page (totals, highest usage, warnings, business cards with admin, team, customers, chats, WhatsApp status and storage; search, filters, sort, pages; *Manage storage*), storage bar + *Manage storage* on every Businesses card, and a **Storage** page for each business. Allocation changes are audit-logged. See `docs/STORAGE.md`.
- `docs/AUDIT-V23.md` (audit against the master upgrade brief, with phases) and `docs/TESTING.md`.

### Fixed (v24)
- **Media Library uploads failed in every business** ("Failed to upload media"). The upload re-ran `CREATE TABLE IF NOT EXISTS media_objects` inside the business's restricted database role, which PostgreSQL refuses even when the table exists. It now runs once at platform level.
- **Scrollable containers on Automations.** Live activity, Meta ad leads, the automations table, and the stats window's per-day list and triggering messages each scroll inside their own box with a sticky header, can be dragged taller (corner handle), and scroll sideways on phones. Live activity has *Expand / Collapse* and *Hide / Show*. New Automation and Stats windows scroll inside and always fit the screen.
- **One message → one reply.** A customer message gets at most one automation reply: Meta ad → New contact → best Keyword match (exact beats starts-with beats contains, then the longest keyword) → Any message (only if you created one). Messages that match nothing get **no reply**.
- **No duplicate replies when Meta re-sends a webhook** (same message id is stored once and never triggers twice).
- **No limits by default:** starters reply every time the keyword matches ("hi" again → reply again). Limits stay available as an optional setting on the trigger.
- **Live activity** on Automations (refreshes every 10 s): every customer message with its result (*Auto-replied*, *No match · not replied*, *Duplicate*, *Answer to a waiting flow*, *Business paused*), which automation replied and what it sent, the reply status (Processing → Sent → Delivered → Read, or Failed with Meta's reason) and the delays (⚙ processing, ↩ reply sent). Filters: All / Auto-replied / No match / Other. Endpoint `GET /automation-activity`.
- **Avg / slowest reply time** in each automation's stats.
- Migration 066 adds `chat_history` sent/delivered/read/failed times and the automation outcome of incoming messages.
- **Meta ad leads (Click-to-WhatsApp) trigger.** New trigger type *Meta ad* and a *Meta ad leads* starter in New Automation: when a customer taps your Facebook/Instagram ad and sends the message, the reply (with up to 3 buttons, one reply automation per button) goes out at once. Fires on Meta's ad `referral`, or on the ad's prefilled text (works even if the referral is missing). Optional ad-ID filter and "must come from an ad". Priority: Meta ad → New contact → Keyword → Any message.
- **Run limits on every trigger:** every time / once per contact / once every N hours, plus a max runs per day.
- **Several keywords per trigger** (comma-separated: `hi, hello, price`).
- **Automation tracking.** Automations list shows the last 7 days per automation (runs, customers, delivered, read, button taps, failed) and a *Meta ad leads* panel (customers and messages per ad). The 📊 button opens full stats: triggered, customers, from ads, completed, waiting, errors, sent → delivered → read → failed, button taps, per-day chart and the messages that triggered it. Endpoints `GET /chatbot-stats`, `GET /chatbots/:id/stats`, `GET /ad-stats`.
- Migration 066: `ad_referrals` table (every inbound message from a Meta ad is stored) + indexes for limits/stats.

### Fixed (automations)
- Delivery/read status webhooks went through keyword matching, so a "contains read/sent" keyword could start an automation on status receipts. Status receipts no longer start automations.
- Automation runs didn't store the WhatsApp number (`wa_number`), so "wait for reply" steps could never resume. Now stored.
- **Automation message tracking never updated.** Steps kept the temporary local message id while the chat got Meta's real id, so delivered/read/failed receipts and button taps never reached automations (stats stayed 0 and the Executions *message status* filter found nothing). `chat_history.local_message_id` (migration 066) now links them, whichever side is written first.
- The list's Trigger column didn't follow trigger-type changes made in the builder; it now updates on save.

- **New Automation starters**: *Welcome new customers* (New-contact trigger + welcome with up to 3 buttons, and it automatically creates one reply automation per button), *Keyword reply* (keyword + reply), or *Blank* (keyword trigger). Option to turn them on right away. Previously a new automation started as an empty canvas.
- **Template Builder → Start from an example**: Welcome message (Marketing, with buttons), Order confirmation, Appointment reminder, Payment received (Utility).
- **Bulk Message → Add numbers**: upload an Excel/CSV sheet or paste numbers (one per line, optional name; 10-digit numbers get the country code) straight into the broadcast. They're saved as contacts, put into a named **list** (a tag in the "Lists" category that stays until deleted) and selected as recipients.
- **Contacts → Import** can save the imported numbers into a list; **Contacts → Download** exports all contacts or the filtered list as Excel or CSV (numbers kept as text).
- **Businesses → Archived** tab with **Restore**, and **Delete permanently** (card ⋮ menu or Archived tab): disconnects the business's WhatsApp account(s) from this Meta app (unsubscribes webhooks, unless another business uses the same WABA) and erases all its data. Requires typing the slug.
- **Welcome message for every new customer.** New trigger types in Automations: **New contact** (fires on a customer's first-ever message to the number, whatever they type, including from Click-to-WhatsApp ads) and **Any message** (fallback when no keyword matched). Pick them from the trigger's **Trigger type** dropdown or the new blocks in the library. Priority: New contact → Keyword → Any message; when a welcome fires, nothing else replies to that message.
- **Check now** on each business card: asks Meta immediately whether the WhatsApp number works and turns it green (Healthy) or red with Meta's reason. The grey status is now labelled "Not checked yet" instead of "Not yet used".
- **Activity log (everything, with status)** per business: Health & Errors → business → *Activity log* tab (`#/health/:id/activity`). Shows messages (received/sent/delivered/read/failed), automation runs (with duration), broadcasts, templates (incl. Meta category changes), AI agent runs (tokens, reply), WhatsApp number status, Meta webhooks (records, processing time, errors) and team actions, each marked **OK / Pending / Error**. Counts per category, filters (status, category, Today/7/30/90 days, search), expandable rows with full details and a how-to-fix tip on errors, live refresh every 15 s.
- **Facebook login is now its own separate option.** Add Business → WhatsApp step offers three choices: **Connect with Facebook** (default; the Facebook button appears right after the business is created), **Enter Cloud API details**, or **Connect later**. The Connect WhatsApp window has separate **Connect with Facebook** / **Enter details manually** tabs.
- **Health & Errors page** (`#/health`, button on the Businesses dashboard; the "Needs attention" banner and each business Home page's live status strip link to it). Cards per business: green = all good, red = open errors, amber = needs setup, with open/solved counts and per-category badges. Click a business → a column per category (WhatsApp number, Message sending, Automations, Broadcasts, Templates, AI agents) with open/solved counts → the records, each with Meta's reason, a **How to fix** suggestion (mapped from Meta error codes), **Mark solved / Reopen** and **Go to fix**. Auto-refreshes every 30 s. Reads problems live from existing tables; "solved" is stored in `issue_resolutions` (migration 065). Admins see all businesses; members need `errors.view` (and `errors.resolve` to mark solved).
- Changing the category of an **approved** template now offers to create and submit a new copy with the new category (Meta locks categories of approved templates).
- **Set up "Connect with Facebook" inside the app.** Admins enter the Meta App ID, App Secret (stored encrypted, write-only), Embedded Signup Configuration ID and webhook verify token right in *Businesses → Connect WhatsApp*, once for all businesses (migration 064, `meta_app_settings`). `.env` still works and is used when nothing is saved in the app.
- **Default UI size is now 80%** (what the app looked like at 80% browser zoom), applied through `APP_ZOOM` in `frontend/src/constants.js` and `--app-zoom` on `#root`. Mouse-driven features (chat panel resize, message menu, automation canvas pan/zoom/drag, node picker) convert coordinates for the scale. Set `APP_ZOOM = 1` to go back to full size.
- **Connect with Facebook (WhatsApp Embedded Signup)**: one-click onboarding of a client's WABA and number(s) into a business. See `docs/FACEBOOK-EMBEDDED-SIGNUP.md`. New env: `META_APP_ID`, `META_ES_CONFIG_ID`, optional `META_ES_REGISTER_PIN`.
- Connecting a number (manual or Facebook) now subscribes the app to that WABA's webhooks (`subscribed_apps`), so inbound messages arrive without manual setup in Meta.
- Access control: business roles (Business Manager, Supervisor, Support Agent, Campaign Manager, Analyst), 30 action permissions with per-member overrides, enforced on the server. See `docs/ACCESS-CONTROL.md`.
- Self-service change password, `mustChangePassword` banner, login rate limiting, session revocation (`token_version`).
- `scripts/verifyAccessControl.js` (tenant isolation + access-control checks against the live DB).
- Records: server-side Excel (.xlsx) and CSV export with date ranges, custom ranges, per-business and per-user scoping, audit logging.
- Monthly outgoing-message limit is now enforced (`MONTHLY_LIMIT`).
- `docs/UPGRADE-STATUS.md` — audit and upgrade tracker.

### Security
- **Breaking:** no built-in admin password any more. Fresh installs use the setup wizard (or `DEFAULT_ADMIN_EMAIL` + `DEFAULT_ADMIN_PASSWORD`). Existing accounts are unaffected but flagged if they still use the old default.
- Business Managers could raise their own monthly message limit/plan; now requires `limits.edit`.
- `/messages/*`, contacts and dashboard routes had no permission checks; now enforced.
- Generated passwords use `crypto.randomInt` instead of `Math.random`.
- Audit logs are append-only. Production refuses the built-in dev JWT secret.

### Changed
- Phone numbers are now shown in full everywhere (Contacts, Chats, Pipelines, Template Builder, Automations). Set `MASK_PHONE_NUMBERS = true` in `frontend/src/constants.js` to hide the middle digits again.

### Fixed
- Contacts without a name (e.g. pasted numbers) were hidden in Contacts and Bulk Message, so they couldn't be selected. Contacts that belong to a list now always show (the number is used as the name). Uploads/pastes without a list name go into a dated list ("Upload 23/11/2026").
- Tapping a quick-reply button on a **template** message was stored as an empty message, so keyword automations for button text never fired. Template button taps are now recorded with the button text.
- **A WhatsApp number turned red because of one bad request.** Any Meta error (e.g. a rejected template edit "Invalid parameter", wrong template variables, a recipient outside the 24-hour window) marked the whole number as *Error*. Now only real number/account problems do (expired token, rate limits, number not registered, account locked/payment, Meta outages); request-level errors stay on the template/message itself.
- Error pop-ups showed raw `400 {"error":…}` text. The API client now shows the server's readable message everywhere.
- The page guard still used the old global "sales" permissions, so members were bounced to Home from pages their business role allows (e.g. a Campaign Manager opening Bulk Message). It now follows the business role, same as the sidebar.
- **Deleted templates came back.** Delete skipped Meta for templates imported from Meta (no stored Meta ID) and ignored Meta errors, so the next sync re-imported them. Delete now removes the template on Meta (all languages) and only then locally; if Meta refuses, the template stays and the reason is shown.
- Changing the category of an **approved** template sent an edit Meta always rejects ("Invalid parameter", subcode 3835031). The app now explains that Meta locks the category of approved templates and suggests Duplicate + new name. Meta errors now show Meta's readable message instead of "Invalid parameter".
- Template Builder defaulted new templates to **Marketing**, so a template saved without changing the category was submitted as Marketing. The default is now **Utility**. The template list also shows "Changed by Meta (was Utility)" when Meta recategorised a template after review.
- **Business roles didn't work for Automations, Template Builder, Media, Bulk Message, Tags/Categories, Contact fields and Pipelines.** These still used the old global "sales user" page permissions, so every non-admin member (Business Manager, Campaign Manager…) got *Forbidden* and the pages were hidden from the sidebar. They now use the business role actions (`automations.*`, `campaigns.create/send/view`, `settings.edit`, `customers.*`).
- Sidebar now shows the pages the user's role allows **in the selected business** (via `/me/permissions`, which existed but wasn't used).
- Home quick actions (New Broadcast / Automation / Template) appear only for roles that can use them; Pipelines editing follows `customers.edit`, pipeline setup follows `settings.edit`; AI Agent create/import is shown only to platform admins (the server only allows admins).
- **Backend could crash on a single DB error.** Express 4 doesn't catch rejected promises from async handlers, and about 30 routes had no try/catch, so one failed query could take the whole process down (Node 20 exits on unhandled rejections). Added a global guard (`util/asyncErrors.js`) that sends these errors to the error handler as a 500 response, and fixed team-access and audit-log routes directly.
- **Messages could be sent from the wrong number.** If the requested sender number or account wasn't found, sending silently fell back to the business's default number. It now falls back only when no sender was given or the business has a single number; otherwise it returns an error.
- **Dashboard counted only the default number.** Stats now cover all of the business's numbers. Business Managers and Supervisors now see the whole business, not just contacts assigned to them.
- Admin Settings still hid "Connect account" once one number existed (left over from the single-account version). It now offers "Add another number".
- **Chats were empty for non-admin team members.** Chat, contact, deal and media access still used the old single-owner rule (only contacts personally assigned to you). New inbound customers are unassigned, so Business Managers, Supervisors and Agents saw nothing. Now platform admins, Business Managers, Supervisors and anyone with `chats.assign` see every conversation in the selected business; members without `chats.assign` see only contacts assigned to them. Business isolation (RLS) is unchanged.
- `POST /deals/:id/move` and AI-agent pause/resume/status had no business permission check; they now require `customers.edit`/`chats.assign`, `chats.reply` and `chats.view`.
- Documented `META_WEBHOOK_VERIFY_TOKEN` in `.env.example` (needed for numbers connected through Facebook signup).
- `docker-compose.sample.yml` built the backend from `./backend`, but the Dockerfile needs the repo root as build context (it copies `db/migrations`).
- Deleting the default number through `/whatsapp-accounts/:id` left the business with no default number; the oldest remaining number is now promoted.
- Editing a member's businesses reset every role to `agent`; memberships are now diffed and audited.
- Migration 060 failed on a UTF-8 BOM; the migration runner now strips BOMs.
- Records returned 500 for browsers reporting `Asia/Calcutta`; legacy timezone names are now mapped.
- `/records` lacked a permission check and per-user scoping.

## [Unreleased]

## [1.2.1] - 2026-06-17

### Fixed
- **Media-template broadcasts** — broadcasting an approved template with a Media
  Library header image failed immediately (status went *Pending → Failed* with
  nothing sent), even though *Send Test* of the same template delivered fine.
  The broadcast now resolves the header image from the template's own saved
  media (just like Send Test), and the Bulk Message screen pre-fills it, so
  template broadcasts send correctly with their image.

## [1.2.0] - 2026-06-10

### Added
- **Google Sheets `upsert` for agents** — an agent finds a contact's existing
  row by a key column (e.g. phone number) and updates only the columns you name,
  or adds a new row if none exists. No duplicate rows and no row-number/column
  tracking — the reliable way to keep one evolving row per contact.
- **CRM write-back tools** — an agent can act on its own conversation's contact
  inside Rarevo: save the name, add tags, and set custom fields (gated by an
  "Update CRM" toggle on the agent).
- **Human handoff** — an `escalate_to_human` tool, configurable handoff keywords,
  and round-robin assignment to a chosen set of team members. Handing off pauses
  the bot for that conversation; a take-over toggle in the chat header lets a
  teammate take over or return the chat to the bot.
- **Auto-summary on close** — when a conversation goes idle, the agent writes a
  final summary to the sheet/CRM, so a row reflects the whole chat.
- **"New conversations only" trigger** — an agent engages a contact only on
  their first-ever message and never joins conversations that already existed.
- **MCP agent-builder server** (stdio + remote HTTP) — build and configure
  agents by chatting with Claude, including `read_sheet_values` and the Sheets
  `upsert` op over MCP.

## [1.1.0] - 2026-06-04

### Added
- **AI agents that reply for you** — connect an AI model and an agent answers
  customers automatically. Shape it with a plain-English system prompt,
  conversation context, and tools; trigger on keyword / any-message / new
  contact; and let it send media back to the customer.
- **AI model connectors** — OpenAI and Anthropic (Claude) providers, managed in
  **Settings → AI Models**; the automation builder can target an agent as a block.
- **Google integration (Sheets & Drive)** — an agent can look up rows in Google
  Sheets and use Drive files. Google **Client ID / Secret / redirect are entered
  in Settings → Integrations** and stored encrypted in the database — no env files.
- **Voice-note understanding** — incoming WhatsApp audio is transcribed and
  answered like any text message.
- **WhatsApp-style template rendering** — chat and broadcast previews now render
  approved templates the way WhatsApp shows them, including `{{1}}` variable
  substitution and image headers.
- **Custom-text variables in broadcasts** — map per-recipient custom text into
  template variables when sending a bulk broadcast.
- A bundled **`docker-compose.yml`** (plus a `docker-compose.prod.yml` overlay) so
  a fresh clone runs with a single `docker compose up -d`, plus clearer macOS /
  Docker Desktop setup notes in the README.

### Changed
- **Brand-language pass for Meta / WhatsApp guidelines:** dropped "official … /
  unofficial hack" framing in README, reworded the login splash to no longer
  read as if Rarevo *is* the WhatsApp Business Platform, switched API/account
  naming to the documented "WhatsApp Cloud API" and "WhatsApp Business Account",
  scoped trademark ownership in `TRADEMARK.md` to **Rarevo AI** only and
  added a third-party trademarks section acknowledging Meta / WhatsApp marks,
  and added an affiliation disclaimer to the README footer.

## [1.0.1] - 2026-05-24

### Added
- Pipelines (Deals Kanban) module with role-based access.
- CI/CD pipelines: test/build/migrations gatekeeper, dependency **license check**,
  full-history **secret scanning** (gitleaks), and **Docker image publishing** to
  GHCR on release (`forge-chat-backend`, `forge-chat-frontend`).
- Project governance & docs: `LICENSE.md`, `SECURITY.md`,
  `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `TRADEMARK.md`, `AUTHORS.md`,
  `VERSIONING.md`, and GitHub issue/PR templates.
- `docker-compose.sample.yml` deployment template and `.dockerignore` files.

### Changed
- Bumped CI actions `checkout`/`setup-node` to v5.

### Fixed
- Migrations now build a fresh database from scratch — added the missing
  `forgecrm_users` base migration that later migrations depend on.

### Security
- The first-run admin is no longer seeded with a hardcoded default password. It
  is taken from `ADMIN_PASSWORD`, or a random password is generated and printed
  once on first boot.

## [1.0.0] - 2026-05-23

Initial release of Rarevo — a full-stack WhatsApp CRM built on the Meta
WhatsApp Cloud API.

### Added
- **Chats** — 3-pane WhatsApp-style inbox with per-BDA filtering, media
  rendering (image/video/audio/document, ffmpeg Ogg→MP3 fallback for Safari),
  24-hour customer-service-window enforcement, optimistic-UI outbound sends, and
  in-composer mic recording.
- **Contacts** — CRUD with tags and per-WABA custom field definitions.
- **Message Templates** — full Meta lifecycle (submit / sync / edit / delete),
  status handling (PAUSED / DISABLED / REJECTED), quality score, COPY_CODE
  buttons, translations, and library browse + clone.
- **Template editing & history** — edit APPROVED templates via Meta's edit API,
  per-change snapshots to `message_template_revisions`, 2-edits-per-24h limit,
  and a History drawer with restore.
- **Template analytics** — daily Meta `template_analytics` cache, KPI tiles, SVG
  line chart, per-button click breakdown, and a daily refresh cron.
- **Bulk broadcasts** — 7 message types (template, text, link, image, video,
  audio, document), per-recipient send queue, live status rollup, Media Library
  integration, and per-broadcast variable mapping.
- **Automation builder** — visual flow editor with 33 block types, drag-to-
  connect handles, AI Agent resource picker, and a synchronous trigger engine
  (keyword / anyMessage / newContact / messageRead / messageDelivered /
  messageSent).
- **Multi-WABA** — `whatsapp_accounts` with AES-256-GCM encrypted access tokens
  and health tracking with an `invalid_token` topbar banner.
- **Webhook history** — auditing of every inbound payload with parser outcome,
  a synthetic Send-Test-Webhook modal, and replay of historical payloads.
- **Media Library** — upload media to PostgreSQL once and sync per-WABA to Meta
  on demand, with optional daily auto-resync of expiring media IDs.
- **Outbound delivery** — BullMQ on Redis with a 60 msg/sec send queue and a
  concurrency-2 media-download queue.

### Security
- JWT authentication in httpOnly, SameSite-strict cookies (`forgecrm_token`).
- Meta access tokens encrypted at rest with AES-256-GCM.
- Dedicated webhook verify token, separate from the JWT signing secret.
- All database access via parameterized `pg` queries (no ORM, no string
  interpolation).
- `helmet` and a 600 req/min/user rate limiter on the API surface.

