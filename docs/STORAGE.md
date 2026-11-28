# Storage management

Every business has a storage **allocation** (default `DEFAULT_STORAGE_LIMIT_GB`, 5 GB) and
**usage** measured in exact bytes.

## How usage is counted
* `coexistence.storage_files` holds one row per stored file (business, source, category,
  size in bytes, location). Usage = `SUM(size_bytes)`.
* Database triggers keep it in step inside the same transaction as the file's owner row:
  * **Media Library** (`media_library` → bytes in `media_objects`): counted on upload,
    re-counted if the size changes, removed on delete.
  * **WhatsApp media** saved to disk (`chat_history.media_storage_path/media_size_bytes`):
    counted when stored, re-counted on re-download, removed when the message is deleted.
* A file is counted once (unique `source + source_ref`). A failed upload never creates a row,
  and a Media Library upload that fails after writing bytes deletes those bytes again.
* Imports / generated exports can register files with `storage.recordFile()` (phase 3).
* Categories: excel, csv, pdf, image, video, audio, document, other. Sources: whatsapp,
  media_library, import, export, attachment, other.

## Limits
* Warnings at the business's thresholds (default 80 % and 90 %); **full** at 100 %.
* When a file would go over the allocation: uploads (Media Library, chat media, voice notes)
  return **413 `STORAGE_LIMIT`** with a readable reason; incoming WhatsApp media is not saved
  (the message itself is kept and `media_error` says why). Reading, chats and deleting files
  keep working.

## Reconciliation
Daily (and on demand: *Manage storage → Recheck usage*, `POST /api/businesses/:id/storage/reconcile`)
the ledger is rebuilt from the owning tables and checked against the real objects:
missing rows added, wrong sizes corrected, rows for missing files removed and reported,
orphan bytes in `media_objects` reported.

## API
| Method | Path | Who | Returns |
|---|---|---|---|
| GET | `/api/storage` | business members with `usage.view`, `settings.view` or `dashboard.view` (needs `X-Business-Id`) | allocation, used, remaining, %, level, by category, by source, largest 10, recent 10 |
| GET | `/api/admin/storage` | Super Admin | platform totals, per business, top 5, warnings |
| GET | `/api/admin/business-cards?search=&status=&storage=all\|warning\|full&sort=name\|newest\|oldest\|storage\|storage_pct\|customers\|employees&page=&pageSize=` | Super Admin | business cards with admin, team, customers, conversations, WhatsApp status, storage |
| PUT | `/api/businesses/:id/storage` `{ limitGb \| limitMb, warnPcts?: [80,90] }` | Super Admin (audit-logged) | new usage summary |
| POST | `/api/businesses/:id/storage/reconcile` | Super Admin (audit-logged) | reconcile report |
| POST | `/api/admin/storage/reconcile` | Super Admin | reports for all businesses |

## Screens
* **Super Admin → Businesses → Storage** (`#/storage`): totals, highest usage, businesses near
  the limit, business cards (search, status/storage filters, sort, pages) with *Open* and
  *Manage storage*. Every card on the Businesses page also shows its storage bar.
* **Business → Storage** (sidebar): allocation, used, remaining, %, warning banner, by type,
  by source, largest files, recent uploads.

## Rollback
`067` is additive. To remove it: drop the two triggers (`storage_media_library`,
`storage_chat_media`), the functions `storage_*`/`trg_storage_*`, the table
`storage_files`, and the columns `storage_limit_bytes`, `storage_warn_pcts`,
`storage_reconciled_at` on `businesses`. No other data is touched.
