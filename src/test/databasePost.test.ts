import { describe, expect, it, vi } from 'vitest';

import { postForDatabase, readDatabasePost } from '../../supabase/functions/_shared/databasePost';
import { withoutBotKey } from '../../supabase/functions/_shared/withoutBotKey';

const good = { action: 'team_post', chat_id: '-5150000001', text: 'Hello team' };

describe('readDatabasePost', () => {
   it('takes a group and a text', () => {
      expect(readDatabasePost(good)).toEqual({ chatId: '-5150000001', text: 'Hello team' });
   });

   it("refuses a person's own chat, a channel name, and an empty text", () => {
      expect(readDatabasePost({ ...good, chat_id: '5150000001' })).toBeNull();
      expect(readDatabasePost({ ...good, chat_id: '@somechannel' })).toBeNull();
      expect(readDatabasePost({ ...good, chat_id: -5150000001 })).toBeNull();
      expect(readDatabasePost({ ...good, text: '  ' })).toBeNull();
      expect(readDatabasePost(null)).toBeNull();
   });
});

describe('postForDatabase', () => {
   it('says ok only after Telegram took it', async () => {
      const send = vi.fn().mockResolvedValue({ message_id: 1 });
      expect(await postForDatabase(good, 'secret', send)).toEqual({ status: 200, body: { ok: true } });
      expect(send).toHaveBeenCalledWith({ chatId: '-5150000001', text: 'Hello team' });
   });

   it('is closed while the admin token is not set', async () => {
      const send = vi.fn();
      expect((await postForDatabase(good, undefined, send)).status).toBe(503);
      expect((await postForDatabase(good, ' ', send)).status).toBe(503);
      expect(send).not.toHaveBeenCalled();
   });

   it('a bad request is not sent', async () => {
      const send = vi.fn();
      expect((await postForDatabase({ action: 'team_post' }, 'secret', send)).status).toBe(400);
      expect(send).not.toHaveBeenCalled();
   });

   it("passes on Telegram's reason, never the bot key", async () => {
      expect(await postForDatabase(good, 'secret', () => Promise.reject(new Error('Unauthorized')))).toEqual({
         status: 502,
         body: { ok: false, description: 'Unauthorized' }
      });
      const leak = 'error sending request for url (https://api.telegram.org/bot12345:AAbb-cc_DD/sendMessage)';
      const { body } = await postForDatabase(good, 'secret', () => Promise.reject(new Error(leak)));
      expect(body.description).not.toContain('AAbb');
      expect(withoutBotKey(leak)).toContain('/bot***/sendMessage');
   });
});
