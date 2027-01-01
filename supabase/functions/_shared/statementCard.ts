// The Pre Screening card for a 30-day statement (George 2026-12-06): proof sent on Messenger gets a full result card
// in the Telegram Pre Screening group (incomeDocs.ts, "📄 Proof of income sent on Messenger (1 file) — result"),
// a statement uploaded in the app only got one 🧾 line on the loan request card. Now each finished statement with
// files gets its own card there too, in the same style:
//
//   🧾 Statement uploaded with a loan request (2 pages) — result
//   👤 Maria Santos
//   ✅ Nothing to worry about
//
//   GCash · Nov 7 → Dec 6 (30/30 days)
//   💰 Money in: ₱18,240
//   ✅ Betting: ₱0          (⚪ Betting: 2 of 3 photos couldn’t be checked for gambling — photoGambling.ts)
//   ✅ Other lenders: ₱0
//   🔒 Opened with the standard password
//   ⚪ No name on the file to check
//   🪜 Now: tier 2 STARTER · limit $16 (ceiling $25)
//   [👀 Open this document] [👤 Open profile] → Admin → their user page (the first at the Statements row)
//
// Who calls it: a trigger on public.borrower_statements (status leaves 'open', files on it; migration
// 20261206180000) → kyc-cross-check {"statement_card": id} → postStatementCard. Once per statement: the row is
// claimed (team_posted_at) before the post and released when the post fails.
// Where: telegram_bot_settings.prescreen_chat_id (the Pre Screening group), as a reply under their pre-screening
// card when it is in that chat, else on its own (no Pre Screening chat → kyc_alert_chat_id, like preScreening.ts).
// The loan request card (with its 🧾 line) goes to kyc_alert_chat_id: when the chat we would post to is that same
// chat, a loan-request statement is not posted a second time there.
import { type BetDay, type BetSize, statementBet } from './betSize.ts';
import { adminProfileUrl, withProfileButton } from './adminProfile.ts';
import { rejectForGambling } from './incomeDocGambling.ts';
import { GAMBLING_GENERIC } from './intakeInterviewSignals.ts';
import { bettingFound, bettingView, clashOf, madeUpOnFile, type MarkedFile, notCheckedWords, stampedFile } from './photoGambling.ts';
import { AI_STAMP_WORDS, isAiStamp } from './paperChecks.ts';
import { monthOnlyEnd, monthOnlyWords } from './statementTeam.ts';
import { peso, shortDate, statementApp, statementWorries } from './statementWords.ts';
import { chatOf } from './teamPostMoves.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';
import { mostRuns, runsWords, savedRuns, type UnnamedRun } from './unnamedPays.ts';
import { mostWebRuns, savedWebRuns, type WebRun, webRunsWords } from './webPays.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type CardStatement = {
   id: string;
   user_id: string;
   context: string;
   status: string;
   source_app?: string | null;
   route?: string | null;
   alternative?: string | null;
   files?: Array<MarkedFile & { pages?: number | null; bet?: BetSize | null }> | null;
   income_in_php?: number | null;
   date_from?: string | null;
   date_to?: string | null;
   days_covered?: number | null;
   bet_total_php?: number | null;
   bet_by_day?: BetDay[] | null;
   bet_days?: number | null;
   bet_names?: string[] | null;
   lender_out_php?: number | null;
   lender_names?: string[] | null;
   holder_match?: boolean | null;
   holder_said_mine?: boolean | null;
   unlock?: string | null;
   unlock_surname_match?: boolean | null;
   page_capped?: boolean | null;
   problems?: string[] | null;
   /** Little money in this account, or one in another currency (Wise), so we asked for a second one: the app they added, or 'none' = "the only one I use". */
   second_account?: string | null;
   pre_screening_id?: string | null;
   submitted_at?: string | null;
};
export type CardTier = { tier?: number | null; name?: string | null; ceiling?: number | null } | null;

/** "2 pages" for PDFs (their page count), one page per screenshot / photo. Pure. */
export const statementPages = (files: CardStatement['files']): number =>
   (files ?? []).reduce((n, f) => n + (Number(f?.pages) > 0 ? Number(f?.pages) : 1), 0);

const ALT_WORDS: Record<string, string> = {
   passbook: 'passbook photo',
   remittance: 'remittance receipts',
   atm_receipts: 'ATM receipts',
   employer_chat_deposits: 'employer chat + deposits'
};
// statement_mark problems: what they hit on the way (the final file can still be fine).
const PROBLEM_WORDS: Record<string, string> = {
   wrong_doc: 'sent a wrong document first',
   unreadable: 'a file could not be read',
   blank: 'a blank file',
   other_name: 'a file with another name',
   locked: 'a locked file',
   old: 'an old file',
   picker_blocked: 'photo picker blocked',
   no_screenshot: 'could not screenshot',
   password_failed: 'password did not work',
   upload_failed: 'an upload failed',
   read_failed: 'our read failed'
};
const names = (list: string[] | null | undefined) => (list?.length ? ` (${list.slice(0, 3).join(', ')})` : '');

/** Under this the phone calls an account quiet (machine.QUIET_IN_PHP). */
const LITTLE_MONEY_PHP = 5000;

/** The card's text. Pure (statementCard.test.ts). */
export const statementCardText = (s: CardStatement, o: { who?: string | null; tier?: CardTier; limitUsd?: number | null; unnamed?: readonly UnnamedRun[]; web?: readonly WebRun[]; stamped?: boolean; madeUp?: string | null } = {}): string => {
   const pages = statementPages(s.files);
   const where = s.context === 'registration' ? 'with pre-screening' : 'with a loan request';
   const head = `🧾 Statement uploaded ${where} (${pages} page${pages === 1 ? '' : 's'}) — result`;
   const unnamed = o.unnamed ?? [];
   const web = o.web ?? [];
   const known = statementWorries(s);
   const clash = clashOf(s);
   const stamped = o.stamped || stampedFile(s);
   const madeUp = madeUpOnFile(s) ?? o.madeUp ?? null;
   const worries = [...known, ...(madeUp ? ['a name, date or address that can’t be real'] : []), ...(stamped ? ['an AI stamp on a file'] : []), ...(web.length && !known.includes('maybe betting') ? ['maybe betting'] : []), ...(unnamed.length ? ['payments with no name'] : [])];
   const summary = worries.length ? `${clash || madeUp || stamped ? '🔴' : '🟡'} Look at: ${worries.join(', ')}` : '✅ Nothing to worry about';
   const top = [head, o.who ? `👤 ${o.who}` : null, summary].filter(Boolean).join('\n');

   // The strongest first (George 2026-12-29). An AI stamp is also said for a file our reader could not use.
   const body: string[] = [...(clash ? [`🔴 ${clash}`] : []), ...(madeUp ? [`🔴 ${madeUp}`] : []), ...(stamped ? [`🔴 On one of the files: ${AI_STAMP_WORDS}`] : [])];
   if (s.status === 'no_statement' || s.status === 'alternative') {
      if (Array.isArray(s.problems) && s.problems.includes('read_failed')) body.push('🔴 Could not check the files — a person looks');
      else body.push(`📎 No statement — ${ALT_WORDS[s.alternative ?? ''] ?? 'none'}`);
   } else {
      const from = shortDate(s.date_from);
      const to = shortDate(s.date_to);
      const days = Math.min(30, Math.max(0, Number(s.days_covered) || 0));
      body.push(`${statementApp(s.source_app)} · ${from && to ? `${from} → ${to}` : 'no dates'} (${days}/30 days)`);
      if (s.status === 'partial') body.push(`🟠 Partial: only ${days} of 30 days`);
      if (s.status === 'open') body.push('🟠 Not finished');
      const ends = monthOnlyEnd(s);
      if (ends) body.push(`🟠 ${monthOnlyWords(ends)}: nothing shown after ${shortDate(ends)}`);
      body.push(clash ? '🔴 Money in: not counted, see above' : `💰 Money in: ${peso(s.income_in_php)}`);
      if (s.second_account === 'none') body.push(`🟠 ${Number(s.income_in_php) < LITTLE_MONEY_PHP ? 'Little money here — they' : 'We asked for the account they spend from — they'} say it is the only account they use`);
      else if (s.second_account) body.push(`➕ We asked for a second account — they added ${statementApp(s.second_account)} too`);
      // "✅ ₱0" only when nothing was found AND every photo was read line by line (photoGambling.ts).
      const seen = bettingView(s);
      const bet = seen.total;
      const open = notCheckedWords(seen);
      if (bet > 0) body.push(`🔴 Betting: ${peso(bet)}${Number(s.bet_days) > 0 ? ` on ${s.bet_days} day${Number(s.bet_days) === 1 ? '' : 's'}` : ''}${names(seen.names)}`);
      else if (seen.names.length) body.push(`🔴 Betting: found${names(seen.names)}, amount not read`);
      // Nothing by name, next to payments that carry no name: that is not a clean ✅.
      else if (!open) body.push(unnamed.length || web.length ? '⚪ Betting: no name seen' : `✅ Betting: ${peso(0)}`);
      if (open) body.push(bettingFound(seen) ? `⚪ ${open}` : `⚪ Betting: ${open}. Please look at ${seen.unchecked > 1 ? 'them' : 'it'}`);
      if (seen.maybe.length) body.push(`🎰 May be betting, please look: ${seen.maybe.slice(0, 3).join(', ')}`);
      if (web.length) body.push(`🎰 May be betting, please look: “Web Pay” payments with no name, ${webRunsWords(web)}`);
      if (unnamed.length) body.push(`🟡 QR payments with no name: ${runsWords(unnamed)}. Please ask who got the money`);
      const lend = Number(s.lender_out_php) || 0;
      body.push(`${lend > 0 ? '🟠' : '✅'} Other lenders: ${peso(lend)}${lend > 0 ? names(s.lender_names) : ''}`);
   }
   if (s.unlock === 'standard') body.push('🔒 Opened with the standard password');
   else if (s.unlock === 'typed')
      body.push(
         s.unlock_surname_match === false ? '🔒 Password typed by the borrower (not their surname)' : '🔒 Password typed by the borrower'
      );
   else if (s.unlock === 'failed') body.push('🔴 Could not open (locked)');
   if (s.status === 'complete' || s.status === 'partial' || s.status === 'open') {
      if (s.holder_match === true) body.push('✅ Name matches');
      else if (s.holder_match === false)
         body.push(s.holder_said_mine ? '🔴 Other name on it (they say it is theirs)' : '🔴 Other name on it');
      else body.push('⚪ No name on the file to check');
   }
   if (s.page_capped) body.push('📄 Long PDF: not every page was read for amounts; every page was checked for gambling names');
   const hit = (s.problems ?? []).map((p) => PROBLEM_WORDS[p]).filter(Boolean);
   if (hit.length) body.push(`↪️ On the way: ${hit.join(', ')}`);
   if (o.tier?.tier) {
      const limit = Number(o.limitUsd) > 0 ? ` · limit $${Number(o.limitUsd)}` : '';
      const ceiling = Number(o.tier.ceiling) > 0 ? ` (ceiling $${Number(o.tier.ceiling)})` : '';
      body.push(`🪜 Now: tier ${o.tier.tier}${o.tier.name ? ` ${o.tier.name}` : ''}${limit}${ceiling}`);
   }
   return `${top}\n\n${body.join('\n')}`.slice(0, 3900);
};

/**
 * The betting names in a finished statement that turn the borrower down automatically (George 2026-12-13: the same
 * rule as a proof of income, incomeDocGambling.ts). bet_names are the team's listed names found in the money going
 * out (intakeHistory.historyFacts) or printed on a photo of the history (the Gemini line read, statementRead.ts). A
 * name only the AI calls betting is never in bet_names. Not counted: a generic word alone ("bet", "casino": it can be
 * a shop or a surname, the team looks), and a statement with another person's name on it (it may not be their money).
 * Pure.
 */
export const statementGamblingNames = (s: Pick<CardStatement, 'bet_names' | 'holder_match'>): string[] => {
   if (s.holder_match === false) return [];
   const generic = new Set(GAMBLING_GENERIC);
   return (s.bet_names ?? []).filter((n): n is string => typeof n === 'string' && n.trim().length > 1 && !generic.has(n.trim().toLowerCase()));
};

/** The buttons: their Admin user page at the Statements row (the files open from there), and 👤 Open profile. Pure. */
export const statementCardKeyboard = (userId: string): TelegramInlineKeyboard =>
   withProfileButton([[{ text: '👀 Open this document', url: `${adminProfileUrl(userId)}#statements` }]], userId);

const COLS =
   'id, user_id, context, status, source_app, route, alternative, files, income_in_php, date_from, date_to, days_covered, bet_total_php, bet_by_day, bet_days, bet_names, lender_out_php, lender_names, holder_match, holder_said_mine, unlock, unlock_surname_match, page_capped, problems, second_account, pre_screening_id, submitted_at';

export type StatementCardResult =
   | { ok: true; posted?: { chat: string; msg: number | null }; skipped?: string }
   | { ok: false; error: string };

/** Runs of payments with no name, the AI stamp and what can't be real on this statement's files (document_scans). Not loaded = none said, the card still goes. */
const unnamedOn = async (svc: Svc, s: CardStatement): Promise<{ unnamed: UnnamedRun[]; web: WebRun[]; stamped: boolean; madeUp: string | null }> => {
   const paths = new Set((s.files ?? []).map((f) => (f as { path?: string | null }).path).filter(Boolean));
   const { data, error } = await svc.from('document_scans').select('paths, facts, doc_checks').eq('user_id', s.user_id).eq('origin', 'statement').order('created_at', { ascending: false }).limit(40);
   if (error) console.error('statement card: payments with no name not read', error.message);
   const mine = ((data ?? []) as Array<{ paths?: string[] | null; facts?: { unnamed_pays?: unknown; web_pays?: unknown } | null; doc_checks?: { made_with?: string | null; made_up?: string[] | null } | null }>).filter((r) => (r.paths ?? []).some((p) => paths.has(p)));
   return {
      unnamed: mostRuns(mine.map((r) => savedRuns(r.facts?.unnamed_pays))),
      web: mostWebRuns(mine.map((r) => savedWebRuns(r.facts?.web_pays))),
      stamped: mine.some((r) => isAiStamp(r.doc_checks?.made_with ?? null)),
      madeUp: mine.flatMap((r) => r.doc_checks?.made_up ?? [])[0] ?? null
   };
};

/**
 * Post the card for one finished statement, once. Never throws. kyc-cross-check {"statement_card": id}.
 */
export const postStatementCard = async (svc: Svc, id: string): Promise<StatementCardResult> => {
   try {
      // Claim it first: a second call (retry, double trigger) finds it taken and does nothing.
      const { data: claimed, error } = await svc
         .from('borrower_statements')
         .update({ team_posted_at: new Date().toISOString() })
         .eq('id', id)
         .is('team_posted_at', null)
         .neq('status', 'open')
         .select(COLS)
         .maybeSingle();
      if (error) return { ok: false, error: error.message };
      if (!claimed) return { ok: true, skipped: 'already posted, still open or not found' };
      const s = claimed as CardStatement;
      const skip = async (why: string): Promise<StatementCardResult> => {
         await svc
            .from('borrower_statements')
            .update({ team_card: { skipped: why } })
            .eq('id', id);
         return { ok: true, skipped: why };
      };
      const release = async (why: string): Promise<StatementCardResult> => {
         await svc.from('borrower_statements').update({ team_posted_at: null }).eq('id', id);
         return { ok: false, error: why };
      };
      if (!(s.files ?? []).length) return await skip('no files');

      // Listed gambling names in it → turned down automatically, card or no card (a new person rejected, an approved
      // or funded borrower gets no new loans; never throws, null when nothing was done).
      const gamblingNames = statementGamblingNames(s);
      let gamblingLine: string | null = null;
      if (gamblingNames.length) {
         const { data: who } = await svc
            .from('users')
            .select('username, loan_access_status, account_status, loan_requests_blocked, blocked_for_good_at')
            .eq('id', s.user_id)
            .maybeSingle();
         gamblingLine = (await rejectForGambling(svc, s.user_id, who, 'money history', statementBet(s)))?.line ?? null;
      }

      const [{ data: settings }, { data: user }, ps] = await Promise.all([
         svc.from('telegram_bot_settings').select('key, value').in('key', ['prescreen_chat_id', 'kyc_alert_chat_id']),
         svc.from('users').select('username, display_name, cs, market').eq('id', s.user_id).maybeSingle(),
         (s.pre_screening_id
            ? svc.from('pre_screenings').select('team_card').eq('id', s.pre_screening_id)
            : svc
                 .from('pre_screenings')
                 .select('team_card')
                 .eq('user_id', s.user_id)
                 .not('team_card', 'is', null)
                 .order('created_at', { ascending: false })
                 .limit(1)
         ).maybeSingle()
      ]);
      const get = (k: string) =>
         String((settings as Array<{ key: string; value?: string | null }> | null)?.find((r) => r.key === k)?.value ?? '').trim();
      const prescreenChat = get('prescreen_chat_id');
      const kycChat = get('kyc_alert_chat_id');
      const chat = prescreenChat || kycChat;
      if (!chat) return await release('no prescreen_chat_id / kyc_alert_chat_id');
      // The loan request card (with its 🧾 line) already goes to kyc_alert_chat_id: don't post a second time there.
      if (s.context === 'loan_request' && chat === kycChat) return await skip('same chat as the loan request card');

      const u = (user ?? {}) as { username?: string | null; display_name?: string | null; cs?: number | null; market?: string | null };
      const who = u.display_name?.trim() || (u.username ? `@${u.username}` : s.user_id.slice(0, 8));
      let tier: CardTier = null;
      if (u.market !== 'ID') {
         const { data: ceiling, error: ceilingError } = await svc.rpc('limit_ceiling_for', { p_user: s.user_id });
         if (!ceilingError) tier = (ceiling ?? null) as CardTier;
      }
      const cardText = statementCardText(s, {
         who: u.username && u.display_name ? `${who} (@${u.username})` : who,
         tier,
         limitUsd: u.cs ?? null,
         ...(await unnamedOn(svc, s).catch(() => ({})))
      });
      const text = gamblingLine ? `${cardText}\n\n${gamblingLine}`.slice(0, 3900) : cardText;
      const card = (ps?.data as { team_card?: { chat?: number | string; msg?: number } | null } | null)?.team_card;
      const replyTo = card?.chat && card.msg && String(card.chat) === String(chat) ? card.msg : undefined;
      const sent = (await sendTelegramMessage(chat, text, {
         inlineKeyboard: statementCardKeyboard(s.user_id),
         ...(replyTo ? { replyToMessageId: replyTo } : {}),
         aboutUserIds: [s.user_id]
      }).catch((err: unknown) => {
         console.error('statement card: telegram failed', err instanceof Error ? err.message : err);
         return null;
      })) as { message_id?: number } | null;
      if (!sent) return await release('telegram post failed');
      const posted = { chat: chatOf(sent, chat), msg: sent.message_id ?? null };
      await svc.from('borrower_statements').update({ team_card: posted }).eq('id', id);
      return { ok: true, posted };
   } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
   }
};
