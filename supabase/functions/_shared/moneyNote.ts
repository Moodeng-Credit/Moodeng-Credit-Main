// A payment a person has to book, give back or look at, and a limit that did not grow after a repayment: one short post in
// the team's Repayments & Ops group (2027-01-01). Before this the first kind was only on Discord, in the busiest channel,
// and the second went to a Discord channel that is not set up, so nobody heard it. Discord gets what it always got.
//
// The two first lines below have a rule in public.team_post_rules (NEEDS YOU, with sound, also at night): change one here
// and its pattern there together.
import { adminUserUrl } from './adminCards.ts';
import { sendAsking } from './postedCard.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const HEAD = { payment: '🛑 Payment to check', limit: '🛑 Limit did not grow' } as const;

export type MoneyNote = {
   kind: keyof typeof HEAD;
   /** The loan's short id. */
   loan: string;
   /** Whose page opens, and whose name is on top: the borrower, or who sent the payment in. */
   userId?: string | null;
   /** USDC in human units. */
   amount?: number | null;
   what: string;
   todo: string;
   /** The payment on Base. */
   tx?: string | null;
   loanId?: string | null;
   /**
    * What ends it, so the post stops asking (app_private.team_post_outcome, kind money): the payment is booked, the due date
    * is moved, the limit went up. None = nothing in the database says it: only a person closes it, and it never runs out.
    */
   waits?: 'booked' | 'due' | 'limit';
   /** Every key this payment would spend in used_payment_hashes: a smart wallet's payment does not spend its transaction hash. */
   spends?: string[];
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const TX = /^0x[0-9a-f]{64}$/i;

/** Who, how much, what happened, what to do, where. Pure. */
export const moneyNoteText = (n: MoneyNote, who: string | null): string =>
   [
      [HEAD[n.kind], typeof n.amount === 'number' && Number.isFinite(n.amount) ? `$${n.amount.toFixed(2)}` : null, who, n.loan].filter(Boolean).join(' · '),
      cap(n.what.trim()),
      `👉 ${n.todo.trim()}`,
      n.userId ? adminUserUrl(n.userId) : null,
      n.tx && TX.test(n.tx) ? `https://basescan.org/tx/${n.tx}` : null
   ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 3900);

/** Posts it. Never throws: the payment is what matters. */
export const sendMoneyNote = async (svc: Svc, note: MoneyNote): Promise<boolean> => {
   try {
      const [{ data: chatRow }, { data: user }] = await Promise.all([
         svc.from('telegram_bot_settings').select('value').eq('key', 'team_group_chat_id').maybeSingle(),
         note.userId ? svc.from('users').select('username, display_name').eq('id', note.userId).maybeSingle() : Promise.resolve({ data: null })
      ]);
      const chat = (chatRow?.value as string | undefined)?.trim() || Deno.env.get('TEAM_TELEGRAM_CHAT_ID');
      if (!chat) return false;
      const who = user?.username ? `@${user.username}` : user?.display_name?.trim() || null;
      await sendAsking(
         svc,
         {
            kind: 'money',
            ref: `${note.loanId ?? note.loan}:${note.tx ?? note.kind}`,
            user: note.userId,
            name: user?.display_name?.trim() || who,
            extra: { ...(note.waits ? { waits: note.waits } : {}), ...(note.tx ? { tx: note.tx } : {}), ...(note.spends?.length ? { spends: note.spends.map((h) => h.toLowerCase()) } : {}) }
         },
         chat,
         moneyNoteText(note, who),
         note.userId ? { aboutUserIds: [note.userId] } : {}
      );
      return true;
   } catch (err) {
      console.error('money note: not posted', err instanceof Error ? err.message : err);
      return false;
   }
};

/**
 * creditProgression.ts hands over one sentence ("⚠️ T-12: a full-limit loan was repaid but … Re-run growth …"): the loan is
 * in the first line here, and what to do is its last part. Pure.
 */
export const limitNote = (said: string, loan: { tracking_id?: unknown; id?: unknown; borrower_user_id?: unknown }): MoneyNote => {
   const tag = String(loan.tracking_id ?? loan.id ?? 'loan');
   const clean = said.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '').trim();
   const body = clean.startsWith(tag) ? clean.slice(tag.length).replace(/^[:\s]+/, '') : clean;
   const at = body.search(/(?:If they are approved again: )?(?:Re-run growth|Unpause growth|Check their limit|Raise their limit)/);
   return {
      kind: 'limit',
      loan: tag,
      loanId: typeof loan.id === 'string' ? loan.id : null,
      waits: 'limit',
      userId: typeof loan.borrower_user_id === 'string' ? loan.borrower_user_id : null,
      what: at > 0 ? body.slice(0, at) : body,
      todo: at > 0 ? body.slice(at) : 'Open their page in Admin and look at Limit growth.'
   };
};
