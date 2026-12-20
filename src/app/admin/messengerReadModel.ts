// Who read our last Messenger message and has not written back (admin_messenger_read_states, migration
// 20261220040000_messenger_read_state.sql). The server decides the state; this file only shapes it for the
// Borrower contacts list. Pure.
//
// What the times mean:
//   lastOutAt   the newest message of ours we have a time for. Messages typed by hand in Meta's own inbox,
//               and most bot replies, have no recorded time, so this can be older than our real last message.
//   lastReadAt  Meta's read mark: everything we sent up to this moment was read. Not a per-message receipt.
//   lastInAt    their newest message to us.

export type MessengerReadStateName = 'not_read' | 'read_no_reply' | 'replied' | 'unknown';

export interface MessengerReadState {
   state: MessengerReadStateName;
   lastOutAt: string | null;
   lastReadAt: string | null;
   lastInAt: string | null;
}

type Row = Record<string, unknown>;

const STATES: readonly MessengerReadStateName[] = ['not_read', 'read_no_reply', 'replied', 'unknown'];
const time = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

/** The RPC's rows by borrower id. A row with no id is dropped; a state we don't know reads as unknown. */
export const messengerReadByUser = (rows: Row[] | null | undefined): Map<string, MessengerReadState> => {
   const out = new Map<string, MessengerReadState>();
   for (const row of rows ?? []) {
      const id = typeof row.user_id === 'string' ? row.user_id : '';
      if (!id) continue;
      const state = STATES.includes(row.state as MessengerReadStateName) ? (row.state as MessengerReadStateName) : 'unknown';
      out.set(id, { state, lastOutAt: time(row.last_out_at), lastReadAt: time(row.last_read_at), lastInAt: time(row.last_in_at) });
   }
   return out;
};

export const isReadNoReply = (read: MessengerReadState | null | undefined): boolean => read?.state === 'read_no_reply';

/** Newest read first, for the "Read, no reply" list. Rows without a state keep their order at the end. */
export const byNewestRead = <T extends { messengerRead?: MessengerReadState }>(rows: T[]): T[] =>
   rows
      .map((row, index) => ({ row, index, at: row.messengerRead?.lastReadAt ? Date.parse(row.messengerRead.lastReadAt) : -Infinity }))
      .sort((a, b) => b.at - a.at || a.index - b.index)
      .map((x) => x.row);

export type MessengerReadLine = { tone: 'warn' | 'plain'; label: string; parts: Array<{ label: string; at: string }> };

/**
 * The line under a borrower's name, or null when there is nothing worth saying (they answered, or we can't
 * tell). Plain words: "Read, no reply · We wrote … · They read …".
 */
export const messengerReadLine = (read: MessengerReadState | null | undefined): MessengerReadLine | null => {
   if (!read) return null;
   if (read.state === 'read_no_reply' && read.lastOutAt && read.lastReadAt) {
      return {
         tone: 'warn',
         label: 'Read, no reply',
         parts: [
            { label: 'We wrote', at: read.lastOutAt },
            { label: 'They read', at: read.lastReadAt }
         ]
      };
   }
   if (read.state === 'not_read' && read.lastOutAt)
      return { tone: 'plain', label: 'Not read yet', parts: [{ label: 'We wrote', at: read.lastOutAt }] };
   return null;
};
