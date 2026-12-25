// The rules of the paper reminders that only the database knows (paper_nudge_sweep). The behaviour itself was rehearsed on the
// database; this keeps the lines from being lost in a later edit of the file.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261225222000_paper_nudges.sql'), 'utf8');
const body = (name: string) => {
   const from = sql.indexOf(`create or replace function app_private.${name}(`);
   expect(from).toBeGreaterThan(-1);
   return sql.slice(from, sql.indexOf('\n$$;', from));
};
const rows = body('paper_nudge_rows');
const part = (from: string, to: string) => rows.slice(rows.indexOf(from), rows.indexOf(to));

describe('who is never reminded by itself', () => {
   it('someone who wrote to us, by any way we store, for links and for the loan form', () => {
      expect(body('paper_waits_for_us')).toMatch(/or app_private\.wrote_to_us\(p_user, /);
      expect(part('link_due as (', 'drafts as (')).toContain('not app_private.paper_waits_for_us(l.user_id, l.since, l.proof_id)');
      expect(part('draft_due as (', 'due as (\n    --')).toContain('not app_private.paper_waits_for_us(d.user_id, d.updated_at)');
      for (const table of [
         'messenger_contact_events',
         'messenger_inbound',
         'widget_messages',
         'email_paper_pickups',
         'whatsapp_contact_events',
         'viber_inbox',
         'support_sessions',
         'reminder_answers',
         'cashout_checkins',
         'paper_cant_says',
         'paper_notes'
      ])
         expect(body('wrote_to_us')).toContain(`public.${table} `);
   });

   it('a loan form with a paper they said they cannot get, or wrote a note on, in the last 7 days, however often they open it', () => {
      const due = part('draft_due as (', 'due as (\n    --');
      expect(due).toContain("papers_they_spoke_of(d.user_id, p_now - interval '7 days', p_now - interval '7 days')");
      expect(due).not.toMatch(/papers_they_spoke_of\([^)]*updated_at/);
   });

   it('someone the team let through without papers; the loan form only while the papers rule is on', () => {
      expect(part('people as (', 'links as (')).toContain('and not app_private.papers_pass(u.id)');
      expect(part('drafts as (', 'draft_due as (')).toContain('and app_private.papers_rule_on()');
   });
});

describe('who can be reached', () => {
   it('the made-up addresses are the ones the email sender refuses', () => {
      const sender = readFileSync(resolve(process.cwd(), 'supabase/functions/_shared/placeholderEmail.ts'), 'utf8');
      const pattern = (text: string) => /\^\((telegram[a-z|]+)\)_\[\^@\]\+@moodeng/.exec(text)?.[1];
      expect(pattern(rows)).toBeTruthy();
      expect(pattern(rows)).toBe(pattern(sender));
      expect(rows).toContain('u.notif_account_activity is distinct from false');
   });

   it('the stuck list reads the made-up addresses the same way', () => {
      const pattern = (text: string) => /\^\((telegram[a-z|]+)\)_\[\^@\]\+@moodeng/.exec(text)?.[1];
      expect(pattern(body('person_reach'))).toBe(pattern(rows));
   });

   it('the stuck list says who to write to by hand, and counts them where they were', () => {
      const list = body('stuck_people_rows');
      expect(list).toContain('Our reminders cannot reach them: write to them by hand.');
      expect(list).toContain("'whose', g.st -> 'whose',");
      expect(list).toContain("'stage', g.st -> 'stage',");
   });

   it('nobody without a way is picked; the dry look names them', () => {
      const sweep = sql.slice(sql.indexOf('create or replace function public.paper_nudge_sweep('));
      expect(sweep).toContain('paper_nudge_rows(v_now) x where x.reachable order by');
      expect(sweep).toContain("'unreachable', v_unreachable");
   });
});

describe('what the reminder names', () => {
   it('the papers for the amount they asked, and the setting is put back also when it breaks', () => {
      expect(rows).toContain('app_private.paper_states_for(d.user_id, d.reason, d.amount)');
      expect(body('paper_states_for').match(/set_config\('moodeng\.ask_usd', v_before, true\)/g)).toHaveLength(2);
   });

   it('no reason next to where the pay arrives', () => {
      expect(rows).toContain("'code', case when x->>'id' is distinct from 'papers_pay_lands' then x->>'code' end");
   });
});
