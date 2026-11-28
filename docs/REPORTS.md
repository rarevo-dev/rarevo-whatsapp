# Reports (v28)

## Business → Reports (sidebar, needs *reports.view*)
Date range (7 / 30 / 90 days or any From–To up to 366 days), grouped by day in the **business time zone**.
| Section | What it counts |
|---|---|
| Customer growth | New contacts per day; total; opted out |
| Lead sources | Leads in the period by source, won / lost, conversion % |
| Enquiry trend | Leads per day by their original enquiry date |
| WhatsApp conversations | Messages received / sent per day, conversations, failed sends |
| Agent performance | Per member: replies sent from Chats (from the audit log, failed sends excluded), customers currently assigned, leads, won, conversion, last action |
| Campaign performance | Campaigns created in the period: recipients, sent, delivered, read, failed, delivery % and read rate (test sends excluded) |
| Automation performance | Per automation: runs, completed, failed, waiting, customers, success % |
| Conversion | Leads by status; conversion = won ÷ leads; win rate = won ÷ (won + lost) |
| Storage consumption | Used / limit and by file type |

**Export** (needs *reports.export*): whole report as Excel (one sheet per section) or CSV, or any single section as CSV. Every export is written to the business audit log (who, range, format, section). Text that looks like a spreadsheet formula is neutralised.

## Super Admin → Businesses → Reports
Total / active / suspended / onboarding businesses, employees (each person counted once), customers, conversations, messages and leads in the period, platform storage; daily platform activity; business-wise usage table (click a business to open its own report). Excel/CSV export. Days use `PLATFORM_TIMEZONE` (default Asia/Kolkata).

## API
```
GET /api/reports?from=YYYY-MM-DD&to=YYYY-MM-DD
GET /api/reports/export?from&to&format=xlsx|csv&section=lead-sources   (sections: summary, customer-growth, lead-sources, enquiry-trend, conversations, agent-performance, campaigns, automations, conversion, storage)
GET /api/admin/reports?from&to
GET /api/admin/reports/export?from&to&format=xlsx|csv&section=totals|businesses|daily-activity
```
