-- 2027-01-02, with 20270103200000: the automatic no for "asked to borrow over ₱2,000" is final, so it only hits clear cases.
-- Left out now: people in Indonesia and messages that name rupiah (500,000 rupiah is a small loan), and people who already sent
-- their sign-up (a person looks at their answers first). Nothing else changes; the table, switches and timer stay as they are.

-- The pesos a message ASKS for, or null: only an amount right after "borrow / loan of / need / can I get ...", above 2,000.
-- A doubtful message gives null: a no here is final, a missed one only means a person reads it.
create or replace function app_private.big_ask_amount(p_text text) returns numeric
language plpgsql immutable set search_path = '' as $fn$
declare
  t text;
  a constant text := '(?:php ?|p ?)?([0-9]+(?:\.[0-9]+)?) ?(k|thousand|libo)?(?: ?(?:pesos?|php))?\y';
  p text;
  m text[];
  n numeric;
  best numeric;
begin
  if p_text is null then return null; end if;
  t := replace(replace(lower(p_text), '₱', ' php '), '’', '''');
  t := regexp_replace(t, '([0-9]),([0-9]{3})', '\1\2', 'g');
  t := regexp_replace(t, '\s+', ' ', 'g');
  -- talk about money already borrowed, owed or paid, or dollars: a person reads it
  if t ~ '\y(paid|balance|already|borrowed|usdc|usd|dollars?|my loans?|my utang|scam(med)?)\y|\$' then return null; end if;
  -- rupiah, also written against the number (rp500000): always far above 2,000, and not pesos
  if t ~ '(^|[^a-z])(rp|idr|rupiah|juta|jt|ribu|rb)([^a-z]|$)' then return null; end if;
  if t ~ '\y(don''?t|do not|not|no longer|never|won''?t|hindi|wala)\y[^.?!]{0,25}\y(need|want|borrow|ask|apply|utang|hiram|loan)' then return null; end if;
  foreach p in array array[
    '\y(?:borrow|lend me|pahiram|hiram|umutang|mangutang|manghiram|utang)\y(?: (?:of|for|ng|po|me|ako|ba|about|around|up to|upto|at least|atleast|worth|amount of|a|an|loan of|loan)){0,4} ' || a,
    '\y(?:loan|avail|apply for)\y(?: (?:of|a|an|loan|amounting to|worth|about|around|for|ng|po|ba|up to|at least|atleast|me)){0,4} ' || a,
    '\y(?:need|want|kailangan(?: ko)?(?: po)?)\y(?: (?:ng|about|around|at least|atleast|po|a|an|loan|of|worth)){0,4} ' || a,
    '\y(?:can|could|may) i (?:get|have|avail(?: of)?|ask for)\y(?: (?:a|an|loan|of|worth)){0,3} ' || a
  ] loop
    m := regexp_match(t, p);
    continue when m is null or length(m[1]) > 9;
    n := m[1]::numeric * (case when m[2] is null then 1 else 1000 end);
    continue when m[2] is null and n between 2020 and 2035;  -- a year
    if n > 2000 and n < 100000000 and n > coalesce(best, 0) then best := n; end if;
  end loop;
  return best;
end
$fn$;

create or replace function app_private.big_ask_sweep(p_dry boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_since timestamptz;
  v_today int;
  v_url text;
  v_key text;
  v_req bigint;
  r record;
  v_out jsonb := '[]'::jsonb;
begin
  if not p_dry and not exists (select 1 from public.telegram_bot_settings where key = 'big_ask_reject' and lower(btrim(value)) = 'on') then
    return jsonb_build_object('off', true);
  end if;
  select nullif(btrim(value), '')::timestamptz into v_since from public.telegram_bot_settings where key = 'big_ask_reject_since';
  if not p_dry and v_since is null then return jsonb_build_object('off', true); end if;
  select count(*) into v_today from app_private.big_ask_rejects where at > now() - interval '1 day';

  for r in
    select distinct on (u.id) u.id as user_id, e.id as event_id, e.payload #>> '{info,message,channel_data,message,text}' as msg,
           app_private.big_ask_amount(e.payload #>> '{info,message,channel_data,message,text}') as amount
      from public.messenger_contact_events e
      left join public.messenger_contacts c on c.contact_id = e.contact_id
      join public.users u on u.id = coalesce(e.user_id, c.user_id)
     where e.kind = 'message'
       and e.occurred_at > greatest(coalesce(v_since, '-infinity'::timestamptz), now() - interval '3 days')
       and app_private.big_ask_amount(e.payload #>> '{info,message,channel_data,message,text}') is not null
       and coalesce(u.loan_access_status::text, 'none') not in ('approved', 'rejected')
       and coalesce(u.user_role::text, '') <> 'affiliate'
       and not exists (select 1 from public.loans l where l.borrower_user_id = u.id or l.lender_user_id = u.id)
       and not exists (select 1 from public.pre_screenings s where s.user_id = u.id and s.team_decision = 'good')
       -- Indonesia counts in rupiah; a sign-up that was sent is for a person to decide
       and u.market is distinct from 'ID'
       -- market is set late in the sign-up: their phone's language or clock says it earlier
       and coalesce(u.preferred_locale::text, '') not ilike 'id%'
       and coalesce(u.timezone::text, '') !~ '(Jakarta|Makassar|Jayapura|Pontianak)'
       and not exists (select 1 from public.pre_screenings s where s.user_id = u.id and s.sent_at is not null)
       -- asked for once; tried again only when that did not go through
       and not exists (select 1 from app_private.big_ask_rejects b where b.user_id = u.id and (b.tries >= 3 or b.at > now() - interval '30 minutes'))
     order by u.id, e.occurred_at
     limit 5
  loop
    if p_dry then
      v_out := v_out || jsonb_build_object('user_id', r.user_id, 'amount', r.amount);
      continue;
    end if;
    exit when v_today >= 10;
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1;
    select decrypted_secret into v_key from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1;
    exit when v_url is null or v_key is null;
    select net.http_post(
      url := v_url || '/functions/v1/loan-access',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
      body := jsonb_build_object('action', 'reject_user', 'user_id', r.user_id, 'by', 'auto: asked for over ₱2,000'),
      timeout_milliseconds := 60000
    ) into v_req;
    insert into app_private.big_ask_rejects (user_id, event_id, message, amount, request_id)
    values (r.user_id, r.event_id, left(r.msg, 500), r.amount, v_req)
    on conflict (user_id) do update set tries = app_private.big_ask_rejects.tries + 1, at = now(), request_id = excluded.request_id;
    v_today := v_today + 1;
    v_out := v_out || jsonb_build_object('user_id', r.user_id, 'amount', r.amount);
  end loop;
  return jsonb_build_object('rejected', v_out, 'dry', p_dry);
end
$fn$;

revoke all on function app_private.big_ask_sweep(boolean) from public;
