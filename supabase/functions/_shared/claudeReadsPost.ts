// What Claude's batch found out about a person, as a post for the team (George 2027-01-02: telegram "gives us info from claude instead").
//
// The batch on George's Mac reads all papers of a person and saves one suggestion in claude_reads (lend, ask or reject, each with its
// proof). Until now only Admin → Claude's answers showed it. {"claude_reads_post": true} on kyc-cross-check, which batch.py calls after it
// saved: every new answer is posted once, under the person's sign-up card when there is one.
//
//   switch   telegram_bot_settings.claude_reads_posts = 'off' stops it. No row = on.
//   once     posted_at is set before the post goes out: two calls at the same moment never post the same answer twice.
//
// A post decides nothing and asks the borrower nothing. No score and no repay chance in it: those stay on the page.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { adminProfileUrl } from './adminProfile.ts';
import { preScreeningChat } from './preScreeningChat.ts';
import { short } from './teamCard.ts';
import { sendTelegramMessage } from './telegram.ts';

export const CLAUDE_READS_POSTS_KEY = 'claude_reads_posts';
const PER_RUN = 10;
const DAY = 86_400_000;
const MAX_TEXT = 900;
const READS_PAGE = 'https://moodeng.app/admin/claude-reads';

type Sign = { sign?: unknown; proof?: unknown };
/** The parts of claude_reads.read that go in the post (batch.py check() cleans them). */
export type ClaudeRead = {
   why?: unknown;
   questions?: unknown;
   good?: unknown;
   bad?: unknown;
   video?: { heard?: unknown; note?: unknown } | null;
};
export type Outcome = 'lend' | 'ask' | 'reject';

const HEAD: Record<Outcome, (name: string) => string> = {
   lend: (name) => `🟢 Claude read the papers of ${name}: looks fine to lend`,
   ask: (name) => `🟡 Claude read the papers of ${name}: ask before lending`,
   reject: (name) => `🔴 Claude read the papers of ${name}: Claude would say no`
};
const FOOT = 'Claude suggests, you decide. It can be wrong.';
const NOT_HEARD = '🎥 Video: Claude could not hear it. Please listen to it.';

const words = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** "₱1.5k" and "Inc. said" are no ends: a sentence ends at . ! or ? before a space and a capital letter. */
const sentences = (text: string, most: number): string =>
   text
      .split(/(?<=[.!?])\s+(?=\p{Lu})/u)
      .slice(0, most)
      .join(' ');
const signsOf = (v: unknown, most: number): string[] =>
   list(v)
      .map((s) => ({ sign: words((s as Sign | null)?.sign), proof: words((s as Sign | null)?.proof) }))
      .filter((s) => s.sign)
      .slice(0, most)
      .map((s) => (s.proof ? `${s.sign}: ${s.proof}` : s.sign));

/** The post, always under 900 characters: when it is too long, every part is cut a little shorter. Pure. */
export const claudeReadText = (name: string, outcome: Outcome, read: ClaudeRead): string => {
   const build = (cut: number) => {
      const at = (max: number) => Math.round(max * cut);
      const why = short(sentences(words(read.why), 2), at(240));
      const questions = outcome === 'ask' ? list(read.questions).map(words).filter(Boolean).slice(0, 2) : [];
      const saw = [...signsOf(read.bad, 3), ...signsOf(read.good, 2)];
      const note = words(read.video?.note);
      const video = read.video?.heard === 'no' ? NOT_HEARD : note ? `🎥 Video: ${short(note, at(140))}` : '';
      return [
         HEAD[outcome](short(name, 60) || 'somebody'),
         why,
         ...(questions.length ? ['Ask them:', ...questions.map((q, i) => `${i + 1}. ${short(q, at(160))}`)] : []),
         ...(saw.length ? ['What Claude saw:', ...saw.map((s) => `• ${short(s, at(150))}`)] : []),
         video,
         FOOT
      ]
         .filter(Boolean)
         .join('\n');
   };
   let cut = 1;
   let text = build(cut);
   while (text.length >= MAX_TEXT && cut > 0.3) text = build((cut -= 0.1));
   return text;
};

type ReadRow = { id: string; user_id: string | null; pre_screening_id: string | null; outcome: Outcome; read: ClaudeRead | null };
type CardRow = { id: string; name: string | null; user_id: string | null; team_card: { chat?: number | string; msg?: number } | null };

/** Their newest sign-up: by the answer's own id, else by their account. */
const signUpOf = async (svc: SupabaseClient, r: ReadRow): Promise<CardRow | null> => {
   if (!r.pre_screening_id && !r.user_id) return null;
   const all = svc.from('pre_screenings').select('id, name, user_id, team_card');
   const { data } = await (r.pre_screening_id ? all.eq('id', r.pre_screening_id) : all.eq('user_id', r.user_id as string))
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   return data as CardRow | null;
};
const accountName = async (svc: SupabaseClient, userId: string | null): Promise<string | null> => {
   if (!userId) return null;
   const { data } = await svc.from('users').select('display_name, username').eq('id', userId).maybeSingle();
   const u = data as { display_name?: string | null; username?: string | null } | null;
   return u?.display_name?.trim() || u?.username?.trim() || null;
};

export type PostedReads = { off?: true; would_post?: number; posted?: number; failed?: number; error?: string };
/** {"claude_reads_post": true}. `dry` only counts. Never throws. */
export async function postClaudeReads(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}): Promise<PostedReads> {
   const now = opts.now ?? Date.now();
   try {
      const { data: setting, error: unread } = await svc.from('telegram_bot_settings').select('value').eq('key', CLAUDE_READS_POSTS_KEY).maybeSingle();
      if (unread) throw new Error(unread.message);
      if (String((setting as { value?: unknown } | null)?.value ?? '').replace(/"/g, '').trim().toLowerCase() === 'off') return { off: true };
      const { data: fresh, error } = await svc
         .from('claude_reads')
         .select('id')
         .is('posted_at', null)
         .gte('created_at', new Date(now - DAY).toISOString())
         .order('created_at', { ascending: true })
         .limit(PER_RUN);
      if (error) throw new Error(error.message);
      const ids = ((fresh ?? []) as Array<{ id: string }>).map((r) => r.id);
      if (opts.dry) return { would_post: ids.length };
      if (!ids.length) return { posted: 0 };
      // Taken in one statement: of two calls at once only one gets a row back.
      const { data: mine, error: notTaken } = await svc
         .from('claude_reads')
         .update({ posted_at: new Date(now).toISOString() })
         .in('id', ids)
         .is('posted_at', null)
         .select('id, user_id, pre_screening_id, outcome, read');
      if (notTaken) throw new Error(notTaken.message);
      let posted = 0;
      let failed = 0;
      for (const r of (mine ?? []) as ReadRow[]) {
         try {
            const signUp = await signUpOf(svc, r);
            const userId = r.user_id ?? signUp?.user_id ?? null;
            const name = signUp?.name?.trim() || (await accountName(svc, userId)) || 'somebody';
            const card = signUp?.team_card?.chat && signUp.team_card.msg ? signUp.team_card : null;
            const chat = card?.chat ?? (await preScreeningChat(svc));
            if (!chat) throw new Error('no chat for the sign-up posts');
            const person = userId ? adminProfileUrl(userId) : signUp ? `https://moodeng.app/admin/pre-screening?screen=${signUp.id}` : null;
            await sendTelegramMessage(chat, claudeReadText(name, r.outcome, r.read ?? {}), {
               ...(card?.msg ? { replyToMessageId: card.msg } : {}),
               ...(userId ? { aboutUserIds: [userId] } : {}),
               inlineKeyboard: [...(person ? [[{ text: 'Open this person', url: person }]] : []), [{ text: "Claude's answers", url: READS_PAGE }]]
            });
            posted += 1;
         } catch (err) {
            failed += 1;
            console.error('claude reads: not posted', r.id, err instanceof Error ? err.message : err);
         }
      }
      return { posted, ...(failed ? { failed } : {}) };
   } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.error('claude reads: posts failed', why);
      return { error: why };
   }
}
