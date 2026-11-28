# Business Admin and business teams (v25, migration 068)

## Who can do what
| Who | Scope |
|---|---|
| **Super Admin** (`forgecrm_users.role = 'admin'`) | Every business. Opens any business from the Businesses page without logging in again (the app sends `X-Business-Id`; the server checks it on every request). Inside a business they keep their own identity; their actions are logged as `super_admin`. Only they change storage/usage limits, and the name, email or password of a person who works for more than one business. |
| **Business Admin** (`business_admin`) | Everything in **their** business except usage/storage limits: settings, WhatsApp, automations, campaigns, customers, reports, storage page, **Team** (add, edit, deactivate, reset password, invite, remove) and the **audit log**. |
| Business Manager | Runs the business; sees the team but cannot change it. |
| Supervisor, Support Agent, **Sales Agent**, Campaign Manager, Analyst | Presets (see `backend/src/permissions.js`). |
| **Custom role** | Starts with no permissions; the admin names it (e.g. "Accounts") and ticks exactly what it may do. |

Any role can be customised per person (tick/untick permissions). Permissions are checked
on the server on every request; a change applies on the person's next click.

## Rules the server enforces
* Everything is limited to the selected business (membership check + PostgreSQL RLS).
* A Business Admin cannot deactivate, demote, reset or remove **themselves**, and a business
  always keeps at least one active Business Admin (the Super Admin can override).
* Platform admins cannot be added to or changed from a business team.
* Deactivating someone in one business blocks them there immediately (`403 MEMBER_DEACTIVATED`)
  without touching their account or other businesses.
* Removing someone unassigns their customers and deals in that business (records stay) and signs them out.
* Password reset makes a one-time temporary password, signs the person out everywhere and
  forces a new password at next login. Passwords and tokens are never written to logs.

## Invitations
*Team → Invite by link* creates a one-time link (`#/invite/<token>`, valid `INVITE_EXPIRY_DAYS`, default 7).
Only a SHA-256 of the token is stored. New people choose their own password; someone who
already has an account confirms it with their current password. Links can be revoked.
No email server is needed: copy the link and send it by WhatsApp or email.

## Audit log
Every successful write inside a business (any POST/PUT/PATCH/DELETE) is recorded automatically
with: user, their role there (or `super_admin`), IP, method, path, result code and the names of
the fields sent (never values of password/token/secret/key fields). Team actions get readable
names (`team.member_created`, `team.password_reset`, `team.invite_accepted`, …).
The table is append-only for the business database role. *Team → Audit log* shows it
(permission `audit.view`); *Activity* on a member shows that person's trail.

## API (inside a business: send `X-Business-Id`)
| Method | Path | Permission |
|---|---|---|
| GET | `/api/business-team` | team.view or team.manage |
| POST | `/api/business-team` `{ name, email, role, actions?, customRoleName?, title?, password? }` | team.manage |
| PUT | `/api/business-team/:userId` `{ role?, actions?, customRoleName?, title?, name?, email? }` | team.manage |
| POST | `/api/business-team/:userId/status` `{ active }` | team.manage |
| POST | `/api/business-team/:userId/reset-password` | team.manage |
| DELETE | `/api/business-team/:userId` | team.manage |
| GET | `/api/business-team/:userId/activity` | team.view / team.manage / audit.view |
| GET/POST | `/api/business-team/invites` | team.manage |
| DELETE | `/api/business-team/invites/:id` | team.manage |
| GET | `/api/business-audit-log?userId=&q=&before=&limit=` | audit.view |
| GET | `/api/invites/:token` (public, rate-limited) | — |
| POST | `/api/invites/:token/accept` `{ name, password }` (public, rate-limited) | — |

## Rollback
068 is additive. To undo: drop `business_invites`; drop columns `is_active, title, custom_role_name,
added_by, updated_at` from `business_members` (first change any `business_admin`, `sales_agent`,
`custom` roles back to an older role and restore the old role check); drop the new
`business_audit_log` columns and policies.
