import { type ComingDueLoan, type ComingDueParty, connectBorrower, logAdminAction, nudgeBorrower } from '@/app/admin/adminSupabase';
import { type ChatPromise, loadChatPromises } from '@/app/admin/collect/chatPromises';
import { type Contact, CONTACT_ACTIONS, readContacts, type TalkOutcome } from '@/app/admin/collect/contactModel';
import { type BookLoan, type BookRow, buildLateBook, isOpenLoan, type LateBook } from '@/app/admin/collect/lateBook';
import { loadLoanLabels, NO_LABELS } from '@/app/admin/loanLabels';
import { type CallRow, loadCallQueue, markCall } from '@/lib/callQueue';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Collect: the reads and the saves. A failed read of the loans throws, so a page can say "could not load";
// it is never an empty list or $0. What we did about a loan is kept in admin_audit_logs. Messages go out through the
// two functions Coming due already used, unchanged: this file only adds the record.

const LOANS =
   'id,tracking_id,borrower_user_id,total_repayment_amount,repaid_amount,due_date,due_timezone,repayment_schedule,loan_status,repayment_status,is_test,refunded_at,offplatform_settled_at,market';
const PEOPLE =
   'id,username,display_name,email,telegram_username,wallet_address,whatsapp_number,facebook_name,facebook_profile_url,created_at';
const CHUNK = 100;

type Row = Record<string, unknown>;

/** Runs a read for every 100 ids (long lists do not fit in one address). Throws when one of them fails. */
async function byIds(
   ids: readonly string[],
   read: (chunk: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<Row[]> {
   const chunks: string[][] = [];
   for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
   const answers = await Promise.all(chunks.map(read));
   return answers.flatMap(({ data, error }) => {
      if (error) throw new Error(error.message);
      return (data ?? []) as Row[];
   });
}

/** Everyone who owes money. `people: false` skips names and phones, for a page that only shows the totals. */
export async function loadLateBook({ people = true, now = Date.now() }: { people?: boolean; now?: number } = {}): Promise<LateBook> {
   const supabase = getSupabaseBrowserClient();
   const [loans, labels] = await Promise.all([
      supabase
         .from('loans')
         .select(LOANS)
         .eq('loan_status', 'Lent')
         .in('repayment_status', ['Unpaid', 'Partial'])
         .eq('is_test', false)
         .is('refunded_at', null)
         .limit(5000),
      // Without the marks the book says so itself (`labelsMissing`).
      loadLoanLabels().catch(() => NO_LABELS)
   ]);
   if (loans.error) throw new Error(loans.error.message);
   const open = ((loans.data ?? []) as unknown as BookLoan[]).filter(isOpenLoan);
   const byId = new Map<string, ComingDueParty>();
   if (people) {
      const ids = [...new Set(open.map((loan) => loan.borrower_user_id as string))];
      for (const row of await byIds(ids, (chunk) => supabase.from('users').select(PEOPLE).in('id', chunk))) {
         byId.set(String(row.id), row as unknown as ComingDueParty);
      }
   }
   return buildLateBook(open, { labels, people: byId, now });
}

export interface CollectActivity {
   /** Newest first; null when the read failed (then we do not know, which is not "never"). */
   contacts: Contact[] | null;
   /** Today's call list by loan; null when it could not be read or is off. */
   calls: ReadonlyMap<string, CallRow> | null;
   /** What they wrote on Messenger about paying, by loan; null when it could not be read. */
   said: ReadonlyMap<string, ChatPromise> | null;
}

async function loadContacts(userIds: readonly string[]): Promise<Contact[]> {
   const supabase = getSupabaseBrowserClient();
   const rows = await byIds(userIds, (chunk) =>
      supabase
         .from('admin_audit_logs')
         .select('actor_user_id,action,target_id,target_user_id,metadata,created_at')
         .in('action', Object.values(CONTACT_ACTIONS))
         .in('target_user_id', chunk)
         .order('created_at', { ascending: false })
         .limit(1000)
   );
   const actors = [...new Set(rows.map((row) => row.actor_user_id).filter((id): id is string => typeof id === 'string'))];
   const names = new Map<string, string>();
   if (actors.length) {
      // Without the names the line still says what and when.
      const { data } = await supabase.from('users').select('id,username').in('id', actors);
      for (const user of (data ?? []) as Array<{ id: string; username: string | null }>)
         if (user.username) names.set(user.id, user.username);
   }
   return readContacts(rows, names);
}

/** What we already did (messages and talks saved from this page, today's call list), and what they wrote about paying. Never throws. */
export async function loadCollectActivity(book: LateBook): Promise<CollectActivity> {
   const [contacts, queue, said] = await Promise.all([
      loadContacts([...new Set(book.rows.map((row) => row.userId))]).catch(() => null),
      loadCallQueue(),
      loadChatPromises().catch(() => null)
   ]);
   return { contacts, calls: queue?.on ? new Map(queue.rows.map((row) => [row.loan_id, row])) : null, said };
}

const record = (row: BookRow, kind: keyof typeof CONTACT_ACTIONS, metadata: Record<string, unknown>) =>
   logAdminAction({ action: CONTACT_ACTIONS[kind], target_table: 'loans', target_id: row.loanId, target_user_id: row.userId, metadata });

export interface SendResult {
   /** "email", "Telegram"; empty when they have neither, and then nothing went out. */
   channels: string[];
   /** False when the message went out but the note of it could not be saved. */
   saved: boolean;
}

/**
 * Send the reminder or the check-in, then save that we did. A message that went out but could not be saved is not an
 * error: saying "failed" would make the team send it twice.
 */
export async function sendContact(row: BookRow, kind: 'nudge' | 'checkIn'): Promise<SendResult> {
   const loan = { id: row.loanId, borrower: { id: row.userId } } as ComingDueLoan;
   const sent = await (kind === 'nudge' ? nudgeBorrower(loan) : connectBorrower(loan));
   const channels = [sent.borrowerEmailSent ? 'email' : null, sent.borrowerTelegramSent ? 'Telegram' : null].filter(
      (channel): channel is string => channel != null
   );
   if (!channels.length) return { channels, saved: true };
   const saved = await record(row, kind, { channels }).then(
      () => true,
      () => false
   );
   return { channels, saved };
}

export interface Talk {
   outcome: TalkOutcome;
   promisedOn: string | null;
   note: string;
}

/** Talks already on the call list whose own note failed to save: a second try must not count the call twice. */
const listedTalks = new Set<string>();

/**
 * Save a talk. On today's call list it is also marked there, the way Call today does it, so nobody calls them twice.
 * That list has no place for "reached, can't pay now", and takes a wrong number only while it shows one.
 */
export async function saveTalk(row: BookRow, talk: Talk, call: CallRow | undefined): Promise<'saved' | 'closed'> {
   const promisedOn = talk.outcome === 'will_pay' ? talk.promisedOn : null;
   if (talk.outcome === 'will_pay' && !promisedOn) throw new Error('Pick the day they will pay.');
   const onList = Boolean(call) && talk.outcome !== 'cant_pay' && (talk.outcome !== 'wrong_number' || Boolean(call?.phone));
   const talkKey = JSON.stringify([row.loanId, talk.outcome, promisedOn, talk.note]);
   let listed = listedTalks.has(talkKey);
   let closed = false;
   if (onList && !listed) {
      const outcome = talk.outcome === 'will_pay' ? 'reached' : (talk.outcome as 'no_answer' | 'wrong_number');
      const status = await markCall(row.loanId, outcome, promisedOn, talk.note);
      // Already paid: what they said is still worth keeping.
      closed = status === 'closed';
      if (status === 'error') throw new Error('Could not save it on the call list. Refresh and try again.');
      listed = status === 'saved';
      if (listed) listedTalks.add(talkKey);
   }
   try {
      await record(row, 'talk', { outcome: talk.outcome, promised_on: promisedOn, note: talk.note.trim() || null, call_list: listed });
   } catch {
      if (closed) return 'closed';
      throw new Error(listed ? 'Saved on the call list, but not as the last contact here.' : 'Could not save it. Try again.');
   }
   listedTalks.delete(talkKey);
   return closed ? 'closed' : 'saved';
}
