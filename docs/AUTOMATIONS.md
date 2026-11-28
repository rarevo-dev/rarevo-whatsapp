# Automations engine and follow-up sequences (v27, migration 070)

## What changed
| Area | Before | Now |
|---|---|---|
| Blocks that ran | Trigger, Message, Condition, Action, Delay | + **API Request**, **AI Step**, **Human Handoff**, **Run another automation** (all execute for real) |
| Saving | Builder flattened the flow to a straight line | Branches kept; every save is **checked** (`POST /chatbots/validate`) and an active automation with errors is refused with readable reasons |
| Delays | Ran in memory; lost on restart | **Stored** (`resume_at`) and resumed by the scheduler every 60 s; "wait until 10:00" uses the business time zone; max 90 days |
| History | Only the latest config | **Versions** for every change; restore from the builder (*Versions* button) |
| Failures | Run ended | **Retry from failed block** in Executions (`POST /executions/:id/retry`) |
| Actions | Many logged only | Create Lead, Update Lead Status, Update Lead Score (+/−), Start / Pause / End Sequence, Subscribe / Unsubscribe now act. *Send Email* is still not implemented and says so |

### Checks on save
One trigger; keyword triggers need a keyword; messages need content; conditions need rules; delays need a value; API blocks need an `https://` URL; sub-flows must point to another existing automation; no loops; connections must point to real blocks. Unreachable blocks are a warning.

### API Request block
Method, URL, headers, JSON body (variables filled in), *Save response as* `crm` → every top-level response field becomes `{{crm_<field>}}`, plus `{{crm_ok}}` and `{{crm_http}}`. Timeout 5–30 s, retries on 5xx/429 only. **Success** and **Error** outputs; with *Stop the flow* an error ends the run as failed. Private/internal addresses are refused unless `AUTOMATION_API_ALLOW_PRIVATE=true`.

### AI Step
Uses the business's AI model (Settings → AI models). The answer is saved as a variable (default `ai_answer`) for later messages/conditions. If the AI fails: continue with an empty answer, or stop the flow.

### Human Handoff
Assigns the chat (specific person, least busy, or round robin) and pauses bot replies for that customer.

## Follow-up sequences (new **Follow-ups** page)
- Steps: wait (minutes/hours/days) + an **approved template** and/or text. Text is only sent while the customer wrote in the last 24 h; otherwise the template is used — the first message to someone outside the window is always an approved template (Meta policy).
- Start: manually (enrol leads or numbers), automatically when a lead is created (optionally only from chosen sources), or from an automation (*Start Follow-up* action).
- Working hours and days in the business time zone; sends outside them move to the next allowed time.
- Stops: customer replies (optional), lead becomes won/lost (configurable), **STOP / UNSUBSCRIBE** from the customer opts them out of all sequences (**START** opts back in), manual *Stop*, or an automation's *Stop Follow-ups*.
- One active enrolment per customer per sequence. Failed sends retry 3× (15 min apart) except policy failures (outside 24 h without template, template not approved), which are recorded with the reason.
- Every send is in the enrolment history (time, step, sent/failed/skipped, reason).

## API
```
GET/POST /follow-ups      PUT/DELETE /follow-ups/:id
GET  /follow-ups/:id/enrollments?status=active|completed|stopped|failed
POST /follow-ups/:id/enroll {leadIds:[], phones:[]}
POST /follow-up-enrollments/:id/stop
POST /follow-ups/run-now
POST /chatbots/validate {config,id}
GET  /chatbots/:id/versions   GET /chatbots/:id/versions/:v   POST /chatbots/:id/versions/:v/restore
POST /executions/:id/retry
```

## Environment
`SCHEDULER_INTERVAL_MS` (default 60000), `AUTOMATION_API_ALLOW_PRIVATE` (default false).
