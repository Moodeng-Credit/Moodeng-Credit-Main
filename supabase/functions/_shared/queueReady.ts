// "💚 Ready, no loan yet", the third part of the queue post (George, 2027-01-01: "who's good but hasn't gotten a loan yet").
// Who is approved and who is on the board comes from person_stage, with the list close-people reads anyway: stage "form" = approved
// and the next step is the loan form, stage "board" = their request waits for a lender. Nothing is decided here.
// public.queue_ready_facts adds the day of the yes, the limit, and since when the request stands on the board.
// Switch: telegram_bot_settings.queue_ready_part = 'on'.
import { adminProfileUrl } from './adminProfile.ts';
import type { StuckPerson } from './closeBoard.ts';
import { short } from './teamCard.ts';
import type { RichPart } from './teamText.ts';

const DAY = 86_400_000;
const APPROVED_MAX = 8;
/** Named this long after the yes. Then only counted: the same names every day say nothing new. */
const RECENT_DAYS = 14;
/** The chip on the Users page: everybody approved who has no loan and no request now. Stuck people only has the last 7 days. */
const CAN_BORROW = 'Admin → Users → Can borrow';
const BOARD_MAX = 5;

/** public.queue_ready_facts. */
export type ReadyFacts = {
   user_id: string;
   approved_at: string | null;
   limit_usd: number | string | null;
   asked: boolean;
   loan_id: string | null;
   loan_usd: number | string | null;
   board_at: string | null;
};
export type ReadyPart = { parts: RichPart[]; ids: ReadonlySet<string> };

/** Everybody the part can be about. Pure. */
export const readyIds = (all: readonly StuckPerson[]): string[] => all.filter((p) => p.stage === 'form' || p.stage === 'board').map((p) => p.user_id);

const time = (iso: string | null) => {
   const t = Date.parse(iso ?? '');
   return Number.isFinite(t) ? t : 0;
};
const money = (v: number | string | null) => {
   const n = Number(v);
   return n > 0 ? `$${Number.isInteger(n) ? n : n.toFixed(2)}` : '';
};
const ago = (at: number, now: number) => {
   const d = Math.floor((now - at) / DAY);
   return d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

/** The part, and who is in it: they stand nowhere else in the post. null = nobody. Pure. */
export const readyPart = (all: readonly StuckPerson[], facts: readonly ReadyFacts[], now: number): ReadyPart | null => {
   const by = new Map(facts.map((f) => [f.user_id, f]));
   const rows = all.flatMap((p) => {
      const f = by.get(p.user_id);
      return f ? [{ p, f }] : [];
   });
   const approved = rows.filter(({ p, f }) => p.stage === 'form' && !f.asked).sort((a, b) => time(b.f.approved_at) - time(a.f.approved_at));
   const board = rows.filter(({ p, f }) => p.stage === 'board' && f.loan_id && time(f.board_at) > 0 && now - time(f.board_at) > DAY).sort((a, b) => time(a.f.board_at) - time(b.f.board_at));
   if (!approved.length && !board.length) return null;
   const name = (p: StuckPerson): RichPart => ({ text: short((p.name?.trim() || p.username?.trim() || 'No name').replace(/@/g, ''), 32), url: adminProfileUrl(p.user_id) });
   const parts: RichPart[] = ['\n\n', { text: '💚 Ready, no loan yet', bold: true }];
   const recent = approved.filter(({ f }) => now - time(f.approved_at) <= RECENT_DAYS * DAY);
   const older = approved.length - recent.length;
   for (const { p, f } of recent.slice(0, APPROVED_MAX)) {
      const limit = money(f.limit_usd);
      parts.push('\n• ', name(p), ` · approved ${ago(time(f.approved_at), now)}${limit ? ` · limit ${limit}` : ''}`);
   }
   if (recent.length > APPROVED_MAX) parts.push(`\n… and ${recent.length - APPROVED_MAX} more: ${CAN_BORROW}`);
   if (older) parts.push(`\n${older} approved over ${RECENT_DAYS} days ago, no loan yet: ${CAN_BORROW}`);
   for (const { p, f } of board.slice(0, BOARD_MAX)) {
      const d = Math.floor((now - time(f.board_at)) / DAY);
      parts.push('\n⏳ ', name(p), `${money(f.loan_usd) ? ` · ${money(f.loan_usd)}` : ''} · on the board ${d} ${d === 1 ? 'day' : 'days'}, nobody funded it`);
   }
   if (board.length > BOARD_MAX) parts.push(`\n… and ${board.length - BOARD_MAX} more on the board: Admin → Loan requests`);
   return { parts, ids: new Set([...approved, ...board].map(({ p }) => p.user_id)) };
};

/** Asked only when somebody is on one of the two stages. Unreadable = no part. Never throws. */
// deno-lint-ignore no-explicit-any
export const readReadyFacts = async (svc: any, ids: string[]): Promise<ReadyFacts[]> => {
   if (!ids.length) return [];
   try {
      const { data, error } = await svc.rpc('queue_ready_facts', { p_users: ids });
      if (error) throw new Error(error.message);
      return (data ?? []) as ReadyFacts[];
   } catch (err) {
      console.warn('queue post: ready part not read', err instanceof Error ? err.message : err);
      return [];
   }
};
