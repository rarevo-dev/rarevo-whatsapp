-- 073: columns the AI-agent handoff code uses but no earlier migration created.
-- Without them, handing a chat to a human (agentHandoff.js) and the agent-status
-- endpoint (GET /api/agent-conversation) failed with "column does not exist".
-- Additive only.
ALTER TABLE coexistence.contacts
  ADD COLUMN IF NOT EXISTS agent_paused_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS agent_paused_reason TEXT,
  ADD COLUMN IF NOT EXISTS agent_paused_by     TEXT;

-- Round-robin pointer for choosing which team member receives the next handoff.
ALTER TABLE coexistence.agents
  ADD COLUMN IF NOT EXISTS handoff_rr_pointer  INTEGER;
