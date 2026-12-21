-- Locked-PDF passwords typed in Messenger: scrub what was stored before the fix (privacy fix, 2026-11-30).
--
-- Since #1913 / #1922 / #1926 a borrower asked for the password of a locked proof-of-income PDF could reply with it
-- in Messenger, and that text was saved like any message. From this release sendpulse-events hides such a reply
-- before anything stores it (supabase/functions/_shared/pdfPasswordReply.ts): only '🔒 password sent (hidden)' is
-- saved or forwarded. This migration overwrites (never deletes) the copies already in the database that can be
-- tied to a password ask:
--
--   a "password ask"  = pre_screenings.grade.pdf_unlock_asked_at (the 🔒 Messenger ask), or an income document sent
--                       back as password-protected (verdict 'resend', resend_reason 'password_protected', notified_at:
--                       its message says "reply in our Messenger chat with the password").
--   scrubbed          = a message from that borrower (by user id or by their Messenger contact id) in the 3 days
--                       after the ask whose text looks like a password (app_private.pdf_password_like, the SQL twin
--                       of _shared/pdfPasswordShape.ts; both are tested on the same examples), in:
--                         public.messenger_contact_events.payload  → {"redacted":"pdf_password","last_message":"🔒 …"}
--                         public.widget_messages.body (the Messenger support ticket; first line only)
--                         public.team_posts.body (the old "replied after the locked-PDF ask (maybe the password)" card)
--   NOT touched       = pre_screenings.followup_answers / asks (answers the team and the AI score) and every message
--                       that doesn't look like a password. supabase/queries/pdf_password_candidates.sql lists them,
--                       read-only, for a person to review.
-- Out of reach of SQL: the Telegram cards, the Discord ticket threads, SendPulse's / Facebook's own inbox, the AI
-- providers that already read a message, and edge function logs.
--
-- Safe to run twice: a scrubbed row no longer looks like a password, so a second run changes 0 rows. Prints counts.

create schema if not exists app_private;

-- The SQL twin of looksLikePasswordReply (supabase/functions/_shared/pdfPasswordShape.ts). Keep the two in step.
create or replace function app_private.pdf_password_like(p_text text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_t text := btrim(coalesce(p_text, ''));
  v_w text;
  v_low text;
  v_rest text[] := '{}';
  v_kw boolean := false;
  v_filler constant text[] := array['po','opo','ito','eto','heto','iyan','yan','yung','ung','ang','ng','na','nya','niya','ko','ay','is',
    'its','it''s','it','my','the','this','here','sir','maam','ma''am','mam','miss','pala','lang','ata','yata','e','eh','ok','okay','oo',
    'hi','hello','nga','kasi','adalah','ini','nih','kak','ya'];
  v_keyword constant text[] := array['password','pass','passcode','passwd','pw','pwd','sandi','kata'];
  v_stop constant text[] := array['proof','proofs','photo','photos','litrato','reward','rewards','spin','docs','menu','start','thanks',
    'thank','thankyou','salamat','noted','sige','okey','okie','done','sent','yes','yup','yeah','nope','wait','please','sorry',
    'goodmorning','goodafternoon','goodevening','goodnight','morning','evening','umaga','hapon','gabi','received','natanggap','paid',
    'bayad','wala','hindi','ewan','alam','unlocked','unlock','resend','screenshot','screenshots','ready','tapos','nasend','napadala',
    'help','tulong','already','tomorrow','bukas','mamaya','later','cancel','confirm','confirmed','payslip','statement','gcash','maya',
    'terima','kasih','sudah','belum','tidak','nothing','forgot','nakalimutan',
    'php','peso','pesos','usd','idr','about','around','mga','salary','sahod','sweldo','income','kita','monthly','month','months',
    'year','years','days','weeks','hours','what','where','which','when','why','ano','anong','saan','nasaan','paano','bakit',
    'alin','apa','mana','bagaimana','kenapa'];
  v_a text;
  v_b text;
begin
  if v_t = '' or char_length(v_t) > 200 then return false; end if;
  foreach v_w in array regexp_split_to_array(v_t, '\s+') loop
    v_w := regexp_replace(v_w, '^["''“”‘’`(\[{<]+|["''“”‘’`)\]}>.,!?:;]+$', '', 'g');
    continue when v_w = '';
    v_low := regexp_replace(lower(v_w), '[:=]+$', '');
    if v_low = any(v_keyword) then
      v_kw := true;
    elsif not (v_low = any(v_filler)) and v_w !~ '^[:=-]+$' then
      v_rest := v_rest || v_w;
    end if;
  end loop;

  if cardinality(v_rest) = 1 then
    v_w := v_rest[1];
    if char_length(v_w) < 4 or char_length(v_w) > 64 then return false; end if;
    if v_w ~* '^(https?:|www\.)' or position('://' in v_w) > 0 then return false; end if;
    if regexp_replace(v_w, '[-.]', '', 'g') ~ '^(\+?63|0)9[0-9]{9}$' then return false; end if;
    if lower(v_w) = any(v_stop) then return false; end if;
    -- after "password" any word counts; alone, only a clear password shape
    return v_kw or (v_w ~ '[[:alpha:]]' and v_w ~ '[0-9]') or v_w ~ '^[0-9]{8}$';
  end if;
  -- GCash's surname + last 4 digits typed with a space: "delacruz 1234".
  if not v_kw and cardinality(v_rest) = 2 then
    v_a := v_rest[1];
    v_b := v_rest[2];
    return (v_a ~ '^[[:alpha:]]{3,}$' and not (lower(v_a) = any(v_stop)) and v_b ~ '^[0-9]{4}$')
        or (v_b ~ '^[[:alpha:]]{3,}$' and not (lower(v_b) = any(v_stop)) and v_a ~ '^[0-9]{4}$');
  end if;
  if v_kw and cardinality(v_rest) between 2 and 3 then
    foreach v_w in array v_rest loop
      if char_length(v_w) between 4 and 64
         and not (v_w ~* '^(https?:|www\.)' or position('://' in v_w) > 0)
         and not (regexp_replace(v_w, '[-.]', '', 'g') ~ '^(\+?63|0)9[0-9]{9}$')
         and not (lower(v_w) = any(v_stop))
         and ((v_w ~ '[[:alpha:]]' and v_w ~ '[0-9]') or v_w ~ '^[0-9]{8}$') then
        return true;
      end if;
    end loop;
  end if;
  return false;
end
$$;
revoke all on function app_private.pdf_password_like(text) from public, anon, authenticated;

-- The asks: who, and from when (3 days after each counts, like the live gate's window).
create or replace function app_private.pdf_password_asks()
returns table (user_id uuid, contact_id text, asked_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with asks as (
    select ps.user_id, (ps.grade->>'pdf_unlock_asked_at')::timestamptz as asked_at
      from public.pre_screenings ps
     where ps.user_id is not null
       -- an ISO time, as askToUnlockPdf writes it (anything else is skipped, never a failed migration)
       and coalesce(ps.grade->>'pdf_unlock_asked_at', '') ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}'
    union all
    select d.user_id, d.notified_at
      from public.income_documents d
     where d.verdict = 'resend' and d.resend_reason = 'password_protected' and d.notified_at is not null
  )
  select a.user_id, u.messenger_psid, a.asked_at from asks a left join public.users u on u.id = a.user_id
$$;
revoke all on function app_private.pdf_password_asks() from public, anon, authenticated;

-- The scrub itself (service role only; also what the test suite calls). Returns what it changed.
create or replace function app_private.hide_pdf_passwords()
returns table (contact_events integer, ticket_messages integer, team_posts integer)
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_hidden constant text := '🔒 password sent (hidden)';
  v_events integer := 0;
  v_tickets integer := 0;
  v_posts integer := 0;
begin
  -- 1. messenger_contact_events: the whole payload goes (info nests the text; last_message is what readers look at).
  update public.messenger_contact_events e
     set payload = jsonb_build_object('redacted', 'pdf_password', 'last_message', v_hidden)
   where e.kind = 'message'
     and e.payload is not null
     and coalesce(e.payload->>'redacted', '') <> 'pdf_password'
     and exists (
       select 1 from app_private.pdf_password_asks() a
        where (e.user_id = a.user_id or (a.contact_id is not null and e.contact_id = a.contact_id))
          and e.occurred_at >= a.asked_at and e.occurred_at < a.asked_at + interval '3 days')
     and (app_private.pdf_password_like(e.payload->>'last_message')
          or app_private.pdf_password_like(e.payload #>> '{info,message,channel_data,message,text}')
          or app_private.pdf_password_like(e.payload #>> '{info,message,text}'));
  get diagnostics v_events = row_count;

  -- 2. The Messenger support ticket (widget_messages; the table comes from the support widget, so it may be absent).
  -- Its own guard: the table is defined outside this repo (columns as read by messengerSmartAck / relayAgentReply:
  -- id, conversation_id, sender, body, created_at). If they ever differ, this part is skipped, not the migration.
  if to_regclass('public.widget_messages') is not null and to_regclass('public.widget_conversations') is not null then
   begin
    execute $q$
      update public.widget_messages m
         set body = $1 || substr(m.body, char_length(split_part(m.body, E'\n', 1)) + 1)
        from public.widget_conversations c
       where c.id = m.conversation_id
         and c.messenger_contact_id is not null
         and coalesce(m.sender, '') not in ('agent', 'system', 'instant_wallet')
         and app_private.pdf_password_like(split_part(m.body, E'\n', 1))
         and exists (
           select 1 from app_private.pdf_password_asks() a
            where a.contact_id = c.messenger_contact_id
              and m.created_at >= a.asked_at and m.created_at < a.asked_at + interval '3 days')
    $q$ using v_hidden;
    get diagnostics v_tickets = row_count;
   exception when undefined_column or undefined_table or datatype_mismatch or undefined_function then
    raise warning 'hide_pdf_passwords: widget_messages skipped (%); review it with supabase/queries/pdf_password_candidates.sql', sqlerrm;
    v_tickets := -1;
   end;
  end if;

  -- 3. Team posts saved on the Admin page with the old card's quote of the reply.
  if to_regclass('public.team_posts') is not null then
    update public.team_posts p
       set body = regexp_replace(p.body, ' \(maybe the password\):\n“[^”]*”', ':' || E'\n' || v_hidden, 'g')
     where p.body like '%replied after the locked-PDF ask (maybe the password):%'
       and p.body ~ '\(maybe the password\):\n“[^”]*”';
    get diagnostics v_posts = row_count;
  end if;

  return query select v_events, v_tickets, v_posts;
end
$$;
revoke all on function app_private.hide_pdf_passwords() from public, anon, authenticated;

-- Run it now and say what it did.
do $$
declare r record;
begin
  select * into r from app_private.hide_pdf_passwords();
  raise notice 'hide_pdf_passwords: messenger_contact_events scrubbed %, widget_messages scrubbed %, team_posts scrubbed %',
    r.contact_events, r.ticket_messages, r.team_posts;
end
$$;
