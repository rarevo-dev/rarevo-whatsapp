# Rarevo v23 — audit against the master upgrade brief (2026-11-28)

Checked by reading the code and, where marked **tested**, by running the real backend
code against PostgreSQL 16 (see `docs/TESTING.md`).

Legend: ✅ done · 🟡 partial · ❌ missing · 🐞 broken

## 1. Admin architecture
| Item | Status | Notes |
|---|---|---|
| Super Admin (platform owner) | ✅ | `forgecrm_users.role = 'admin'`. Holds every action in every business. |
| Business context switching without re-login | ✅ | `X-Business-Id` header → `tenantMiddleware` checks access and runs the request inside RLS (`SET ROLE forgechat_tenant`). Super Admin keeps own identity. |
| Audit of Super Admin actions inside a business | ✅ v25 | `business_audit_log` exists and `logBusinessAction` is used by business/member/export routes; not every write route logs yet. |
| Business Admin role | ✅ v25 | Closest is `business_manager` (all actions except `limits.edit`). No separate "Business Admin" role that can manage its own team — team management (`/team`, `/businesses/:id/members`) is Super-Admin-only. |
| Roles: Manager, Supervisor, Support Agent, Campaign Manager, Analyst | ✅ | `permissions.js` presets + per-member grant/revoke overrides (server-enforced). |
| Roles: Sales Agent, Custom role | ✅ v25 | |

## 2. Multi-tenant database
| Item | Status |
|---|---|
| One central PostgreSQL, `business_id` on tenant tables, FK + index | ✅ (migration 058, 30+ tables) |
| Row Level Security on every tenant table | ✅ **tested** (other business's number fires nothing; stats per business) |
| Business id taken from validated server context, not trusted from client | ✅ (`tenantMiddleware`) |
| Background jobs scoped to business | ✅ (`runInBusiness`, `forEachActiveBusiness`) |
| `media_objects` (file bytes) has no `business_id` | 🟡 reached only through `media_library` (which has it) |

## 3. Storage management — ✅ built in v24
No allocation, no usage accounting, no limit enforcement, no storage dashboards.
Files are stored in three places: `media_objects` (Media Library bytes, Postgres),
`/app/media` (downloaded WhatsApp media, size in `chat_history.media_size_bytes`),
`/app/uploads` (profile pictures, user-level).

## 4. Super Admin business dashboard
| Item | Status |
|---|---|
| Business cards, create/edit/archive/restore/delete, WhatsApp connect, health | ✅ (`BusinessesPage`, `/businesses`, `/businesses/overview`) |
| Storage bar, allocation, storage action, admin name/email on cards | ✅ v24 |

## 5. Imports, leads, website
| Item | Status |
|---|---|
| Contacts import (xlsx/csv) + list + export | ✅ v26 (leads import wizard) one-step import (`POST /contacts/import`); no mapping/preview/validation report/history |
| Leads (date/time, source, status, assignment) | ✅ v26 pipelines + deals exist; no lead source/enquiry date model |
| Website lead collection (forms/API/webhook) | ✅ v26 (`crmConnect` only *reads* leads from an external CRM) |

## 6. Automations
| Item | Status |
|---|---|
| Triggers: Meta ad, New contact, Keyword (multi), Any message; one reply per message; dedupe; limits; Live activity; stats | ✅ **tested** (v20–v23) |
| Message node (text, buttons, list, media, template) | ✅ **tested** (text, buttons) |
| Condition / Delay / Action / Handoff / AI / API / Sub-flow | ✅ v27 — see `docs/AUTOMATIONS.md` |
| Workflow versioning, retries per node | ✅ v27 |
| Follow-up sequences | ✅ v27 |

## 7. Reports, audit, security
| Item | Status |
|---|---|
| Records export (xlsx/csv, audit-logged) | ✅ |
| Super Admin platform reports / Business reports with charts | ✅ v28 — see `docs/REPORTS.md` |
| Login rate limit, bcrypt, token_version session revocation, Meta webhook HMAC, encrypted tokens, helmet | ✅ |
| Audit log on every write | ✅ v25 (every write inside a business) |
| Notifications, error log, usage warnings, customer profile, background exports, campaign retry, CSRF/upload hardening | ✅ v29 — see `docs/NOTIFICATIONS-AND-OPERATIONS.md` |

## Phases
1. ✅ (v24) **Storage management** (allocation, byte-exact ledger, enforcement 80/90/100 %, reconciliation, Super Admin + Business dashboards) and **business cards with storage** — *this delivery*.
2. ✅ (v25) Business Admin role + business-owned team management (invite, reset password, custom role, Sales Agent), full audit on writes.
3. ✅ (v26) Import wizard (mapping, preview, validation, duplicates, error report, history) + leads model + website lead API/forms.
4. Automation builder: remove `sanitizeToLinear`, real Condition/Delay/Action/Handoff/API/Sub-flow execution, versioning, retries; Follow-up sequences.
5. ✅ (v28) Reports (Super Admin + Business) with export.
