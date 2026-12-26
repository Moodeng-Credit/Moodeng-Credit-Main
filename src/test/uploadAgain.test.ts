// Sending files without an account or at sign-up, on a weak line: a file that failed is tried once more, and "Send again"
// uploads only what is missing. Made-up links and files.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ upload: vi.fn(), rpc: vi.fn(), buckets: [] as string[] }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      storage: { from: (bucket: string) => (db.buckets.push(bucket), { upload: db.upload }) },
      rpc: db.rpc
   })
}));

const { sendThroughLink } = await import('@/lib/sendLink');
const { sendLinkScreenshots } = await import('@/lib/infoNeeded');
const { answerLinkQuestion } = await import('@/lib/paperQuestions');
const { uploadIntakeFiles } = await import('@/lib/intake/api');
const { uploadStatementFiles } = await import('@/lib/statement/api');
const { uploadLimitMs } = await import('@/lib/upload/keptUpload');

const TOKEN = 'a'.repeat(32);
const photo = (name: string) => new File([name], name, { type: 'image/png' });
const run = async <T>(work: Promise<T>) => {
   await vi.runAllTimersAsync();
   return work;
};
/** The uploads of this file fail so many times, everything else works. */
const failing = (bad: File, times: number) => {
   let left = times;
   db.upload.mockImplementation(async (_path: string, file: File) => {
      if (file !== bad || left <= 0) return { error: null };
      left -= 1;
      return { error: { message: 'Failed to fetch' } };
   });
};
const triesOf = (file: File) => db.upload.mock.calls.filter((c) => c[1] === file);

beforeEach(() => {
   vi.useFakeTimers();
   db.buckets.length = 0;
   db.upload.mockReset().mockResolvedValue({ error: null });
   db.rpc.mockReset().mockResolvedValue({ data: null, error: null });
});
afterEach(() => vi.useRealTimers());

describe('a line that never answers', () => {
   it('counts as failed after its time, so the screen is free again; the time grows with the file', async () => {
      db.upload.mockImplementation(() => new Promise(() => undefined));
      const file = photo('1.png');
      let answer: unknown = 'waiting';
      void uploadIntakeFiles(TOKEN, 'gcash', [file]).then((r) => (answer = r));
      await vi.advanceTimersByTimeAsync(uploadLimitMs(file.size) - 1000);
      expect(answer).toBe('waiting');
      await vi.runAllTimersAsync();
      expect(answer).toBeNull();
      expect(uploadLimitMs(10_000_000)).toBeGreaterThan(uploadLimitMs(1000) + 60_000);
      // 14 MB (the biggest file people sent in two weeks) on a slow phone, 20 KB a second.
      expect(uploadLimitMs(14_000_000)).toBeGreaterThan(14_000_000 / 20);
   });
   it('each file that is up is counted, once', async () => {
      const up = vi.fn();
      await run(uploadIntakeFiles(TOKEN, 'gcash', [photo('1.png'), photo('2.png'), photo('3.png')], up));
      expect(up).toHaveBeenCalledTimes(3);
   });
});

describe('the /send page', () => {
   const send = (files: File[]) => run(sendThroughLink('t', 'u1/link-t', files));
   it('one of five fails: the next tap sends that one and those after it, never the ones that are up', async () => {
      const files = [1, 2, 3, 4, 5].map((n) => photo(`${n}.png`));
      failing(files[2], 2);
      expect(await send(files)).toBe('failed');
      expect(db.rpc).not.toHaveBeenCalled();
      expect(await send(files)).toBe('ok');
      expect(files.map((f) => triesOf(f).length)).toEqual([1, 1, 3, 1, 1]);
      const sent = db.rpc.mock.calls[0][1].p_files as Array<{ name: string; path: string }>;
      expect(sent.map((f) => f.name)).toEqual(['1.png', '2.png', '3.png', '4.png', '5.png']);
      expect(sent.map((f) => f.path)).toEqual(files.map((f) => triesOf(f).at(-1)?.[0]));
   });
   it('sent: the same file sent later is a new send with its own upload', async () => {
      const files = [photo('1.png')];
      await send(files);
      await send(files);
      expect(triesOf(files[0])).toHaveLength(2);
   });
   it('no answer to the last step: we can’t tell if it was recorded, so the files go up fresh', async () => {
      const files = [photo('1.png')];
      db.rpc.mockResolvedValueOnce({ data: null, error: { code: '', message: 'TypeError: Failed to fetch' } });
      expect(await send(files)).toBe('failed');
      await send(files);
      expect(new Set(triesOf(files[0]).map((c) => c[0])).size).toBe(2);
   });
});

describe('screens that let go of the files: a file that failed is tried once more, the others are not sent again', () => {
   const ways: Array<[string, string, (files: File[]) => Promise<unknown>]> = [
      ['screenshots of a locked PDF', 'proof-requests', (f) => sendLinkScreenshots(TOKEN, f)],
      ['an answer on a proof link', 'proof-requests', (f) => answerLinkQuestion(TOKEN, 'q1', f)],
      ['a sign-up card', 'pre-screenings', (f) => uploadIntakeFiles(TOKEN, 'proof', f)],
      ['the statement step', 'income-docs', (f) => uploadStatementFiles({ context: 'loan_request', statementId: 'abcdefgh-1' }, f)]
   ];
   it.each(ways)('%s', async (_name, bucket, send) => {
      db.rpc.mockResolvedValue({ data: 0, error: null });
      const files = [photo('1.png'), photo('2.png'), photo('3.png')];
      failing(files[1], 1);
      expect(await run(send(files))).toBeTruthy();
      expect(files.map((f) => triesOf(f).length)).toEqual([1, 2, 1]);
      expect(new Set(db.buckets)).toEqual(new Set([bucket]));
      // The second try has its own path: the first may have landed with only its answer lost.
      expect(new Set(db.upload.mock.calls.map((c) => c[0])).size).toBe(4);
   });
   it.each(ways)('%s: still nothing after the second try = failed, and nothing is recorded', async (_name, _bucket, send) => {
      const files = [photo('1.png'), photo('2.png')];
      failing(files[1], 2);
      expect(await run(send(files))).toBeFalsy();
      expect(db.rpc).not.toHaveBeenCalled();
   });
});
