-- 094: "already handled": the team spoke to the customer outside Rarevo, for example by call. Additive only.
-- The customer's messages up to this time need no answer. A newer message makes the chat wait again.
ALTER TABLE coexistence.contacts ADD COLUMN IF NOT EXISTS handled_at TIMESTAMPTZ;
