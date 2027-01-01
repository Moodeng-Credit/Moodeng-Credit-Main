// The money of the day, one post at 21:06 Bangkok (George, 2027-01-01: "when money comes in, money comes out"). Sent by
// loan-weekly-digest {event: 'money_day'}, which the job money-day-daily calls while telegram_bot_settings.money_day_post is 'on'.
// The numbers come from public.money_day_facts (20270102140000_what_telegram_did_not_tell.sql says from where); here only words.
// It covers the 24 hours up to 21:00, so what comes in later tonight is in tomorrow's. Nothing moved = no post.
//
// Each fact once. A funded loan is money out, and has one line. What borrowers cash out is that same money moving on, so it has a
// line of its own and is in no sum.
import { adminProfileUrl } from './adminProfile.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';
import { cutRich, type RichPart, type RichText, richText } from './teamText.ts';

const LOANS_URL = 'https://moodeng.app/admin/loans';
const BILLS_URL = 'https://moodeng.app/admin/bills';
const ODD_MAX = 5;

type Sum = { n: number; sum: number | string };
export type OddMoney = { what: string; line: string | null; user: string | null; name: string | null; today: boolean };
/** public.money_day_facts. */
export type MoneyDayFacts = {
   since: string;
   till: string;
   repaid: Sum & { parts: number };
   auto: Sum;
   parts_open: number;
   funded: Sum;
   cashed_out: Sum;
   partners: Sum;
   vault_out: Sum;
   vault_in: Sum;
   lenders: Sum;
   odd: OddMoney[];
};

const usd = (v: number) => `$${v.toFixed(2)}`;
const of = (s: Sum) => Number(s.sum) || 0;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const day = (iso: string) =>
   new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

/** In and out, as the first line says them. Pure. */
export const moneyTotals = (f: MoneyDayFacts): { in: number; out: number } => ({
   in: of(f.repaid) + of(f.vault_in),
   out: of(f.funded) + of(f.partners) + of(f.vault_out) + of(f.lenders)
});

/** "🛑 Payment to check · $23.00 · @ana · T-12" → without the mark and the @: a handle would put the post under that person's last one. */
const oddLine = (o: OddMoney): RichPart[] => {
   const said = (o.line ?? '').replace(/^NEEDS YOU · /, '').replace(/@/g, '').trim();
   const name = o.name?.replace(/@/g, '').trim();
   const who: RichPart[] = o.user ? [' · ', { text: name || 'Open their page', url: adminProfileUrl(o.user) }] : name ? [` · ${name}`] : [];
   return [`\n${said.length > 130 ? `${said.slice(0, 129)}…` : said}`, ...who, o.today ? '' : ' · still open'];
};

export type MoneyDayPost = RichText & { keyboard: TelegramInlineKeyboard };
/** The post. null = nothing moved and nothing new stands out. Pure. */
export const moneyDayPost = (f: MoneyDayFacts): MoneyDayPost | null => {
   const moved = [f.repaid, f.funded, f.cashed_out, f.partners, f.vault_out, f.vault_in, f.lenders].some((s) => s.n > 0) || f.parts_open > 0;
   if (!moved && !f.odd.some((o) => o.today)) return null;
   const sums = moneyTotals(f);
   const line = (words: string, s: Sum, more = '') => (s.n > 0 ? `\n${words} · ${s.n} · ${usd(of(s))}${more}` : '');
   const auto = f.auto.n === 0 ? '' : usd(of(f.auto)) === usd(of(f.repaid)) ? ' · all by auto-pay' : ` · ${usd(of(f.auto))} of it by auto-pay`;
   const parts = f.repaid.parts > 0 ? ` · ${count(f.repaid.parts, 'is a part', 'are parts')}` : '';
   const comes =
      line('✅ Repaid', f.repaid, `${parts}${auto}`) +
      (f.parts_open > 0 ? `\n✅ And ${count(f.parts_open, 'more part payment', 'more part payments')}, amount only on the 🟡 post` : '') +
      line('🏦 The vault lent us', f.vault_in);
   const goes =
      line('💰 Lent to borrowers', f.funded) + line('🎁 To partners', f.partners) + line('🏦 Back to the vault', f.vault_out) + line('↩️ Back to lenders', f.lenders);
   const text: RichPart[] = [{ text: `💵 Money today · ${day(f.till)}`, bold: true }, ` · in ${usd(sums.in)} · out ${usd(sums.out)}`];
   if (comes) text.push('\n\n', { text: 'In', bold: true }, comes);
   if (goes) text.push('\n\n', { text: 'Out', bold: true }, goes);
   if (f.cashed_out.n > 0) text.push(`\n${goes ? '' : '\n'}💸 Borrowers cashed out · ${f.cashed_out.n} · ${usd(of(f.cashed_out))} · not in the sums`);
   if (f.odd.length) {
      text.push('\n\n', { text: '👀 Look at', bold: true }, ...f.odd.slice(0, ODD_MAX).flatMap(oddLine));
      if (f.odd.length > ODD_MAX) text.push(`\n+${f.odd.length - ODD_MAX} more`);
   }
   text.push('\n\n9 PM to 9 PM, Bangkok');
   return { ...cutRich(richText(text), 3900), keyboard: [[{ text: '📋 Loans in admin', url: LOANS_URL }, { text: '🧾 Bills', url: BILLS_URL }]] };
};

const DAY_KEY = 'money_day_last';
// deno-lint-ignore no-explicit-any
type Svc = any;
/** One post a day. dry = its text, also while it is switched off. force = also when it was sent, and with `at` the day before that moment. Throws when the numbers can not be read: a wrong "$0" would be worse than no post. */
export const sendMoneyDay = async (svc: Svc, o: { dry?: boolean; force?: boolean; at?: string } = {}, send: typeof sendTelegramMessage = sendTelegramMessage) => {
   const { data, error } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['money_day_post', DAY_KEY, 'team_group_chat_id']);
   if (error) throw new Error(error.message);
   const setting = (key: string) => ((data ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === key)?.value?.trim() ?? '';
   if (!o.dry && setting('money_day_post').toLowerCase() !== 'on') return { ok: true, skipped: 'switched off' };
   const other = Boolean(o.at && (o.dry || o.force));
   const { data: facts, error: failed } = await svc.rpc('money_day_facts', other ? { p_at: o.at } : {});
   if (failed || !facts) throw new Error(`money_day_facts: ${failed?.message ?? 'no answer'}`);
   const f = facts as MoneyDayFacts;
   const post = moneyDayPost(f);
   if (o.dry) return { ok: true, dry: true, till: f.till, text: post?.text ?? null };
   if (!post) return { ok: true, skipped: 'nothing moved' };
   if (!o.force && Date.parse(setting(DAY_KEY)) === Date.parse(f.till)) return { ok: true, skipped: 'already sent' };
   const chat = setting('team_group_chat_id');
   if (!chat) return { ok: false, error: 'team_group_chat_id is not set' };
   const save = async (value: string) => {
      const { error: e } = await svc.from('telegram_bot_settings').upsert({ key: DAY_KEY, value }, { onConflict: 'key' });
      if (e) throw new Error(e.message);
   };
   const last = setting(DAY_KEY);
   // A day that was missed is posted later: the newest one that went out stays remembered.
   if (Date.parse(last) > Date.parse(f.till)) {
      await send(chat, post.text, { entities: post.entities, inlineKeyboard: post.keyboard, ownFacebookNames: true });
      return { ok: true, sent: true, till: f.till };
   }
   // Saved first: a call that comes twice never posts twice. Not sent = it may be tried again.
   await save(f.till);
   try {
      await send(chat, post.text, { entities: post.entities, inlineKeyboard: post.keyboard, ownFacebookNames: true });
   } catch (err) {
      await save(last).catch(() => undefined);
      throw err;
   }
   return { ok: true, sent: true, till: f.till };
};
