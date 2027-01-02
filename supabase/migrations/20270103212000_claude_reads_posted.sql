-- Claude's suggestion about a person goes to the team as one Telegram post (_shared/claudeReadsPost.ts). posted_at = when it was taken for
-- posting, so it never goes out twice. What is there already is not posted any more.
-- Apply AFTER kyc-cross-check knows {"claude_reads_post": true}: batch.py starts to call it as soon as this column is there.
-- Off: telegram_bot_settings.claude_reads_posts = 'off'. No row = on.
alter table public.claude_reads add column if not exists posted_at timestamptz null;
update public.claude_reads set posted_at = now() where posted_at is null;
comment on column public.claude_reads.posted_at is 'When this answer was taken for its team post. Null = not posted yet (only the last day is posted).';
