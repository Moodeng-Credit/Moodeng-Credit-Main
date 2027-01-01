// "⏳ 24 hours on the board, not funded": one line on the card of a request ("💸 New loan request"), once, without a sound
// (George, 2027-01-01: "who's good but hasn't gotten a loan yet"). Looked at by close-people at 6 AM, 12 PM, 6 PM and 12 AM, which
// has read who is on the board anyway. Switch: telegram_bot_settings.board_card_waits = 'on'.
//
// state-events-dispatch writes FUNDED, OVERDUE, REPAID … on the same card, each time from the text it was first posted with. So the
// line is never saved in that text: the first stamp takes it away by itself. And a stamp that lands in the second of our edit is
// written once more on top of ours.
import { renderDecidedCard } from './adminCards.ts';
import type { ReadyFacts } from './queueReady.ts';
import { editPosted } from './postedCard.ts';
import { type StateEvent, stateEventStamp } from './stateEvents.ts';
import type { TelegramInlineKeyboard } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
const DAY = 86_400_000;
export const BOARD_LINE = '⏳ 24 hours on the board, not funded';

/** Under the first line, where it is seen. Pure. */
export const withBoardLine = (text: string): string => {
   const [first, ...rest] = text.split('\n');
   return [first, BOARD_LINE, ...rest].join('\n');
};

type Ref = { id: string; chat_id: string | null; message_id: string; original_text: string | null; original_payload: { links?: TelegramInlineKeyboard; board_line?: string } | null };

/** Returns how many cards got the line. Never throws. */
export const markBoardWaits = async (svc: Svc, facts: readonly ReadyFacts[], now: number, edit: typeof editPosted = editPosted): Promise<number> => {
   let marked = 0;
   for (const f of facts) {
      try {
         if (!f.loan_id || !f.board_at || now - Date.parse(f.board_at) < DAY) continue;
         const onBoard = async () => {
            const { data } = await svc.from('loans').select('loan_status, funded_at, on_hold_since').eq('id', f.loan_id).maybeSingle();
            return data?.loan_status === 'Requested' && !data.funded_at && !data.on_hold_since;
         };
         const { data, error } = await svc
            .from('admin_message_refs')
            .select('id, chat_id, message_id, original_text, original_payload')
            .eq('kind', 'loan')
            .eq('ref_id', f.loan_id)
            .eq('channel', 'telegram');
         if (error) throw new Error(error.message);
         for (const ref of (data ?? []) as Ref[]) {
            if (!ref.chat_id || ref.original_payload?.board_line || !/^(💸|🇮🇩) New loan request/u.test(ref.original_text ?? '')) continue;
            if (!(await onBoard())) break;
            // Marked first: an edit that fails is not tried every 6 hours.
            const { error: failed } = await svc
               .from('admin_message_refs')
               .update({ original_payload: { ...ref.original_payload, board_line: new Date(now).toISOString() } })
               .eq('id', ref.id);
            if (failed) throw new Error(failed.message);
            const place = { chat: ref.chat_id, message: Number(ref.message_id) };
            const links = ref.original_payload?.links ?? [];
            const text = ref.original_text as string;
            if (await edit(place, withBoardLine(text), links)) marked += 1;
            if (await onBoard()) continue;
            const { data: event } = await svc
               .from('state_events')
               .select('id, kind, ref_id, user_id, from_state, to_state, actor, meta, created_at')
               .eq('kind', 'loan')
               .eq('ref_id', f.loan_id)
               .order('id', { ascending: false })
               .limit(1)
               .maybeSingle();
            const stamp = event ? stateEventStamp(event as StateEvent) : null;
            await edit(place, stamp ? renderDecidedCard(text, { header: stamp.header, detail: stamp.detail, by: stamp.by, verb: stamp.verb, at: new Date(event.created_at) }) : text, links);
         }
      } catch (err) {
         console.error('board card not marked', f.loan_id, err instanceof Error ? err.message : err);
      }
   }
   return marked;
};
