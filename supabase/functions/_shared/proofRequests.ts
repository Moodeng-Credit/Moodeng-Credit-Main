import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { isAgentLink } from './agentProof.ts';
import { readAgentProof, splitAgent } from './agentProofCheck.ts';
import { againMessage, askButton, askMessage, isApplicantAsk } from './applicantAskWords.ts';
import { checkBetAnswer, EXPLAIN_ITEM } from './betExplain.ts';
import { whoseNow } from './betWhoseRun.ts';
import { checkedLess, type FollowupFile, type FollowupRead, readCallFollowupAnswers, WORRY_ICON } from './callFollowups.ts';
import { isCallFollowup } from './callLink.ts';
import { postDiscord } from './discord.ts';
import { otherAccounts } from './docAccounts.ts';
import { copyGeminiGraded, DOCUMENT_SCANS_KEY, keepDocumentScan, loadAccountHolderName, scansFromRows } from './documentScans.ts';
import { type Extracted, readIncomeDoc } from './incomeDocs.ts';
import { askPdfPassword } from './lockedPdfChat.ts';
import { isLocked, openedPdf } from './lockedPdfs.ts';
import { PHOTO_READER_KEY, photoReaderIf, photoReaderOnValue } from './photoReader.ts';
import { checkProofBets } from './proofBets.ts';
import { idNameOf } from './paperChecksRun.ts';
import { loadPersonPapers } from './paperFindings.ts';
import { checkLine, type CopiedPapers, historyOf, type PayHistory, redFirst } from './proofChecks.ts';
import { sentElsewhere } from './proofOnFile.ts';
import { lastRoundUsed, nextRound, type ProofAsk, questionLines, withQuestionAnswers, writeProofQuestions } from './proofQuestions.ts';
import { loadPayLandingInputs, type StoredRead } from './payLanding.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { sayOnce, unsay } from './sayOnce.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { MIN_DAYS_DEFAULT } from './statementCoverage.ts';
import { wantedNote } from './paperAskWords.ts';
import { fetchStillNeeded, isNotAskedLine, type NotAsked, notAskedLine } from './stillNeeded.ts';
import { askingExtra, editPosted, keepPosted, postedCard, rekeepPosted, sendAsking } from './postedCard.ts';
import { sendTelegramMessage } from './telegram.ts';

// Proof requests (see the proof_requests migration): the team asks an applicant for papers or
// answers, after a call or without one, with one link (moodeng.app/proof/<token>). Nothing here decides — this only
//   send   tells the applicant on push / Messenger / Telegram (whichever they have) with the link
//   ping   tells the team (Telegram KYC chat + Discord #kyc) when they've sent it, with a summary; for a
//          call follow-up (call sheet Done, see callFollowups.ts) the AI's read of what they sent follows, and betting
//          in it gets a post of its own (proofBets.ts)
//   answers  they answered the AI's questions about it (proofQuestions.ts): one fresh read, posted with the answers
// All ride on kyc-cross-check: {"proof_request_send": id}, {"proof_request": id} and {"proof_answers": id}.

const ADMIN_URL = 'https://moodeng.app/admin/proof-requests';
export const proofLink = (token: string) => `https://moodeng.app/proof/${token}`;

type Item = {
   id: string;
   kind: 'proof' | 'question' | 'promise';
   label: string;
   hint?: string | null;
   /** When the papers rule put it on a link that was already out (20261215250000_papers_gaps). */
   added_at?: string | null;
   /** On the promise: 'limit' = the agreement about how much betting (20261223180000), else the promise after a proof. */
   terms?: string | null;
};
type Answer = { text?: string; missing?: boolean };
type FileRow = { item: string };

/** Who asks for the papers on a new loan request (migration 20261215220000_papers_rule). */
export const PAPERS_RULE = 'Papers rule';
/** Who asks about betting we accepted before: proof that people paid for it, then the promise (20261223150000). */
export const BETTING_RULE = 'Betting rule';
/** Who asks for the GCash PDF because of "Web Pay" payments (webPayAskRun.ts, public.start_web_pay_proof). */
export const WEB_PAY_CHECK = 'Web Pay check';
export const PROMISE_ITEM = 'bet_promise';

/** What the AI reads: the papers and the answers, not a promise they sign. Pure. */
const readable = (items: unknown) => (items as Item[]).filter((i): i is Item & { kind: 'proof' | 'question' } => i.kind !== 'promise');

/** What the papers rule added to a link after it was last sent: they were told about the rest already. Pure. */
export const addedSince = (items: Item[], sentAt: string | null | undefined): Item[] =>
   sentAt ? items.filter((i) => i.added_at && Date.parse(i.added_at) >= Date.parse(sentAt)) : [];

/** A paper on the link as paper_states saw it (proof_requests.papers). */
type SeenPaper = { id?: string; state?: string; code?: string | null; days?: number | null; doc?: string | null };
const dayText = (iso: string) =>
   new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * Why the history they already sent is asked for again: "I sent that already" is the first thing they think (2026-12-24: page 1 of 7
 * of a statement, and the message only said "one month of history"). `cutFrom`: the first day whose rows are missing, when its own
 * balances say the last pages are not there (photoGaps.ts tailCut). null = it was not sent, or something else is wrong. Pure.
 */
export const whyAgain = (items: Item[], papers: unknown, cutFrom?: string | null): string | null => {
   const p = (Array.isArray(papers) ? (papers as SeenPaper[]) : []).find((x) => x?.id === 'papers_history');
   if (!p || p.state !== 'not_enough' || p.code !== 'short_history' || !items.some((i) => i.id === 'papers_history')) return null;
   if (cutFrom && /^\d{4}-\d{2}-\d{2}$/.test(cutFrom)) {
      const last = new Date(Date.parse(`${cutFrom}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      return `The history you sent stops on ${dayText(last)}, so please send all its pages.`;
   }
   return Number(p.days) > 0
      ? `The history you sent shows only ${p.days} ${p.days === 1 ? 'day' : 'days'}, so please send the rest.`
      : null;
};

/**
 * What the applicant is told when the link goes out (first time or "Ask again"). It shows on a locked phone, so it never names
 * betting, a site or a sickness: what the link is about is on the page (George 2026-12-27, personUpdate.ts has the same rule). Pure.
 */
export const sendMessage = (items: Item[], askAgainNote: string | null, createdBy: string | null = null, why: string | null = null) => {
   const proofs = items.filter((i) => i.kind === 'proof').length;
   const questions = items.length - proofs;
   const what = [
      proofs ? `${proofs} ${proofs === 1 ? 'document' : 'documents'}` : '',
      questions ? `${questions} ${questions === 1 ? 'question' : 'questions'}` : ''
   ]
      .filter(Boolean)
      .join(' and ');
   // "Ask them" on the sorting board: they had no call and have no loan request yet.
   if (!askAgainNote && isApplicantAsk(items)) return askMessage(items[0]);
   if (items.length === 1 && items[0].id === PROMISE_ITEM && items[0].terms === 'limit') {
      return {
         title: 'Please read and sign ✍️',
         body: 'Your request is waiting for one thing: read our agreement and type your full name. It takes 1 minute.'
      };
   }
   if (items.length === 1 && items[0].id === EXPLAIN_ITEM) {
      return {
         title: 'One question about your loan 💬',
         body: 'Your request is waiting, not rejected. We have one question about your money history. It takes 1 minute.'
      };
   }
   if (items.length === 1 && items[0].id === PROMISE_ITEM) {
      return {
         title: 'Thank you, we accept your proof ✍️',
         body: 'One last thing for your request: read a short promise and type your full name. It takes 1 minute.'
      };
   }
   if (!askAgainNote && createdBy === BETTING_RULE && items.length === 1) {
      return {
         title: 'One more thing for your loan 📎',
         body: 'Your request is waiting, not rejected. We need one more thing about your money history. It takes about 2 minutes, no sign-in needed.'
      };
   }
   // An agent of a betting site (agentProof.ts). It also goes to people we said no to, so it promises nothing.
   if (!askAgainNote && isAgentLink(items)) {
      return {
         title: 'Show us the work you do 📎',
         body: 'You told us about the work you do for other people with an app or site. Please show us that the payments in your history were for them. Tap below to see which payments we picked. It takes about 5 minutes, no sign-in needed.'
      };
   }
   // "Web Pay" payments (webPayAsk.ts), in George's words of 2026-12-30: change them only with his yes. Nobody had a call for it and no request waits for it.
   if (!askAgainNote && createdBy === WEB_PAY_CHECK) {
      return {
         title: 'One more thing for your loan 📎',
         body: 'Some payments in your GCash screenshots do not show who got the money. Please send your GCash history for the last 30 days as a PDF. In GCash, open Transactions, then Request transaction history. GCash will email it to you. Tap below to send it.'
      };
   }
   // The papers rule: a loan request waits for these. Not a call follow-up, and never "rejected".
   if (!askAgainNote && createdBy === PAPERS_RULE) {
      return {
         title: 'One more thing for your loan 📎',
         body: `Your request is waiting, not rejected. Please send: ${items.map((i) => i.label).join(', ')}.${why ? ` ${why}` : ''} It takes about 2 minutes, no sign-in needed.`
      };
   }
   // Made on the call sheet = after a call. A link made by hand also goes to people who never had a call.
   return askAgainNote
      ? { title: 'We need a bit more from you', body: `${askAgainNote} Tap below to add it — it only takes a minute.` }
      : isCallFollowup(items)
        ? {
             title: 'One more step for your loan 📎',
             body: `Thanks for the call! Please send ${what} to back up what you told us. It takes about 2 minutes, no sign-in needed.`
          }
        : {
             title: 'One more step for your loan 📎',
             body: `Please send ${what}. It takes about 2 minutes, no sign-in needed.`
          };
};

/** The team's summary of a send, one line per item. Pure. */
export const summaryLines = (items: Item[], answers: Record<string, Answer>, files: FileRow[]) =>
   items.map((item) => {
      const a = answers[item.id] ?? {};
      if (item.kind === 'question') return `❓ ${item.label}\n   “${(a.text ?? '').slice(0, 200)}”`;
      const n = files.filter((f) => f.item === item.id).length;
      if (a.missing) return `⚠️ ${item.label} — can’t send: “${(a.text ?? '').slice(0, 200)}”`;
      return `📎 ${item.label} — ${n} ${n === 1 ? 'file' : 'files'}${a.text ? ` · “${a.text.slice(0, 120)}”` : ''}`;
   });

const personOf = (user: { username?: string | null; display_name?: string | null } | null, id: string) =>
   user?.display_name?.trim() || (user?.username ? `@${user.username}` : id.slice(0, 8));

type SignupStatement = { days_covered: number | null; date_to: string | null; files: Array<{ printed?: { to?: string } | null } | null> | null };
/**
 * A short history sent in the sign-up is only "missing" to paper_states, so its reason comes from the statement itself. When
 * its first page prints a later last day than its rows reach (statementRead.ts cutOf), its last pages were not sent. Pure.
 */
export const signupShort = (s: SignupStatement | null): { days: number; cutFrom: string | null } | null => {
   const days = Number(s?.days_covered) || 0;
   if (!s || days < 1 || days >= MIN_DAYS_DEFAULT) return null;
   const cut = !!s.date_to && (Array.isArray(s.files) ? s.files : []).some((f) => !!f?.printed?.to && f.printed.to > s.date_to!);
   return { days, cutFrom: cut ? new Date(Date.parse(`${s.date_to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : null };
};

/** whyAgain with the day their statement stops. A failed look-up never stops the message. */
const loadWhyAgain = async (supabase: SupabaseClient, items: Item[], papers: unknown, userId: string): Promise<string | null> => {
   const plain = whyAgain(items, papers);
   const history = (Array.isArray(papers) ? (papers as SeenPaper[]) : []).find((p) => p?.id === 'papers_history');
   if (!plain && history?.state === 'missing' && items.some((i) => i.id === 'papers_history')) {
      const { data: last } = await supabase
         .from('borrower_statements')
         .select('days_covered, date_to, files')
         .eq('user_id', userId)
         .in('status', ['complete', 'partial'])
         .gte('submitted_at', new Date(Date.now() - 14 * 86_400_000).toISOString())
         .order('submitted_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      const short = signupShort(last as SignupStatement | null);
      return short && whyAgain(items, [{ id: 'papers_history', state: 'not_enough', code: 'short_history', days: short.days }], short.cutFrom);
   }
   const doc = plain && (papers as SeenPaper[]).find((p) => p?.id === 'papers_history')?.doc;
   if (!doc) return plain;
   const { data } = await supabase.from('income_documents').select('unseen:extracted->unseen').eq('id', doc).maybeSingle();
   const unseen = (data as { unseen?: { from?: string; tail?: boolean }[] } | null)?.unseen;
   return whyAgain(items, papers, Array.isArray(unseen) ? unseen.find((u) => u?.tail === true)?.from : null);
};

/** Links our own rules make (as in app_private.paper_asks). */
const MADE_BY_APP = new Set([PAPERS_RULE, 'Betting rule', 'Web Pay check', 'Agent check', 'Email']);
/** Is a person of the team asking now: they made this link, or tapped "Ask again" on it? Pure. */
export const askedByTeam = (row: { created_by?: string | null; review?: string | null; reviewed_by?: string | null }): boolean =>
   row.review === 'ask_again' ? !!row.reviewed_by && !row.reviewed_by.startsWith('Papers ') : !!row.created_by && !MADE_BY_APP.has(row.created_by);

/** Send the link to the applicant on every channel they have. `again` = they never answered it: the same link once more. */
export const sendProofRequest = async (supabase: SupabaseClient, id: string, again = false) => {
   const { data: row } = await supabase
      .from('proof_requests')
      .select('id, token, user_id, items, status, review, review_note, reviewed_by, created_by, sent_at, papers')
      .eq('id', id)
      .maybeSingle();
   if (!row || row.status !== 'open') return { ok: false, error: 'not open' };
   const { data: user } = await supabase
      .from('users')
      .select('id, chat_id, notif_account_activity, messenger_psid')
      .eq('id', row.user_id)
      .maybeSingle();
   const added = addedSince(row.items as Item[], row.sent_at);
   const why = await loadWhyAgain(supabase, (added.length ? added : row.items) as Item[], row.papers, row.user_id);
   const msg = again
      ? againMessage(row.review === 'ask_again' && row.review_note ? [{ label: row.review_note }] : (row.items as Item[]))
      : added.length
      ? sendMessage(added, null, PAPERS_RULE, why)
      : sendMessage(row.items as Item[], row.review === 'ask_again' ? row.review_note : null, row.created_by ?? null, why);
   const url = proofLink(row.token);
   const only = (id: string) => (row.items as Item[]).every((i) => i.id === id);
   const button = only(PROMISE_ITEM)
      ? 'Read and sign'
      : only(EXPLAIN_ITEM)
        ? 'Answer'
        : isApplicantAsk(row.items)
          ? askButton((row.items as Item[])[0].kind)
          : 'Send my proof';
   const sent: string[] = [];
   /** Phones that really got the notification: `sent` counts it as tried. */
   let pushed = 0;

   try {
      const push = await sendPushToUser(
         supabase,
         row.user_id,
         () => ({ type: 'proof_request', title: msg.title, body: msg.body, url, tag: `proof-${row.id}` }),
         {
            urgency: 'high'
         }
      );
      pushed = push?.sent ?? 0;
      sent.push('push');
   } catch (err) {
      console.error('proof request push failed', err);
   }
   const messenger = await sendMessengerMessage(user?.messenger_psid, {
      text: `${msg.title}\n${msg.body}`,
      card: { title: msg.title, button: { title: button, url } },
      ...(again || askedByTeam(row) ? { byTeam: true } : { label: 'proof_link' })
   });
   if (messenger.ok) sent.push('Messenger');
   if (user?.chat_id && user.notif_account_activity !== false) {
      try {
         await sendTelegramMessage(user.chat_id, `${msg.title}\n\n${msg.body}`, { inlineKeyboard: [[{ text: button, url }]] });
         sent.push('Telegram');
      } catch (err) {
         console.error('proof request telegram failed', err);
      }
   }
   await supabase.from('proof_requests').update({ sent_at: new Date().toISOString(), sent_via: sent }).eq('id', id);
   return { ok: true, sent, pushed, messenger: messenger.ok ? 'sent' : messenger.reason, url, msg, button };
};

/** Tell the team a send came in. */
export const pingProofRequest = async (supabase: SupabaseClient, id: string) => {
   const { data: row } = await supabase
      .from('proof_requests')
      .select('id, user_id, items, answers, files, submit_count, created_by, ai_ask')
      .eq('id', id)
      .maybeSingle();
   if (!row) return { ok: false, error: 'not found' };
   const [{ data: user }, { data: settingRows }] = await Promise.all([
      supabase.from('users').select('username, display_name').eq('id', row.user_id).maybeSingle(),
      // The team chat and document_scans (documentScans.ts), in one query.
      supabase.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', DOCUMENT_SCANS_KEY, PHOTO_READER_KEY])
   ]);
   const chat = ((settingRows ?? []) as Array<{ key: string; value: string }>).find((r) => r.key === 'kyc_alert_chat_id') ?? null;
   const scans = scansFromRows(settingRows);
   const who = personOf(user, row.user_id);
   // Who made the betting payments: its own read and its own post, not a paper to look at (betExplain.ts).
   if ((row.items as Item[]).every((i) => i.id === EXPLAIN_ITEM)) {
      const work = checkBetAnswer(supabase, row, who).then(async ({ text: said }) => {
         const text = [said, ...(await whoseNow(supabase, row.user_id))].join('\n');
         return Promise.all([
            chat?.value
               ? sendTelegramMessage(chat.value, text.slice(0, 3900), { inlineKeyboard: [[{ text: '👀 Review', url: ADMIN_URL }]] }).catch(
                    (err) => console.error('bet answer ping failed', err)
                 )
               : null,
            postDiscord(
               {
                  embeds: [
                     {
                        title: text.split('\n')[0].slice(0, 250),
                        description: `${text.split('\n').slice(1).join('\n').slice(0, 3800)}\n${ADMIN_URL}`,
                        color: 0x6b55f7
                     }
                  ]
               },
               { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
            ).catch(() => undefined)
         ]);
      });
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
      else await work;
      return { ok: true };
   }
   const lines = summaryLines(row.items as Item[], (row.answers ?? {}) as Record<string, Answer>, (row.files ?? []) as FileRow[]);
   // Nobody asked for these: they came by email and were put on the account by themselves (emailPapers.ts).
   const emailed = row.created_by === 'Email' && row.submit_count <= 1;
   // The sorting board's question to someone who is not decided yet: the yes or no is made there.
   const asked = isApplicantAsk(row.items);
   const head = emailed
      ? `📧 ${who} emailed papers to support@. They are on their account now`
      : asked
        ? `💬 ${who} answered your question${row.created_by ? ` (asked by ${row.created_by})` : ''}. Your yes or no now`
        : `📎 Proof sent by ${who}${row.submit_count > 1 ? ` (again, #${row.submit_count})` : ''}${row.created_by && row.created_by !== 'Email' ? ` · asked by ${row.created_by}` : ''}`;
   const text = [head, ...lines].join('\n');
   const buttons = [
      ...(asked ? [{ text: '✅ Approve or reject', url: 'https://moodeng.app/admin/new-applicants?view=sort' }] : []),
      { text: '👀 Review', url: ADMIN_URL }
   ];
   if (chat?.value) {
      const options = { inlineKeyboard: [buttons] };
      await (asked && !emailed
         ? sendAsking(supabase, { kind: 'proof_link', ref: row.id, user: row.user_id, name: who, extra: { send: row.submit_count, applicant: true } }, chat.value, text.slice(0, 3900), options)
         : sendTelegramMessage(chat.value, text.slice(0, 3900), options)
      ).catch((err) => console.error('proof request ping failed', err));
   }
   await postDiscord(
      {
         embeds: [
            {
               title: emailed ? `📧 Papers by email — ${who}` : asked ? `💬 Answered: ${who}` : `📎 Proof sent — ${who}`,
               description: `${lines.join('\n').slice(0, 3800)}\n${ADMIN_URL}`,
               color: 0x6b55f7
            }
         ]
      },
      { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
   ).catch(() => undefined);

   // Any proof link (the call sheet's fixed asks or one written by hand: work ID, permit, wallet, address…):
   // the AI reads the files + answers and posts what it saw under the ping. Runs after we answer, so
   // pg_net's 30s wait never cuts it off.
   // Betting in it has its own check, post and rule (proofBets.ts), next to the AI's read: one failing never hides the other.
   const work = Promise.all([
      postFollowupRead(supabase, row, who, chat?.value ?? null, scans, null, photosOn(settingRows)),
      checkProofBets(supabase, id)
   ]).finally(() => startLastCheck(supabase, row.user_id));
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   else await work;
   return { ok: true };
};

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

/**
 * document_scans on: Gemini gives back only its few lines, so the files of each asked item (a statement, the
 * payslips, a bill…) get one extra DeepSeek read whose only use is the copy (copyGeminiGraded: background, every
 * error swallowed, the team's read never waits for it). One read per item, so a statement and a work ID are not
 * merged into one document. Returns the started reads (tests only).
 */
export const copyProofFiles = (
   supabase: SupabaseClient,
   row: { id: string; user_id: string },
   files: FollowupFile[],
   photos = false,
   read: typeof readIncomeDoc = readIncomeDoc,
   late?: true
): Array<Promise<void> | null> => {
   const byItem = new Map<string, FollowupFile[]>();
   for (const f of files) byItem.set(f.item, [...(byItem.get(f.item) ?? []), f]);
   let holder: Promise<string | null> | null = null;
   return [...byItem.values()].map((group) => {
      // Over when the copy is saved and the link knows it; our looks at it go on by themselves.
      let saved: Promise<unknown> = Promise.resolve();
      const work = copyGeminiGraded(
         {
            scans: true,
            apiKey: Deno.env.get('DEEPSEEK_API_KEY'),
            files: group.map(({ name, mime, bytes }) => ({ name, mime, bytes })),
            photos: () => photoReaderIf(photos, supabase)
         },
         read,
         (doc) => {
            holder ??= loadAccountHolderName(supabase, row.user_id);
            saved = new Promise<void>((done) => {
               void keepDocumentScan(supabase, {
                  userId: row.user_id,
                  preScreeningId: null,
                  origin: 'proof_request',
                  slot: row.id,
                  paths: group.map((f) => f.path),
                  doc,
                  holderName: holder,
                  bytes: group.map((f) => f.bytes),
                  ...(late ? { late } : {}),
                  // Which copy each file has: the link does not close while one has none (app_private.link_files_left).
                  saved: async (id) => {
                     const { error } = await supabase.rpc('link_files_copied', { p_link: row.id, p_paths: group.map((f) => f.path), p_scan: id });
                     if (error) console.warn('proof copy: not noted', error.message);
                     done();
                  }
               }).then(done, done);
            });
         }
      );
      return work && work.then(() => saved).then(() => undefined);
   });
};

/** Photos read one by one (photoReader.ts), from the settings query already made. */
export const photosOn = (rows: unknown): boolean =>
   photoReaderOnValue(
      (Array.isArray(rows) ? (rows as Array<{ key?: string; value?: unknown }>) : []).find((r) => r.key === PHOTO_READER_KEY)?.value
   );

/** A locked PDF of this request just opened: read everything they sent again, now with it. */
export const rereadProof = async (supabase: SupabaseClient, id: string) => {
   const [{ data: row }, { data: settingRows }] = await Promise.all([
      supabase.from('proof_requests').select('id, user_id, items, answers, files, submit_count, ai_ask').eq('id', id).maybeSingle(),
      supabase.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', DOCUMENT_SCANS_KEY, PHOTO_READER_KEY])
   ]);
   if (!row) return;
   const { data: user } = await supabase.from('users').select('username, display_name').eq('id', row.user_id).maybeSingle();
   const chat = ((settingRows ?? []) as Array<{ key: string; value: string }>).find((r) => r.key === 'kyc_alert_chat_id')?.value ?? null;
   await Promise.all([
      postFollowupRead(supabase, row, personOf(user, row.user_id), chat, scansFromRows(settingRows), null, photosOn(settingRows)),
      checkProofBets(supabase, id)
   ]).finally(() => startLastCheck(supabase, row.user_id));
};

/**
 * Every bank and wallet history we hold (last 120 days), for the payday check: the documents page, sign-up, the pre-screening
 * and earlier links, from the same loader as "did the pay land" (payLanding.ts), so the two can't disagree about what was sent.
 * Each read stays apart: pages are never joined here, so a gap between two never reads as covered.
 */
export const historiesOnFile = async (supabase: Pick<SupabaseClient, 'from'>, userId: string): Promise<PayHistory[]> => {
   return historiesIn((await loadPayLandingInputs(supabase, userId)).reads);
};
const historiesIn = (reads: StoredRead[]): PayHistory[] =>
   reads.flatMap((r) => [r.extracted, ...otherAccounts(r.extracted)].flatMap((e) => historyOf(e as Extracted | null) ?? []));

/** What we hold besides this link's files, loaded once: the histories for the payday check, and the names of the papers. */
const papersOnFile = (supabase: SupabaseClient, row: { id: string; user_id: string }) => {
   let loading: ReturnType<typeof loadPayLandingInputs> | null = null;
   const load = () => (loading ??= loadPayLandingInputs(supabase, row.user_id));
   return {
      histories: async () => historiesIn((await load()).reads),
      elsewhere: async () => sentElsewhere((await load()).reads, row.id),
      onFile: () => loadPersonPapers(supabase, { userId: row.user_id }),
      idName: () => idNameOf(supabase, row.user_id),
      ownName: () => idNameOf(supabase, row.user_id, true),
      sentAt: async () => {
         const { data } = await supabase.from('proof_requests').select('submitted_at').eq('id', row.id).maybeSingle();
         return (data as { submitted_at?: string | null } | null)?.submitted_at ?? null;
      }
   };
};

type Sent = {
   id: string;
   user_id: string;
   items: Array<{ id: string; kind: 'proof' | 'question'; label: string }>;
   answers: Record<string, Answer> | null;
   files: Array<FileRow & { path: string }>;
};
/** What they sent, read by the AI. An agent's receipts are checked against their own history (agentProofCheck.ts), anything else on the link as always. */
const readSent = async (
   supabase: SupabaseClient,
   row: Sent,
   opts: Parameters<typeof readCallFollowupAnswers>[2]
): Promise<FollowupRead | null> => {
   if (!isAgentLink(row.items)) return await readCallFollowupAnswers(supabase, row, opts);
   const { agent, rest } = splitAgent(row);
   const [mine, others] = await Promise.all([
      readAgentProof(supabase, agent, { forMs: opts?.forMs }),
      rest ? readCallFollowupAnswers(supabase, rest, opts) : null
   ]);
   if (!mine || !others) return mine ?? others;
   const worst = (['serious', 'some', 'none'] as const).find((w) => mine.worry === w || others.worry === w)!;
   return { ...others, worry: worst, lines: [...mine.lines, ...others.lines], checks: redFirst([...(mine.checks ?? []), ...(others.checks ?? [])]) };
};

/**
 * Read a request's files again without telling anyone (no team post, no message to the borrower). dry = only show it;
 * otherwise the new read replaces the one on the admin page.
 */
// A request without an answer is cut off at 150 s, and the read with it: a recheck must be done before that.
const RECHECK_MS = 130_000;
export const recheckProof = async (supabase: SupabaseClient, id: string, opts: { dry: boolean; backupOnly?: boolean }) => {
   const { data: found } = await supabase
      .from('proof_requests')
      .select('id, user_id, items, answers, files, submitted_at, ai_read, ai_ask')
      .eq('id', id)
      .maybeSingle();
   const row = found && withQuestionAnswers(found);
   if (!row) return { ok: false, error: 'not found' };
   let copied: CopiedPapers | null = null;
   let locked = false;
   const read = await readSent(
      supabase,
      {
         id: row.id,
         user_id: row.user_id,
         items: readable(row.items),
         answers: (row.answers ?? {}) as Record<string, Answer>,
         files: (row.files ?? []) as Array<FileRow & { path: string }>
      },
      {
         openLocked: async (path, bytes) =>
            isLocked(bytes)
               ? await openedPdf(supabase, {
                    bucket: 'proof-requests',
                    path,
                    userId: row.user_id,
                    source: 'proof_request',
                    sourceId: row.id,
                    bytes
                 })
               : bytes,
         stillLocked: async (files) => {
            locked = true;
            return `🔒 Locked with a password: ${files.map((f) => f.name).join(', ')}.`;
         },
         ...papersOnFile(supabase, row),
         theirName: () => loadAccountHolderName(supabase, row.user_id),
         copied: (papers) => (copied = papers),
         forMs: RECHECK_MS,
         backupOnly: opts.backupOnly
      }
   );
   if (!read) return { ok: false, error: 'the AI could not read it' };
   if (!opts.dry) {
      // A read that checked less never replaces one that checked more.
      const before = row.ai_read as (Partial<FollowupRead> & { at?: string }) | null;
      const answered = (row.ai_ask as ProofAsk | null)?.done_at ?? '';
      const current = !!before?.at && !(Date.parse(before.at) < Date.parse(row.submitted_at ?? '')) && !(Date.parse(before.at) < Date.parse(answered));
      if (before && current && checkedLess(read, before))
         return { ok: false, error: 'the numbers could not be copied, the old read stays' };
      const { error } = await supabase
         .from('proof_requests')
         .update({ ai_read: { ...read, at: new Date().toISOString() } })
         .eq('id', row.id);
      if (error) return { ok: false, error: error.message };
      // Their send could not be read then, so nothing was asked: ask now.
      if ((row.ai_ask as ProofAsk | null)?.failed && !locked) {
         const work = askAboutProof(supabase, row.id, row.user_id, read).catch((err) =>
            console.error('proof questions failed', err instanceof Error ? err.message : err)
         );
         if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
         else await work;
      }
   }
   return { ok: true, dry: opts.dry, read, copied };
};

/** A request of theirs waits on this: the last check looks now, in a call of its own (lastCheck.ts). Never throws. */
const startLastCheck = async (supabase: SupabaseClient, userId: string) => {
   try {
      const { data } = await supabase
         .from('loans')
         .select('id')
         .eq('borrower_user_id', userId)
         .eq('loan_status', 'Requested')
         .eq('on_hold_reason', 'awaiting_proof')
         .is('funded_at', null)
         .limit(3);
      if (!data?.length) return;
      const { callSelf } = await import('./videoRetry.ts');
      for (const l of data) callSelf({ last_check: l.id });
   } catch (err) {
      console.error('last check: not started', err instanceof Error ? err.message : err);
   }
};

/**
 * Papers we did not ask for again (asked 3 times in 24 hours), and what the AI would like them to send (`wanted`): one quiet
 * line each on the read, for the team. Only on the
 * read we loaded: a newer one that came in meanwhile is never written over. Never throws.
 */
export const noteNotAsked = async (supabase: SupabaseClient, id: string, notAsked: NotAsked[], wanted: string[] = []): Promise<void> => {
   if (!notAsked.length && !wanted.length) return;
   try {
      const { data } = await supabase.from('proof_requests').select('ai_read').eq('id', id).maybeSingle();
      const read = (data?.ai_read ?? null) as (FollowupRead & { at?: string }) | null;
      if (!read?.at) return;
      const papers = notAsked.map((n) => `(${n.label}). A person decides.`);
      const likes = wanted.map(wantedNote).filter((t) => !(read.checks ?? []).some((c) => c.text === t));
      const checks = (read.checks ?? []).filter((c) => !(isNotAskedLine(c.text) && papers.some((p) => c.text.endsWith(p))));
      const { error } = await supabase
         .from('proof_requests')
         .update({ ai_read: { ...read, checks: [...checks, ...notAsked.map((n) => ({ tone: 'note' as const, text: notAskedLine(n) })), ...likes.map((text) => ({ tone: 'note' as const, text }))] } })
         .eq('id', id)
         .eq('ai_read->>at', read.at);
      if (error) console.error('not asked again: not noted', error.message);
   } catch (err) {
      console.error('not asked again: not noted', err instanceof Error ? err.message : err);
   }
};

/** The AI's questions about this send, once, right after its read (read null = it could not be read: nothing to ask). */
const askAboutProof = async (supabase: SupabaseClient, id: string, userId: string, read: FollowupRead | null) => {
   const load = async () =>
      (
         await supabase
            .from('proof_requests')
            .select(
               'user_id, items, answers, files, status, submit_count, ai_ask, user:users!proof_requests_user_id_fkey(market, loan_access_status)'
            )
            .eq('id', id)
            .maybeSingle()
      ).data;
   // The list may not count the files of this send yet: its days come from document_scans, and copyProofFiles saves those
   // in the background, often after this. So no daysReady here: no day of the list is named (proofQuestions.ts).
   const [row, needed] = await Promise.all([load(), read ? fetchStillNeeded(supabase, userId) : null]);
   const notAsked: NotAsked[] = [];
   const wanted: string[] = [];
   const asked = (row?.ai_ask ?? null) as ProofAsk | null;
   const sendNo = Number(row?.submit_count) || 1;
   const user = row?.user as unknown as { market?: string | null; loan_access_status?: string | null } | null;
   const had = (a: ProofAsk | null) => (a?.for ?? 0) >= sendNo && !(a?.failed && read);
   if (!row || row.status !== 'submitted' || had(asked) || user?.loan_access_status === 'rejected') return;
   const list = read
      ? await writeProofQuestions(Deno.env.get('DEEPSEEK_API_KEY'), {
           items: readable(row.items),
           answers: (withQuestionAnswers(row).answers ?? {}) as Record<string, Answer>,
           files: row.files,
           read,
           market: user?.market ?? null,
           needed,
           notAsked,
           wanted,
           linkId: id,
           idName: await idNameOf(supabase, row.user_id, true).catch(() => null)
        })
      : [];
   // The team may have decided, or they sent it again, while the questions were written.
   const now = await load();
   if (!now || now.status !== 'submitted' || Number(now.submit_count) !== sendNo || had(now.ai_ask as ProofAsk | null)) return;
   const { error } = await supabase
      .from('proof_requests')
      .update({
         ai_ask: { ...nextRound(now.ai_ask as ProofAsk | null, sendNo, list, new Date().toISOString()), ...(read ? {} : { failed: true }) }
      })
      .eq('id', id)
      .eq('status', 'submitted')
      .eq('submit_count', sendNo);
   if (error) console.error('proof questions not saved', error.message);
   await noteNotAsked(supabase, id, notAsked, wanted);
};

/**
 * The last check (lastCheck.ts) found something only they can settle: one more round on the same send, once per link.
 * True = the questions are on their screen now.
 */
export const askOnceMore = async (
   supabase: SupabaseClient,
   id: string,
   open: string[],
   write: typeof writeProofQuestions = writeProofQuestions,
   tell: (supabase: SupabaseClient, id: string, count: number) => Promise<unknown> = tellOnceMore
): Promise<boolean> => {
   const { data: row } = await supabase
      .from('proof_requests')
      .select('user_id, items, answers, files, status, submit_count, ai_ask, user:users!proof_requests_user_id_fkey(market)')
      .eq('id', id)
      .maybeSingle();
   const before = (row?.ai_ask ?? null) as ProofAsk | null;
   if (!row || row.status !== 'submitted' || !open.length || lastRoundUsed(before) || (before?.list?.length && !before.done_at)) return false;
   const notAsked: NotAsked[] = [];
   const wanted: string[] = [];
   const list = await write(Deno.env.get('DEEPSEEK_API_KEY'), {
      items: readable(row.items),
      answers: (withQuestionAnswers(row).answers ?? {}) as Record<string, Answer>,
      files: row.files,
      read: { worry: 'some', lines: open } as FollowupRead,
      market: (row.user as unknown as { market?: string | null } | null)?.market ?? null,
      needed: await fetchStillNeeded(supabase, row.user_id),
      notAsked,
      wanted,
      linkId: id,
      idName: await idNameOf(supabase, row.user_id, true).catch(() => null)
   });
   await noteNotAsked(supabase, id, notAsked, wanted);
   if (!list.length) return false;
   const sendNo = Number(row.submit_count) || 1;
   const save = supabase
      .from('proof_requests')
      .update({ ai_ask: { ...nextRound(before, sendNo, list, new Date().toISOString()), last: true } })
      .eq('id', id)
      .eq('status', 'submitted')
      .eq('submit_count', sendNo);
   // Only on the round we looked at: two last checks at the same moment ask once.
   const { data: saved, error } = await (before ? save.eq('ai_ask->>at', before.at) : save.is('ai_ask', null)).select('id');
   if (error) console.error('last check: questions not saved', error.message);
   if (error || !saved?.length) return false;
   await tell(supabase, id, list.length);
   return true;
};

/** What they are told about it. It shows on a locked phone, so it never says what the question is about. Pure. */
export const onceMoreMessage = (count: number) => ({
   title: count === 1 ? 'One question about your loan 💬' : `${count} questions about your loan 💬`,
   body: `Your request is waiting, not rejected. We have ${count === 1 ? 'one short question' : `${count} short questions`} about what you sent. It takes 1 minute, no sign-in needed.`
});
/** On every channel they have, once per link. Not on Messenger while somebody of the team writes with them. Never throws. */
export const tellOnceMore = async (supabase: SupabaseClient, id: string, count: number): Promise<string[]> => {
   const sent: string[] = [];
   try {
      const { data: row } = await supabase
         .from('proof_requests')
         .select('token, user_id, user:users!proof_requests_user_id_fkey(chat_id, notif_account_activity, messenger_psid)')
         .eq('id', id)
         .maybeSingle();
      if (!row) return sent;
      const user = row.user as unknown as { chat_id?: string | null; notif_account_activity?: boolean | null; messenger_psid?: string | null } | null;
      const msg = onceMoreMessage(count);
      const url = proofLink(row.token);
      const push = await sendPushToUser(supabase, row.user_id, () => ({ type: 'proof_request', title: msg.title, body: msg.body, url, tag: `proof-${id}` }), {
         urgency: 'high'
      }).catch(() => null);
      if (push?.sent) sent.push('push');
      if (user?.messenger_psid) {
         const { teamStepIn } = await import('./messengerIncomeDocReply.ts');
         const key = `last_check:${id}`;
         if (
            !(await teamStepIn(supabase, user.messenger_psid, new Date(Date.now() - 2 * 3_600_000).toISOString())) &&
            (await sayOnce(supabase, user.messenger_psid, key, 7 * 24 * 60))
         ) {
            const res = await sendMessengerMessage(user.messenger_psid, { text: `${msg.title}\n${msg.body}`, card: { title: msg.title, button: { title: 'Answer', url } }, label: 'last_check' });
            if (res.ok) sent.push('Messenger');
            else await unsay(supabase, user.messenger_psid, key);
         }
      }
      if (user?.chat_id && user.notif_account_activity !== false) {
         await sendTelegramMessage(user.chat_id, `${msg.title}\n\n${msg.body}`, { inlineKeyboard: [[{ text: 'Answer', url }]] }).then(() => sent.push('Telegram'));
      }
   } catch (err) {
      console.error('last check: question not told', err instanceof Error ? err.message : err);
   }
   console.log(`[lastCheck] ${id} asked once more, ${count} → ${sent.join(', ') || 'nobody reached'}`);
   return sent;
};

/** What we would ask about a link, from the read it already has (`asks` = ready questions to try with it: reads from
 * before 2026-12-15 have none). Writes nothing, tells nobody. */
export const tryProofQuestions = async (supabase: SupabaseClient, id: string, asks: string[] = []) => {
   const { data: row } = await supabase
      .from('proof_requests')
      .select('user_id, items, answers, files, ai_read, ai_ask, user:users!proof_requests_user_id_fkey(market)')
      .eq('id', id)
      .maybeSingle();
   if (!row?.ai_read) return { ok: false, error: 'no read yet' };
   const saved = row.ai_read as FollowupRead;
   const read = asks.length
      ? { ...saved, checks: [...(saved.checks ?? []), ...asks.map((ask) => ({ tone: 'warn' as const, text: ask, ask }))] }
      : saved;
   const notAsked: NotAsked[] = [];
   const wanted: string[] = [];
   const questions = await writeProofQuestions(Deno.env.get('DEEPSEEK_API_KEY'), {
      items: readable(row.items),
      answers: (withQuestionAnswers(row).answers ?? {}) as Record<string, Answer>,
      files: row.files,
      read,
      market: (row.user as unknown as { market?: string | null } | null)?.market ?? null,
      needed: await fetchStillNeeded(supabase, row.user_id),
      notAsked,
      wanted,
      linkId: id,
      idName: await idNameOf(supabase, row.user_id, true).catch(() => null)
   });
   return { ok: true, dry: true, lines: read.lines, checks: read.checks ?? [], questions, ...(notAsked.length ? { not_asked: notAsked.map(notAskedLine) } : {}), ...(wanted.length ? { for_team: wanted } : {}) };
};

/** They answered the last question: everything is read again with the answers, and the team gets both. */
export const readProofAnswers = async (supabase: SupabaseClient, id: string) => {
   const [{ data: row }, { data: settingRows }] = await Promise.all([
      supabase.from('proof_requests').select('id, user_id, items, answers, files, submit_count, ai_ask').eq('id', id).maybeSingle(),
      supabase.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', DOCUMENT_SCANS_KEY, PHOTO_READER_KEY])
   ]);
   const ask = (row?.ai_ask ?? null) as ProofAsk | null;
   if (!row || !ask?.done_at || !ask.list?.length) return { ok: false, error: 'no answers' };
   const { data: user } = await supabase.from('users').select('username, display_name').eq('id', row.user_id).maybeSingle();
   const chat = ((settingRows ?? []) as Array<{ key: string; value: string }>).find((r) => r.key === 'kyc_alert_chat_id')?.value ?? null;
   // The files they sent as an answer are counted like any other file (document_scans): without the copy the list
   // of what is still needed never saw them, and the app asked again for days they had just sent.
   const work = postFollowupRead(
      supabase,
      row,
      personOf(user, row.user_id),
      chat,
      scansFromRows(settingRows),
      questionLines(ask),
      photosOn(settingRows)
   ).finally(() => startLastCheck(supabase, row.user_id));
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   else await work;
   return { ok: true };
};

/** What link_mark says of a link (public.link_missing). `also` = the papers they say they can't get, next to one the app asks for. */
export type LinkMark = { mark?: string | null; why?: string | null; also?: string | null; skip?: boolean | null };
/**
 * The line under "your decision" on the post of a read, or null: nobody has to do anything, the post stays as it was. A
 * link that waits for a person went out as an ordinary post, without a sound at night (2027-01-01). Pure.
 */
export const needsPerson = (mark: LinkMark | null | undefined): string | null => {
   const line = (words: string) => `👉 ${words.charAt(0).toUpperCase()}${words.slice(1)}`;
   const also = typeof mark?.also === 'string' ? mark.also.trim() : '';
   // `skip` = the app has asked twice, or left this send to a person: then it does not ask for the rest either.
   if (also) return line(mark?.skip ? `${also}.` : `${also}. The app asks them for the rest by itself.`);
   const why = typeof mark?.why === 'string' ? mark.why.trim() : '';
   return (mark?.mark === 'person' || mark?.mark === 'problem') && why ? line(why) : null;
};
/** The two first lines of that post, and what goes under them. Pure. */
export const readPostHead = (read: Pick<FollowupRead, 'worry' | 'by'>, who: string, decide: string | null) => ({
   telegram: [
      `${WORRY_ICON[read.worry]} AI read of ${who}'s proof ${decide ? '· your decision' : '(not a decision)'}${read.by ? ` · read by ${read.by}, our backup AI` : ''}`,
      ...(decide ? [decide] : [])
   ],
   discord: `${WORRY_ICON[read.worry]} AI read — ${who}${decide ? ' · your decision' : ''}`
});
/** Never in the way of the post: no answer = the post as it always was. */
const decideLine = async (supabase: SupabaseClient, id: string): Promise<string | null> => {
   try {
      const { data, error } = await supabase.rpc('link_missing', { p_id: id });
      return error ? null : needsPerson(data as LinkMark | null);
   } catch {
      return null;
   }
};

/** Where the post of a read is kept: one per send. */
export const readPostRef = (row: { id: string; submit_count?: unknown }) => `${row.id}:${Number(row.submit_count) || 1}`;
/**
 * What a read says that a person would act on: the colour, what waits for them, and what our own checks found. The AI's own
 * lines are worded anew in every read, so they are not news. Pure.
 */
export const readOutcome = (read: Pick<FollowupRead, 'worry' | 'checks'>, decide: string | null): string =>
   JSON.stringify([read.worry, decide, [...new Set((read.checks ?? []).map(checkLine))].sort()]);
/**
 * A read of a send that has its post already: nothing new = nothing is posted, something changed = that post is edited.
 * Their answers go under it as one short reply (answersNote), never as a second read. Pure.
 */
export const readPostPlan = (before: { extra: Record<string, unknown> } | null, outcome: string): 'new' | 'edit' | 'none' =>
   !before ? 'new' : before.extra.outcome === outcome ? 'none' : 'edit';

const NOTE_LINES = 6;
/** Their answers to the AI's questions, short: the reply under the first read. Pure. */
export const answersNote = (answered: string[], who: string): string => {
   const lines = answered.flatMap((a) => a.split('\n')).map((l) => l.trim()).filter(Boolean);
   const shown = lines.length > NOTE_LINES - 1 ? [...lines.slice(0, NOTE_LINES - 2), `… and ${lines.length - NOTE_LINES + 2} more lines, see 👀 Review`] : lines;
   return [`💬 They answered: ${who}`, ...shown.map((l) => (l.length > 220 ? `${l.slice(0, 219)}…` : l))].join('\n');
};

/** `answered` = their answers to our questions (this read writes no new ones). Without it, questions may follow. */
const postFollowupRead = async (
   supabase: SupabaseClient,
   sent: { id: string; user_id: string; items: unknown; answers: unknown; files: unknown; submit_count?: unknown; ai_ask?: unknown },
   who: string,
   chatId: string | null,
   scans = false,
   answered: string[] | null = null,
   photos = false
) => {
   const row = withQuestionAnswers(sent);
   let waitsForPdf = false;
   const ask = (read: FollowupRead | null) =>
      // A locked PDF: they are asked for its password first, and the questions come with the read of the opened file.
      answered || waitsForPdf
         ? Promise.resolve()
         : askAboutProof(supabase, row.id, row.user_id, read).catch((err) =>
              console.error('proof questions failed', err instanceof Error ? err.message : err)
           );
   try {
      const read = await readSent(
         supabase,
         {
            id: row.id,
            user_id: row.user_id,
            items: readable(row.items),
            answers: (row.answers ?? {}) as Record<string, Answer>,
            files: (row.files ?? []) as Array<FileRow & { path: string }>
         },
         // document_scans on: the files Gemini reads also get a copy (off = no hook, the read as before).
         {
            ...(scans ? { downloaded: (files: FollowupFile[]) => copyProofFiles(supabase, row, files, photos) } : {}),
            openLocked: async (path, bytes) =>
               isLocked(bytes)
                  ? await openedPdf(supabase, {
                       bucket: 'proof-requests',
                       path,
                       userId: row.user_id,
                       source: 'proof_request',
                       sourceId: row.id,
                       bytes
                    })
                  : bytes,
            stillLocked: async (files) => {
               waitsForPdf = true;
               return `🔒 Locked with a password: ${files.map((f) => f.name).join(', ')}. ${await askPdfPassword(
                  supabase,
                  row.user_id,
                  'proof-requests',
                  files.map((f) => f.path)
               )}`;
            },
            ...papersOnFile(supabase, row),
            theirName: () => loadAccountHolderName(supabase, row.user_id)
         }
      );
      // Posted already for this same send = this is our own second look (a typed PDF password, a second call).
      const ref = readPostRef(sent);
      const before = chatId ? await postedCard(supabase, 'proof_read', ref, chatId) : null;
      if (!read) {
         // A read of this same send is posted already: it still stands.
         if (before && !answered) {
            await ask(null);
            return;
         }
         // Never leave the team waiting for a read that isn't coming.
         const sorry = answered
            ? [
                 `💬 ${who} answered the AI's questions`,
                 ...answered,
                 '⚠️ The AI couldn’t read it again with the answers: please read them by hand. We also try again by ourselves.'
              ].join('\n\n')
            : `⚠️ The AI couldn't read ${who}'s proof — please read it by hand. We also try again by ourselves.`;
         if (chatId) {
            const about = { kind: 'proof_link' as const, ref: row.id, user: row.user_id, name: who, extra: { send: Number(sent.submit_count) || 1 } };
            await sendAsking(supabase, about, before?.chat ?? chatId, sorry.slice(0, 3900), {
               inlineKeyboard: [[{ text: '👀 Review', url: ADMIN_URL }]],
               ...(before ? { replyToMessageId: before.message } : {})
            }).catch(() => undefined);
         }
         if (answered) {
            await postDiscord(
               { embeds: [{ title: `💬 Answers — ${who}`, description: `${sorry.slice(0, 3800)}\n${ADMIN_URL}`, color: 0x6b55f7 }] },
               { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
            ).catch(() => undefined);
         }
         await ask(null);
         return;
      }
      await supabase
         .from('proof_requests')
         .update({ ai_read: { ...read, at: new Date().toISOString() } })
         .eq('id', row.id);
      const decide = await decideLine(supabase, row.id);
      const head = readPostHead(read, who, decide);
      const outcome = readOutcome(read, decide);
      const plan = readPostPlan(before, outcome);
      if (answered && before && chatId) {
         await sendTelegramMessage(before.chat, answersNote(answered, who), { replyToMessageId: before.message, aboutUserIds: [row.user_id] }).catch((err) =>
            console.error('proof answers note failed', err)
         );
      }
      if (plan === 'none') {
         if (answered) {
            await postDiscord(
               { embeds: [{ title: `💬 Answers — ${who}`, description: `${answered.join('\n').slice(0, 3800)}\nThe AI's read is the same as before.\n${ADMIN_URL}`, color: 0x6b55f7 }] },
               { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
            ).catch(() => undefined);
         }
         await ask(read);
         return;
      }
      // On the post itself only when it began with them (no first read was kept). Else they stand under it.
      const said = before ? (Array.isArray(before.extra.answered) ? (before.extra.answered as string[]) : null) : answered;
      const checked = (read.checks ?? []).map(checkLine);
      const answers = (list: string[] | null) => (list?.length ? [`They answered the AI's questions:`, ...list, '', 'With the answers:'] : []);
      const found = [
         ...(checked.length ? ['Checked by our system:', ...checked, '', 'What the AI noticed:'] : []),
         ...read.lines.map((l) => `• ${l}`)
      ];
      const text = [...head.telegram, ...answers(said), ...found].join('\n');
      if (chatId) {
         const keyboard = [[{ text: '👀 Review', url: ADMIN_URL }]];
         const body = text.slice(0, 3900);
         // "your decision" = it asks for someone: closed when the link is decided (closePosts.ts).
         const extra = askingExtra({ name: who, extra: { outcome, send: Number(sent.submit_count) || 1, ...(said?.length ? { answered: said } : {}) } }, keyboard);
         if (plan === 'edit' && before && (await editPosted(before, body, keyboard))) {
            await rekeepPosted(supabase, 'proof_read', ref, before, body, extra, Boolean(decide));
         } else {
            await sendTelegramMessage(chatId, body, { inlineKeyboard: keyboard })
               .then((post) => keepPosted(supabase, 'proof_read', ref, chatId, post, body, extra, { asks: Boolean(decide), user: row.user_id }))
               .catch((err) => console.error('proof AI read ping failed', err));
         }
      }
      await postDiscord(
         {
            embeds: [
               {
                  title: head.discord,
                  description: `${[...head.telegram.slice(1), ...answers(answered ?? said), ...found].join('\n').slice(0, 3800)}\n${ADMIN_URL}`,
                  color: 0x6b55f7
               }
            ]
         },
         { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
      ).catch(() => undefined);
      await ask(read);
   } catch (err) {
      console.error('proof AI read failed', err instanceof Error ? err.message : err);
   }
};
