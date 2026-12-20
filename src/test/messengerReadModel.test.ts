import { describe, expect, it } from 'vitest';

import {
   byNewestRead,
   isReadNoReply,
   messengerReadByUser,
   messengerReadLine,
   type MessengerReadState
} from '@/app/admin/messengerReadModel';

const OUT = '2026-12-18T08:10:00Z';
const READ = '2026-12-18T10:02:00Z';
const state = (over: Partial<MessengerReadState>): MessengerReadState => ({
   state: 'unknown',
   lastOutAt: null,
   lastReadAt: null,
   lastInAt: null,
   ...over
});

describe('messengerReadByUser', () => {
   it('keeps the server state and times by borrower id', () => {
      const map = messengerReadByUser([{ user_id: 'u1', state: 'read_no_reply', last_out_at: OUT, last_read_at: READ, last_in_at: null }]);
      expect(map.get('u1')).toEqual({ state: 'read_no_reply', lastOutAt: OUT, lastReadAt: READ, lastInAt: null });
   });

   it('reads an unexpected state as unknown, drops rows with no id and bad times', () => {
      const map = messengerReadByUser([
         { user_id: 'u1', state: 'opened', last_out_at: 'yesterday' },
         { state: 'read_no_reply', last_out_at: OUT }
      ]);
      expect(map.size).toBe(1);
      expect(map.get('u1')).toEqual({ state: 'unknown', lastOutAt: null, lastReadAt: null, lastInAt: null });
      expect(messengerReadByUser(null).size).toBe(0);
   });
});

describe('messengerReadLine', () => {
   it('read, no reply: when we wrote and when they read', () => {
      expect(messengerReadLine(state({ state: 'read_no_reply', lastOutAt: OUT, lastReadAt: READ }))).toEqual({
         tone: 'warn',
         label: 'Read, no reply',
         parts: [
            { label: 'We wrote', at: OUT },
            { label: 'They read', at: READ }
         ]
      });
   });

   it('not read yet: only when we wrote', () => {
      expect(messengerReadLine(state({ state: 'not_read', lastOutAt: OUT }))).toEqual({
         tone: 'plain',
         label: 'Not read yet',
         parts: [{ label: 'We wrote', at: OUT }]
      });
   });

   it('says nothing when they answered, when we cannot tell, or when a time is missing', () => {
      expect(messengerReadLine(state({ state: 'replied', lastOutAt: OUT, lastInAt: READ }))).toBeNull();
      expect(messengerReadLine(state({ state: 'unknown', lastOutAt: OUT }))).toBeNull();
      expect(messengerReadLine(state({ state: 'read_no_reply', lastOutAt: OUT }))).toBeNull();
      expect(messengerReadLine(undefined)).toBeNull();
   });
});

describe('the Read, no reply list', () => {
   it('only read_no_reply counts', () => {
      expect(isReadNoReply(state({ state: 'read_no_reply' }))).toBe(true);
      expect(isReadNoReply(state({ state: 'not_read' }))).toBe(false);
      expect(isReadNoReply(undefined)).toBe(false);
   });

   it('newest read first; rows without a read time keep their order at the end', () => {
      const rows = [
         { id: 'none-1' },
         { id: 'older', messengerRead: state({ state: 'read_no_reply', lastReadAt: '2026-12-17T01:00:00Z' }) },
         { id: 'newer', messengerRead: state({ state: 'read_no_reply', lastReadAt: '2026-12-19T01:00:00Z' }) },
         { id: 'none-2' }
      ];
      expect(byNewestRead(rows).map((r) => r.id)).toEqual(['newer', 'older', 'none-1', 'none-2']);
   });
});
