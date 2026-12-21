-- Call follow-ups (call sheet Done → proof link with Emma's fixed asks): when they send it, the AI's
-- read of the files and answers is saved here and shown under the request. Never a decision.
-- Shape: {"lines": ["…"], "worry": "none" | "some" | "serious", "at": "<iso>"}
alter table public.proof_requests add column if not exists ai_read jsonb;
