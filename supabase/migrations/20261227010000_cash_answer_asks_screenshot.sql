-- "I'm paid in cash" asks for the bank screenshot instead of turning the request down (George, 2026-12-27).
--
-- Before: their pay was not in the history they sent + they tapped "I'm paid in cash" on the papers screen = the request
-- was removed by itself (request_decline, reason cash_not_landed), also when they had told us their pay goes to a bank.
-- Now:
--   1. That never removes a request. request_decline.cash_not_landed is off, and off is the default.
--   2. They tapped "cash" but had named a bank, GCash or Maya on the "How do you get paid?" card: the "Where your pay
--      arrives" row stays theirs and asks once for "A screenshot of your BDO showing your pay for 30 Nov".
--   3. A history sent after the tap that still does not show the pay, or a card that says cash too: the row waits for a
--      person, as it did before 2026-12-21.
-- paper_states is patched in place (it is long, and other migrations change it too): each text must be there exactly once.
--
-- Undo: update telegram_bot_settings set value = jsonb_set(value::jsonb, '{cash_not_landed}', 'true')::text where key = 'request_decline';
--       and make app_private.cash_screenshot_ask return null.

-- The words that ask for it, or null when there is nothing to ask. src/lib/papersStep.ts (PAY_SCREENSHOT) knows these words.
create or replace function app_private.cash_screenshot_ask(p_user uuid, p_from date default null)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_said timestamptz;
  v_account text;
  v_payday date;
begin
  select c.said_at into v_said from public.paid_in_cash_says c
  where c.user_id = p_user and c.said_at > now() - interval '90 days';
  if v_said is null then return null; end if;
  v_account := nullif(btrim(app_private.pay_route_account(p_user)), '');   -- null when the card says cash, or was never filled in
  if v_account is null then return null; end if;
  select coalesce(p_from, l.payday) into v_payday
  from (select 1) one left join public.pay_landings l on l.user_id = p_user;
  if v_payday is null then return null; end if;
  -- Asked once: a history we could read came in after the tap. The pay in it ends the row; without it a person looks.
  if exists (select 1 from public.paper_sends s join public.income_documents d on d.id = s.doc_id
             where s.user_id = p_user and s.paper = 'papers_pay_lands' and s.created_at > v_said
               and d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
               and coalesce(d.extracted->>'readable', 'true') <> 'false') then
    return null;
  end if;
  return 'A screenshot of your ' || v_account || ' showing your pay for ' || to_char(v_payday, 'FMDD Mon');
exception when others then
  raise warning 'cash_screenshot_ask(%): %', p_user, sqlerrm;
  return null;
end;
$function$;
revoke all on function app_private.cash_screenshot_ask(uuid, date) from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('app_private.paper_states(uuid,text)'::regprocedure);
  v_pair text[];
  v_pairs text[][] := array[
    array[
      E'  v_none text;\n',
      E'  v_none text;\n  v_ask text;\n'],
    array[
      E'    v_again := app_private.paper_asked_again(p_user, x);\n',
      E'    v_again := app_private.paper_asked_again(p_user, x);\n'
      || E'    -- They tapped "paid in cash" but named a bank before: one screenshot of it is asked for (cash_screenshot_ask).\n'
      || E'    v_ask := case when x->>''id'' = ''papers_pay_lands'' then app_private.cash_screenshot_ask(p_user, (x->>''from'')::date) end;\n'],
    array[
      E'    elsif x->>''id'' = ''papers_pay_lands'' and exists (select 1 from public.paid_in_cash_says c\n',
      E'    elsif x->>''id'' = ''papers_pay_lands'' and v_ask is null and exists (select 1 from public.paid_in_cash_says c\n'],
    array[
      E'    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(\n',
      E'    -- What they sent before the tap is not the answer to it: the row says which screenshot, not what was wrong before.\n'
      || E'    if v_ask is not null and v_state = ''not_enough'' and v_code in (''wrong_paper'', ''old_history'', ''short_history'', ''no_money'') then\n'
      || E'      v_state := ''missing''; v_code := null; v_days := null; v_doc := null;\n'
      || E'    end if;\n'
      || E'    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(\n'],
    array[
      E'      ''hint'', case when x->>''id'' = ''papers_pay_lands'' and x->>''account'' is not null then x->>''hint''\n',
      E'      ''hint'', case when v_ask is not null then v_ask\n'
      || E'                   when x->>''id'' = ''papers_pay_lands'' and x->>''account'' is not null then x->>''hint''\n'],
    -- No "I'm paid in cash" button again: they said it, and this is the answer.
    array[
      E'      ''cash'', case when x->>''id'' = ''papers_pay_lands'' and v_state in',
      E'      ''cash'', case when v_ask is not null then null when x->>''id'' = ''papers_pay_lands'' and v_state in']
  ];
begin
  if position('cash_screenshot_ask' in v_def) > 0 then return; end if;
  foreach v_pair slice 1 in array v_pairs loop
    if (length(v_def) - length(replace(v_def, v_pair[1], ''))) / length(v_pair[1]) <> 1 then
      raise exception 'paper_states changed: not exactly one of: %', v_pair[1];
    end if;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  end loop;
  execute v_def;
end
$patch$;

do $patch$
declare
  v_def text := pg_get_functiondef('app_private.request_decline_settings()'::regprocedure);
  v_old text := 'cash_not_landed := coalesce((s->>''cash_not_landed'')::boolean, true)';
  v_err text := 'mode := ''off''; gambling := true; cash_not_landed := true;';
begin
  if position(v_old in v_def) = 0 and position(replace(v_old, 'true)', 'false)') in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 or position(v_err in v_def) = 0 then raise exception 'request_decline_settings changed'; end if;
  v_def := replace(v_def, v_old, replace(v_old, 'true)', 'false)'));
  v_def := replace(v_def, v_err, replace(v_err, 'cash_not_landed := true', 'cash_not_landed := false'));
  execute v_def;
end
$patch$;

update public.telegram_bot_settings
   set value = jsonb_set(value::jsonb, '{cash_not_landed}', 'false'::jsonb)::text
 where key = 'request_decline' and value::jsonb ->> 'cash_not_landed' is distinct from 'false';
