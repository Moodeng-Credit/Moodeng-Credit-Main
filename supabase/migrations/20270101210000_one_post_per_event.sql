-- The team's posts: one thing that happened = one post (2027-01-01, round 1 of the clean-up).
--
-- 1) call_queue_nudge: "📞 9 calls not made today" at 3 PM in Manila repeated the last line of the morning's Loans Due list. It only comes when
--    the number is another one by then. loan-weekly-digest saves the morning's number (setting call_queue_morning); without it the line comes as
--    before, so this can go before or after the function.
-- 2) How loud the new first lines are (public.team_post_rules):
--      a payment somebody has to book, a limit that did not grow  → NEEDS YOU, also at night
--      a paper that decided itself, or was sent back              → without sound
--      "Paper read: …" (the line where the card is not)          → without sound
--      "✅ … repaid $… · N loans left" in Loans Due               → saved, not posted ("✅ Loan repaid" says it in Repayments & Ops)
--
-- Nothing is sent by this file. Safe to run again.
set lock_timeout = '3s';

-- ── 1 ── ───────────────────────────────────────────────────────────────────────
-- From the live definition; my lines are marked.
create or replace function public.call_queue_nudge(p_at timestamp with time zone default now(), p_dry boolean default false)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_day date := (p_at at time zone 'Asia/Manila')::date;
  v_hour int := extract(hour from p_at at time zone 'Asia/Manila')::int;
  v_n int;
  v_said jsonb; -- 20270101210000
begin
  if not app_private.call_queue_on() then return null; end if;
  if v_hour < 15 then return null; end if;
  if not coalesce(p_dry, false) and exists (select 1 from public.call_queue_nudges n where n.day = v_day) then return null; end if;
  select count(*)::int into v_n from private.call_queue_rows() r where not r.night or v_hour >= 17;
  if coalesce(p_dry, false) or v_n = 0 then return v_n; end if;
  insert into public.call_queue_nudges (day, rows) values (v_day, v_n) on conflict (day) do nothing;
  if not found then return null; end if;
  -- 20270101210000: the same number as this morning's list (which counts night-shift people too) is no news. The day stays recorded, so a
  -- later hour does not ask again.
  begin
    select s.value::jsonb into v_said from public.telegram_bot_settings s where s.key = 'call_queue_morning';
  exception when others then
    v_said := null; -- unreadable = not known: the line comes
  end;
  if v_said->>'day' = v_day::text and v_said->>'n' = (select count(*)::text from private.call_queue_rows()) then return v_n; end if;
  if not private.call_queue_post('📞 ' || v_n || case when v_n = 1 then ' call' else ' calls' end
       || ' not made today: https://moodeng.app/admin/call-today') then
    delete from public.call_queue_nudges where day = v_day;
    return null;
  end if;
  return v_n;
end;
$function$;
revoke all on function public.call_queue_nudge(timestamp with time zone, boolean) from public, anon, authenticated;
grant execute on function public.call_queue_nudge(timestamp with time zone, boolean) to service_role;

-- ── 2 ── ───────────────────────────────────────────────────────────────────────
insert into public.team_post_rules (position, pattern, level, label, chat_key, urgent, active, note)
select r.position, r.pattern, r.level, r.label, r.chat_key, r.urgent, true, r.note
  from (values
    (8,  '^🛑 (Payment to check|Limit did not grow) · ',                                        'act', 'payments to book',        null,                true,  'moneyNote.ts'),
    (47, '^✅ .+ repaid .*· ([0-9]+ loans? left, |no loans left on the list)',                   'log', 'repaid, loans left',      'loans_due_chat_id', false, 'teamLoansDue.ts: "✅ Loan repaid" says it in Repayments & Ops'),
    (58, '^(✅ APPROVED BY ITSELF|🚫 TURNED DOWN BY ITSELF|↩️ SENT BACK TO THEM) · ',           'fyi', 'papers decided by a rule', null,               false, 'proofPost.ts'),
    (58, '^📄 Paper read: ',                                                                    'fyi', 'papers read',             null,                false, 'incomeDocs.ts: the one line in the group that does not get the card')
  ) as r(position, pattern, level, label, chat_key, urgent, note)
 where not exists (select 1 from public.team_post_rules t where t.pattern = r.pattern);
