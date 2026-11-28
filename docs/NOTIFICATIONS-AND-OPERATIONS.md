# Notifications, error log, usage warnings, customer profile, background exports, campaign retry, security (v29, migration 071)

## 1. Notifications (bell in the top bar) + e-mail
Who gets what:
| Event | Who | Severity |
|---|---|---|
| Lead assigned to you (manual, reassign, website form, import — one summary per import) | that person | info |
| Customer handed to you by an automation (Human Handoff) — or "customer waiting" to admins if nobody could be picked | that person / business admins | warning if priority high |
| Message limit 70 / 85 / 95 / 100 % (daily and monthly; only the highest new level is sent) | Business Admin / Manager + Super Admin | info → critical at 100 % |
| Storage warning / full | Business Admin / Manager + Super Admin | warning / critical |
| WhatsApp number disconnected (token expired) or other number problem — first time only, once a day | Business Admin / Manager + Super Admin | critical / warning |
| Your background export is ready / failed | the person who started it | info / warning |

The bell shows the unread count (checked every minute), the list, *Mark all read*, and opens the right page in the right business. Each person can turn e-mail copies on/off and send a test e-mail. E-mails are sent through **your SMTP server** (`SMTP_*` settings, see `.env.example`). If SMTP is not set, nothing is e-mailed and the app says "E-mail is not set up on this server" — it never pretends.

**Automations:** the *Send Email* action now really sends (address can use variables, e.g. `{{email}}`, several separated by commas; the e-mail includes the customer's message and a link to the customer). *Email to team member* on Human Handoff works.

## 2. Error log (Health & Errors → "Errors" in the sidebar for members with *errors.view*)
New categories: **Follow-ups** (failed sequence sends with the reason) and **App errors** — server errors (any 5xx), webhook processing problems, scheduler, e-mail and export failures. The same problem is one row with a count (×N); secrets (tokens, passwords, API keys) are masked before storing. Search box, open/solved/all, *Mark solved*; if a solved problem happens again it re-opens. Platform-level errors (not tied to a business) are shown to the Super Admin on the Health overview.

## 3. Message usage (Storage page of each business)
Today / this month against the limits, a 30-day chart with the daily limit line. Warnings as in section 1. Failed sends are never counted.

## 4. Customer profile (`#/customer/<number>`)
Open from **Leads** (click the name), **Contacts** (*Open full profile*) or from a notification. Shows details, tags, assignee, opt-out, whether you can reply freely (24 h window) or need a template, counts, leads, team **notes** (add / delete own), latest messages, follow-ups, automation runs, AI agent replies, deals, campaigns received, custom fields, *Open chat*. Sales Agents can open only customers assigned to them.

## 5. Background exports
Records → Export → *Large export? Run in the background*, and Reports → *Excel in background*. The job runs on the server with a progress bar in **Export history**; when it finishes you get a notification and the file waits there for `EXPORT_KEEP_DAYS` (7) days, counted in the business storage until it expires. Members see their own exports; Business Admins/Managers see all. A server restart marks running jobs as failed with the reason.

## 6. Campaign retry
Bulk Message → a broadcast → **Retry N failed**: re-sends only to numbers whose last attempt failed. Customers who opted out, and failures Meta marks as permanent (stopped marketing messages, not on WhatsApp, marketing limit) are skipped and counted. The old failed rows are kept as history; counts and reports use the latest attempt per number.

## 7. Security
- **CSRF:** besides the `SameSite=strict` cookie, every data-changing request that carries the login cookie must come from the app's own address (or `CORS_ORIGIN`, `APP_URL`, `EXTRA_ALLOWED_ORIGINS`, localhost). Meta webhooks, the public lead-form endpoint and API-key clients are not affected.
- **Uploads:** web pages, SVG, scripts and programs are refused (by extension, type and content); a file that claims to be an image must really be one.
- **Serving files:** only plain images, video, audio and PDF open inline. Anything else (for example an HTML file a customer sends on WhatsApp) downloads with a neutral type in a sandbox, so it can never run as a page on your site.
- **CORS** was reviewed: only `CORS_ORIGIN` and localhost are allowed with credentials (unchanged).
