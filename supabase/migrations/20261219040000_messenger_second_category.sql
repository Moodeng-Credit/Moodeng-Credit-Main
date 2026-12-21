-- Two AIs name each Messenger photo (George 2026-12-19: "use both and check they agree"). category stays the label;
-- second_category is what the second AI (DeepSeek) said when both looked. Null = only one AI looked, or a person sorted it.
alter table public.messenger_attachments add column if not exists second_category text;
comment on column public.messenger_attachments.second_category is
  'What the second AI called the photo when both looked. Null = only one AI looked. Differs from category = a person should check.';
