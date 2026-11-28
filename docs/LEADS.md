# Leads, Excel/CSV import and website lead collection (v26, migration 069)

## Leads
Every business has its own leads (`coexistence.leads`, RLS-isolated): name, phone (digits with
country code), email, **original enquiry date and time** (`enquiry_at`, plus `enquiry_raw` exactly
as written in the source), source, category, product/service, requirement, status
(new, contacted, qualified, proposal, won, lost), assigned employee, tags, notes, custom fields.
Imported customers are also added to **Contacts** on the business's WhatsApp number.

Who sees what: Super Admin, Business Admin/Manager/Supervisor and anyone with
"Assign conversations" see all leads of the business; others (e.g. Sales Agents) see only leads
assigned to them and cannot reassign. Creating/editing needs "Create / edit customers".

## Import wizard (Leads → Import Excel / CSV)
1. **Upload** .xlsx, .csv, .tsv or .txt (≤ 20 MB, ≤ 50,000 rows). Type, size and structure are
   checked first; old .xls is refused with "save as .xlsx". The file is stored and counted in the
   business's storage (category Excel/CSV, source Imports).
2. **Map columns**: columns are matched automatically (e.g. "Mobile No" → Phone, "Remarks" → Notes);
   change any; unknown columns can be kept as custom fields. Phone is required.
   Options: duplicates (skip / update / merge / separate — separate needs confirmation), date order
   (DD/MM or MM/DD), country code for 10-digit numbers, default source.
3. **Check**: every row is validated without saving: counts of new / update / skipped / rejected,
   and each problem row with the reason (missing phone, impossible date like 31/02, bad time,
   duplicate) or warning (invalid email dropped, unknown employee, unknown status → new).
4. **Import**: valid rows are saved in one database transaction; an import can only be run once.
   Summary + downloadable **error report (CSV)**. **Import history** keeps every import.

Dates: Excel date cells, `DD/MM/YYYY`, `YYYY-MM-DD`, `14 Mar 2025`, `March 5, 2025`, with or without a
time (`15:45`, `3:45 PM`), or date and time in separate columns. They are interpreted in the
business's time zone (Businesses → Edit, default Asia/Kolkata). Rows without a date keep an empty
enquiry date — the import date is never written as the enquiry date.

Duplicates use the normalised phone number (e.g. `098765 43210`, `+91 98765-43210`, `9876543210`
are the same). *Merge* fills empty fields, adds tags and appends notes and never changes an
existing enquiry date; *Update* overwrites with the file's values.

## Website lead forms (Leads → Website forms)
Create a form → you get a public form id and a **secret key** (shown once; only its hash is stored).
* **From a website (browser):** add the site to *Allowed websites* and paste the embed code shown
  in the app (plain HTML + a small script; includes a hidden spam-trap field and sends page + UTM).
* **From a server / Zapier / Make:**
  ```
  curl -X POST https://YOUR-APP/api/public/lead-forms/<form id> \
    -H 'Content-Type: application/json' -H 'X-Rarevo-Key: <secret key>' \
    -d '{"name":"Asha","phone":"9876543210","email":"a@x.in","message":"Need 50 bags","source":"Landing page"}'
  ```
  Fields: `name`, `phone` (or `mobile`/`whatsapp`), `email`, `message` (or `requirement`),
  `product`/`service`, `category`, `source`, `countryCode`, `utm_*`, `page`; up to 20 other fields are
  kept as custom fields. Responses: `201` created, `200 {duplicate:true}`, `400` invalid, `401` bad key,
  `403` website not allowed, `404` form off, `429` too many.
* Protection: per-form allowed websites (CORS), secret key for servers, rate limit per IP
  (`LEAD_FORM_RATE_LIMIT`, default 20 / 10 min), daily cap per form, honeypot, input length limits.
* Same phone again within *Merge repeat submissions within* hours → the existing lead gets a note,
  no duplicate.
* Assignment: none, one person, or round-robin between active Sales/Support agents.
* Welcome message: optional **approved WhatsApp template** (Meta allows only a template as the first
  message to a new customer). The template must exist and be APPROVED in Template Builder.

## API (inside a business; `X-Business-Id`)
`GET /api/leads?q&status&source&assigned=none|me|<id>&from&to&page&pageSize&sort` ·
`GET /api/leads/meta` · `POST /api/leads` · `PUT /api/leads/:id` · `DELETE /api/leads/:id` ·
`POST /api/imports` (multipart `file`) · `POST /api/imports/:id/validate {mapping, options}` ·
`POST /api/imports/:id/commit {mapping, options}` · `GET /api/imports` · `GET /api/imports/:id` ·
`GET /api/imports/:id/error-report` · `DELETE /api/imports/:id` (frees the stored file) ·
`GET|POST /api/lead-forms` · `PUT|DELETE /api/lead-forms/:id` · `POST /api/lead-forms/:id/rotate-key`

## Rollback
069 is additive: drop the trigger `storage_imports`, function `trg_storage_imports`, tables
`lead_forms`, `imports`, `leads`.
