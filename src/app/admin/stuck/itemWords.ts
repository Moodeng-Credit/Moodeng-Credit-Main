import type { OpenItem } from '../../../../supabase/functions/_shared/stuckItems';

/** The dot does not matter for the words. */
type Item = Omit<OpenItem, 'dot'>;

// What a tap on a missing thing says (MissingItems.tsx): what we have now, what would count, and who does the next step.
// The rules in words are those of Approvals → AI rules (rulesMap/rulesCatalog.ts); nothing is decided here. Pure.

export type ItemWords = { now: string; counts: string; next: string };

const PAPER_COUNTS: Record<string, string> = {
   papers_history:
      'One month of the account they are paid in and spend from: GCash, Maya or their bank. The full statement of last month (PDF) is enough. Screenshots need every day of the last 30 days, with the dates showing. For more than $20 we need two months.',
   papers_payslips:
      'Payslips for a whole month: one when they are paid once a month, two when they are paid twice. A work certificate with their name and pay on it counts too, but then we also need to see the pay arrive in their account.',
   papers_pay_lands: 'The history of the account their pay goes into, with their last payday on it.',
   papers_bill: 'A photo or PDF of the bill this loan is for, with the name, the amount and the date. Not older than 90 days.',
   papers_electric: 'A photo or PDF of their electric bill, with the name, the address and the date. Every request needs one.',
   papers_gscore: 'A screenshot of their GScore in GCash. We ask for it when they use lending apps, or when we see one in their history.'
};
const STEP_COUNTS: Record<string, string> = {
   signup: 'All the first questions answered.',
   messenger: 'They open Messenger from their page and send us the code that is there.',
   interview: 'Every question answered, and the interview sent.',
   yes: 'An answer to our question, on their page or in Messenger.',
   call: 'They pick a time on their page, and they come to the call.',
   address: 'A paper with their name and their address on it.',
   request: 'The loan form filled in and sent. It also asks for the ID check and the electric bill.'
};

const THEIR_WHY: Record<string, string> = {
   'their file is locked': 'A file came, but it has a password, so we cannot open it.',
   'only half a month came': 'Only half a month of pay came.',
   'they sent a different paper': 'Something came, but it is another paper.',
   'what came is a different paper or cannot be read': 'What came is another paper, or it cannot be read.',
   'we cannot read what came': 'What came cannot be read: blurry, cut off or badly printed.',
   'what came is too old': 'What came is too old.',
   'what came is not enough': 'Something came, but it is not enough.',
   'our question about it is open': 'It came, and we asked them something about it. They have not answered yet.',
   'never opened': 'They never opened it.',
   'opened, nothing answered': 'They opened it and answered nothing.',
   'started, not sent': 'They started it and did not send it.',
   'first questions not finished': 'They made an account and stopped in the first questions.',
   'not connected': 'Their Messenger is not connected, so we cannot write to them there.',
   'we asked, no answer yet': 'We asked them something, and there is no answer yet.',
   'not booked': 'They can book a video call and have not picked a time.',
   'they missed it': 'They booked a call and did not come.',
   'their time was given up, no new one booked':
      'They did not confirm their call, so the time was given up. They have not picked a new one.',
   'not sent': 'They can ask for a loan, and have not sent the request.',
   'the last one ran out after 7 days': 'Their last request ran out after 7 days. They have not sent a new one.'
};
const OUR_WHY: Record<string, string> = {
   'they say they have none': 'They say they do not have it. One of us decides if they go on without it.',
   'they say they are paid in cash': 'They say they are paid in cash. One of us decides if that is enough.',
   'waiting for your yes or no': 'They wait for your yes or no.',
   'they answered, nobody has looked': 'They answered our question, and nobody has looked yet.',
   'they can’t get what we asked': 'They say they cannot get what we asked for. One of us decides what now.',
   'no yes on record': 'They went on, but there is no yes on their account. Somebody has to look.',
   'sent, our AI could not grade it': 'Our AI could not read their interview. One of us has to look.',
   'the time passed, nobody marked how it went': 'The time of the call is over, and nobody marked how it went.',
   'done, waiting for your yes or no': 'The call is done. They wait for your yes or no.',
   'sent, held for our check': 'Their loan request is held until one of us looks. Lenders do not see it yet.',
   'on the board, no lender yet': 'The request is on the board, and nobody has funded it yet.'
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const end = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

function nowWords(i: Item): string {
   if (i.who === 'reading') return 'It came, and our AI is reading it now.';
   if (i.who === 'later') return 'Nobody asked for it yet, so they are not behind with it.';
   if (i.who === 'us') return OUR_WHY[i.why] ?? (i.why ? end(cap(i.why)) : 'It came, and nobody has looked at it yet.');
   const days = /^only (\d+ days?) came$/.exec(i.why)?.[1];
   if (days) return `What came covers only ${days}.`;
   const count = /^(\d+) of (\d+) answered$/.exec(i.why);
   if (count) return `They answered ${count[1]} of ${count[2]} questions and did not send it.`;
   return THEIR_WHY[i.why] ?? (i.why ? end(cap(i.why)) : 'We asked for it, and nothing has come yet.');
}

/** `canTell` = "Send an update" can go to them now. Pure. */
export function itemWords(i: Item, canTell: boolean): ItemWords {
   return {
      now: nowWords(i),
      counts: i.who === 'us' ? '' : (PAPER_COUNTS[i.key] ?? STEP_COUNTS[i.key] ?? ''),
      next:
         i.who === 'them'
            ? canTell
               ? '“Send an update” writes to them about it. You read the words first.'
               : 'They were told a moment ago, or we have no way to reach them.'
            : i.who === 'later'
              ? 'The loan form asks for what is still missing.'
              : ''
   };
}

/** "2 things missing"; '' = nothing. Pure. */
export const missingCount = (n: number): string => (n ? `${n} ${n === 1 ? 'thing' : 'things'} missing` : '');
