-- The "second account" post of messenger-stuck-alerts (messengerStuckAlert.ts) now says whose second account it is:
-- "👯 Second account of <name>" in place of "👯 Second account — <name>". It also goes out when our bot refused the
-- person's code because that Facebook is already on another account (duplicate_account_events 'messenger_refused'),
-- where it used to go out as "📵 Facebook not confirmed" with NEEDS YOU.
-- Its rule must know the new first line, or the post would fall under no rule. Both spellings, so a function that still
-- runs the older text keeps its rule. Level, area and everything else stay as they are (normal: nobody has to act).
-- Rollback: update public.team_post_rules set pattern = '^👯 Second account — ' where pattern = '^👯 Second account (—|of) ';
update public.team_post_rules
   set pattern = '^👯 Second account (—|of) '
 where pattern = '^👯 Second account — ';
