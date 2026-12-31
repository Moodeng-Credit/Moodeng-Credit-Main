import { getAdminCallApprovals, listInterestRefunds, listReferralClaims, listRequestPipeline } from '@/app/admin/adminSupabase';
import {
   loadIncomePapersToDecide,
   loadPreScreeningsToDecide,
   loadProofsToReview,
   type PaperToDecide
} from '@/app/admin/approvals/papersToDecide';
import { groupCallApprovals } from '@/app/admin/callApprovalsModel';
import { splitByAge } from '@/app/admin/freshRequest';
import type { HomeWorkGroup, HomeWorkItem } from '@/app/admin/home/homeWorkModel';
import { groupOf, type PipelineFacts, pipelineRow, rowWords } from '@/app/admin/requestPipeline';
import { loadServices, type PaidService, ServicesOffError } from '@/app/admin/services/servicesApi';
import { isNoteDue, loadOpenTeamNotes, noteToday, type OpenTeamNote } from '@/app/admin/teamNotesApi';
import { type BillsDue, buildBills } from '@/lib/bills';
import { fetchAdminCreatorApplications } from '@/lib/creatorApplication';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Home, the worklist's reads. One loader per source, so one failed read never blanks the rest, and a
// loader throws when it fails: homeWorkStore.ts then shows "Couldn't load", never a zero.
//
// Left out on purpose:
// - Fraud alerts: about 175 are open, mostly weak signs, with no severity to pick the strong ones by.
// - Team notes without a day: they are on Admin → Team notes. One with a day comes here when that day is there.
// - Reminder answers: the browser may not read that table (no row-level security policy), and a blocked read comes
//   back empty, which would look like "none". It needs a small database function first.

type GroupInfo = Pick<HomeWorkGroup, 'key' | 'title' | 'short' | 'seeAllHref' | 'tone' | 'planned'>;

const GROUPS = {
   requests: { key: 'requests', title: 'Loan requests to decide', short: 'Loan requests', seeAllHref: '/admin/requests', tone: 'now' },
   calls: { key: 'calls', title: 'Calls to decide', short: 'Calls to decide', seeAllHref: '/admin/calls', tone: 'now' },
   callsToday: { key: 'calls-today', title: 'Calls later today', seeAllHref: '/admin/calls', tone: 'now', planned: true },
   notes: { key: 'notes', title: 'Notes for today', short: 'Notes for today', seeAllHref: '/admin/team-notes', tone: 'now' },
   preScreening: {
      key: 'pre-screening',
      title: 'Pre-screenings to decide',
      short: 'Pre-screenings',
      seeAllHref: '/admin/pre-screening',
      tone: 'soon'
   },
   incomePapers: {
      key: 'income-docs',
      title: 'Income papers to decide',
      short: 'Income papers',
      seeAllHref: '/admin/income-docs',
      tone: 'soon'
   },
   proofs: {
      key: 'proof-requests',
      title: 'Proof sent in, to check',
      short: 'Proof to check',
      seeAllHref: '/admin/proof-requests',
      tone: 'soon'
   },
   bills: { key: 'bills', title: 'Bills to pay', short: 'Bills', seeAllHref: '/admin/bills', tone: 'soon' },
   services: {
      key: 'services',
      title: 'Paid services to look at',
      short: 'Paid services',
      seeAllHref: '/admin/services',
      tone: 'soon'
   },
   refunds: {
      key: 'interest-refunds',
      title: 'Interest refunds to send',
      short: 'Interest refunds',
      seeAllHref: '/admin/referrals',
      tone: 'soon'
   },
   claims: { key: 'referral-claims', title: 'Friends people say they invited', seeAllHref: '/admin/referrals', tone: 'plain' },
   creators: { key: 'creators', title: 'Creator applications', seeAllHref: '/admin/affiliates', tone: 'plain' },
   lessons: { key: 'ai-lessons', title: 'AI lessons waiting for a yes', seeAllHref: '/admin/ai-brain', tone: 'plain' }
} satisfies Record<string, GroupInfo>;

/** Every kind of work this file reads. */
export const HOME_WORK_KEYS: readonly string[] = Object.values(GROUPS).map((group) => group.key);

const ready = (info: GroupInfo, items: HomeWorkItem[]): HomeWorkGroup => ({ ...info, items, total: items.length, state: 'ready' });

/** The same, with what came in more than a week ago put apart (freshRequest.ts): shown on one line, not counted. */
const readyByAge = (info: GroupInfo, all: HomeWorkItem[], now: number): HomeWorkGroup => {
   const { recent, older } = splitByAge(all, now);
   return { ...ready(info, recent), older, olderTotal: older.length };
};

const BANGKOK = 'Asia/Bangkok';
const dayOf = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: BANGKOK });
const timeOf = (iso: string) =>
   new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: BANGKOK }).toLowerCase();
const dayWords = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: BANGKOK });

type CallRows = Awaited<ReturnType<typeof getAdminCallApprovals>>;

/** Calls that still need a yes or no (the same number as the Calls page), and the ones that start later today. Pure. */
export function callGroups(rows: CallRows, now: number): HomeWorkGroup[] {
   const { needsDecision, upcoming } = groupCallApprovals(rows, now);
   const item = (row: CallRows[number]): HomeWorkItem => {
      const start = row.callStartsAt;
      const when = start
         ? `${dayOf(Date.parse(start)) === dayOf(now) ? 'Call at' : `Call on ${dayWords(start)},`} ${timeOf(start)}`
         : 'Asked for access';
      return {
         id: row.userId,
         // The row's name is "Name · @username · email".
         title: row.name.split(' · ')[0],
         detail: when,
         userId: row.userId,
         waitingSince: start ?? row.request?.createdAt ?? null,
         href: `/admin/calls?sheet=${row.userId}`
      };
   };
   return [
      readyByAge(GROUPS.calls, needsDecision.map(item), now),
      ready(GROUPS.callsToday, upcoming.filter((row) => row.callStartsAt && dayOf(Date.parse(row.callStartsAt)) === dayOf(now)).map(item))
   ];
}

/** The requests the Loan requests page lists under "Needs you": the same rule, so the same number. Pure. */
export function requestGroup(facts: PipelineFacts[], now: number): HomeWorkGroup {
   const rows = facts.map((fact) => pipelineRow(fact, now)).filter((row) => groupOf(row) === 'us');
   return readyByAge(
      GROUPS.requests,
      rows.map((row) => ({
         id: row.userId,
         title: row.name,
         // The bar on top of every page shows the first part only: it must say why this one waits.
         detail: [
            `${row.amount ? `$${Number.isInteger(row.amount) ? row.amount : row.amount.toFixed(2)} request` : 'Request'}${row.bet ? ', betting' : ''}`,
            rowWords(row)
         ]
            .filter(Boolean)
            .join(' · '),
         userId: row.userId,
         waitingSince: row.since,
         href: `/admin/requests?user=${row.userId}`
      })),
      now
   );
}

/** One line a person, with how many papers of theirs wait: one sender never fills the whole list. Pure. */
function paperItems(papers: readonly PaperToDecide[]): HomeWorkItem[] {
   const people = new Map<string, PaperToDecide[]>();
   for (const paper of papers) {
      const key = paper.userId ?? paper.id;
      people.set(key, [...(people.get(key) ?? []), paper]);
   }
   // The papers come in order (mostHeldUpFirst), so each person's first one is the one to open.
   return [...people.values()].map((theirs): HomeWorkItem => {
      const [first] = theirs;
      return {
         id: first.id,
         title: first.name,
         detail: [theirs.length > 1 ? `${theirs.length} papers` : null, first.why].filter(Boolean).join(' · ') || undefined,
         userId: first.userId,
         waitingSince: first.waitingSince,
         later: first.later,
         ...(first.first ? { first: true } : {}),
         href: first.href
      };
   });
}

/** The papers of this week as people, and the older ones apart. The totals stay papers, as on the paper's own page. Pure. */
export function paperGroup(info: GroupInfo, papers: PaperToDecide[], now: number = Date.now()): HomeWorkGroup {
   const { recent, older } = splitByAge(papers, now);
   return { ...ready(info, paperItems(recent)), total: recent.length, older: paperItems(older), olderTotal: older.length };
}

/** The team's notes whose day came. Pure. */
export function notesGroup(notes: OpenTeamNote[], now: number): HomeWorkGroup {
   const today = noteToday(now);
   return ready(
      GROUPS.notes,
      notes
         .filter((note) => isNoteDue(note, today))
         .map((note) => ({
            id: note.id,
            title: note.name?.trim() || (note.username ? `@${note.username}` : 'No name'),
            detail: note.lines[0]?.text,
            userId: note.userId,
            waitingSince: `${note.remindOn}T00:00:00+07:00`,
            href: GROUPS.notes.seeAllHref
         }))
   );
}

/**
 * What we owe people now: affiliate payouts and lenders whose borrower is late. A bill we cannot pay yet (no wallet)
 * is left out. BitRepo vault loans need a read of the blockchain, so only the Bills page shows those. Pure.
 */
export function billsGroup(due: BillsDue): HomeWorkGroup {
   return ready(
      GROUPS.bills,
      buildBills({ ...due, vault_loans: [] }, {})
         .filter((bill) => bill.due)
         .map((bill) => ({
            id: bill.key,
            title: bill.title,
            detail: `$${(Number(bill.amount) / 1e6).toFixed(2)} to pay`,
            href: GROUPS.bills.seeAllHref
         }))
   );
}

/** Services that are down, short of credit or paid in the next days. What counts is decided by the checker (service-watch). Pure. */
export function servicesGroup(services: PaidService[]): HomeWorkGroup {
   return ready(
      GROUPS.services,
      services
         .filter((service) => service.check?.needs.length)
         .map((service) => ({
            id: service.key,
            title: service.name,
            detail: service.check!.needs.map((need) => need.words).join('. '),
            href: `${GROUPS.services.seeAllHref}?service=${service.key}`
         }))
   );
}

/** No list in the database yet = nothing to look at, not a failure. */
const servicesOrNone = () =>
   loadServices().catch((error): PaidService[] => {
      if (error instanceof ServicesOffError) return [];
      throw error;
   });

async function rpc<T>(name: string): Promise<T> {
   const { data, error } = await getSupabaseBrowserClient().rpc(name as never);
   if (error) throw new Error((error as { message: string }).message);
   return data as T;
}

const nameOf = (person: { display_name: string | null; username: string | null } | null) =>
   person?.display_name?.trim() || (person?.username ? `@${person.username}` : 'Unknown');

export interface HomeWorkLoader {
   groups: GroupInfo[];
   /** Changes with loans, requests or people, which are on the live channel. The others are read again now and then. */
   live: boolean;
   load: () => Promise<HomeWorkGroup[]>;
}

export const HOME_WORK_LOADERS: HomeWorkLoader[] = [
   {
      groups: [GROUPS.requests],
      live: true,
      load: async () => [requestGroup(await listRequestPipeline(7, { openOnly: true }), Date.now())]
   },
   {
      groups: [GROUPS.calls, GROUPS.callsToday],
      live: true,
      load: async () => callGroups(await getAdminCallApprovals(), Date.now())
   },
   { groups: [GROUPS.notes], live: false, load: async () => [notesGroup(await loadOpenTeamNotes(), Date.now())] },
   // The paper tables are not on the live channel. A decision in this browser is read at once (homeWorkDone); one by
   // somebody else comes in with the next change of a person, or within 5 minutes.
   { groups: [GROUPS.preScreening], live: true, load: async () => [paperGroup(GROUPS.preScreening, await loadPreScreeningsToDecide())] },
   { groups: [GROUPS.incomePapers], live: true, load: async () => [paperGroup(GROUPS.incomePapers, await loadIncomePapersToDecide())] },
   { groups: [GROUPS.proofs], live: true, load: async () => [paperGroup(GROUPS.proofs, await loadProofsToReview())] },
   { groups: [GROUPS.bills], live: false, load: async () => [billsGroup(await rpc<BillsDue>('admin_bills_due'))] },
   { groups: [GROUPS.services], live: false, load: async () => [servicesGroup(await servicesOrNone())] },
   {
      groups: [GROUPS.refunds],
      live: false,
      load: async () => [
         ready(
            GROUPS.refunds,
            (await listInterestRefunds())
               .filter((refund) => refund.status === 'pending')
               .map((refund) => ({
                  id: refund.id,
                  title: nameOf(refund.user),
                  detail: `$${Number(refund.amount_usd).toFixed(2)} to send`,
                  userId: refund.user?.id ?? null,
                  waitingSince: refund.created_at,
                  href: GROUPS.refunds.seeAllHref
               }))
         )
      ]
   },
   {
      groups: [GROUPS.claims],
      live: false,
      load: async () => [
         ready(
            GROUPS.claims,
            (await listReferralClaims())
               .filter((claim) => claim.status === 'pending')
               .map((claim) => ({ id: claim.id, title: claim.friend_name, waitingSince: claim.created_at, href: GROUPS.claims.seeAllHref }))
         )
      ]
   },
   {
      groups: [GROUPS.creators],
      live: false,
      load: async () => [
         ready(
            GROUPS.creators,
            (await fetchAdminCreatorApplications())
               .filter((application) => application.status === 'pending')
               .map((application) => ({ id: application.id, title: application.full_name, href: GROUPS.creators.seeAllHref }))
         )
      ]
   },
   {
      groups: [GROUPS.lessons],
      live: false,
      load: async () => [
         ready(
            GROUPS.lessons,
            ((await rpc<Array<{ id: string; lesson: string; status: string; created_at: string }> | null>('admin_ai_brain_list')) ?? [])
               .filter((lesson) => lesson.status === 'proposed')
               .map((lesson) => ({ id: lesson.id, title: lesson.lesson, waitingSince: lesson.created_at, href: GROUPS.lessons.seeAllHref }))
         )
      ]
   }
];
