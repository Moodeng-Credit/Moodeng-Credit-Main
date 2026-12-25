import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A send is all or nothing: a photo that didn't upload was skipped, the rest went in, and they were told it was sent.
const db = vi.hoisted(() => ({ userId: 'u1' as string | null, upload: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: { getUser: async () => ({ data: { user: db.userId ? { id: db.userId } : null } }) },
      storage: { from: () => ({ upload: db.upload }) },
      rpc: db.rpc
   })
}));

const { ACCEPT, ACCEPTED, uploadIncomeDocuments } = await import('@/app/documents/incomeDocUpload');

const photo = (name: string) => new File(['x'], name, { type: 'image/png' });
// New files for every test: one that is up already is not sent again.
let FILES: File[] = [];
const send = async (options: Parameters<typeof uploadIncomeDocuments>[1] = {}, files = FILES) => {
   const result = uploadIncomeDocuments(files, options);
   await vi.runAllTimersAsync();
   return result;
};
const triesFor = (name: string) => db.upload.mock.calls.filter(([path]) => String(path).endsWith(name));

/** Uploads of `name` fail this many times, everything else works. */
const failing = (name: string, times: number, how: 'error' | 'throw' = 'error') => {
   let left = times;
   db.upload.mockImplementation(async (path: string) => {
      if (!path.endsWith(name) || left <= 0) return { error: null };
      left -= 1;
      if (how === 'throw') throw new TypeError('Failed to fetch');
      return { error: { message: 'Failed to fetch' } };
   });
};

beforeEach(() => {
   vi.useFakeTimers();
   FILES = [photo('one.png'), photo('two.png'), photo('three.png')];
   db.userId = 'u1';
   db.upload.mockReset().mockResolvedValue({ error: null });
   db.rpc.mockReset().mockResolvedValue({ data: 'doc-1', error: null });
});
afterEach(() => vi.useRealTimers());

describe('uploadIncomeDocuments', () => {
   it('one of three files fails twice: nothing is submitted', async () => {
      failing('two.png', 2);
      expect(await send()).toEqual({ ok: false, error: 'failed' });
      expect(triesFor('two.png')).toHaveLength(2);
      expect(db.rpc).not.toHaveBeenCalled();
   });

   it('fails once then works: submitted with all three, in order', async () => {
      failing('two.png', 1);
      const onFileDone = vi.fn();
      expect(await send({ onFileDone })).toEqual({ ok: true, count: 3, id: 'doc-1' });
      expect(db.rpc).toHaveBeenCalledTimes(1);
      const [name, args] = db.rpc.mock.calls[0];
      expect(name).toBe('submit_income_document');
      expect(args.p_files.map((f: { name: string }) => f.name)).toEqual(['one.png', 'two.png', 'three.png']);
      expect(onFileDone).toHaveBeenCalledTimes(3);
      // The second try has its own path: the first may have landed with only its answer lost.
      const [first, second] = triesFor('two.png').map(([path]) => path);
      expect(second).not.toBe(first);
      expect(args.p_files[1].path).toBe(second);
   });

   it('an upload that throws counts as a failed try, never an error out of the send', async () => {
      failing('three.png', 2, 'throw');
      expect(await send()).toEqual({ ok: false, error: 'failed' });
      expect(db.rpc).not.toHaveBeenCalled();
   });

   it('a paper from the loan form follows the same rule', async () => {
      failing('one.png', 2);
      expect(await send({ paper: 'papers_payslip' })).toEqual({ ok: false, error: 'failed' });
      expect(db.rpc).not.toHaveBeenCalled();
      failing('one.png', 1);
      expect(await send({ paper: 'papers_payslip' })).toEqual({ ok: true, count: 3, id: 'doc-1' });
      expect(db.rpc.mock.calls[0][0]).toBe('submit_my_paper');
   });

   it('a history of 23 files: all uploaded first, then 10 + 10 + 3, in order', async () => {
      const many = Array.from({ length: 23 }, (_, i) => photo(`${i}.png`));
      db.rpc.mockImplementation(async () => {
         expect(db.upload).toHaveBeenCalledTimes(23);
         return { data: `doc-${db.rpc.mock.calls.length}`, error: null };
      });
      expect(await send({ paper: 'papers_history' }, many)).toEqual({ ok: true, count: 23, id: 'doc-3' });
      expect(db.rpc.mock.calls.map(([, a]) => a.p_files.length)).toEqual([10, 10, 3]);
      expect(db.rpc.mock.calls.flatMap(([, a]) => a.p_files.map((f: { name: string }) => f.name))).toEqual(many.map((f) => f.name));
   });

   it('the second send fails: says how many went in, so only the rest is sent again', async () => {
      const many = Array.from({ length: 12 }, (_, i) => photo(`${i}.png`));
      db.rpc
         .mockResolvedValueOnce({ data: 'doc-1', error: null })
         .mockResolvedValueOnce({ data: null, error: { message: 'too many sends today' } });
      expect(await send({ paper: 'papers_history' }, many)).toEqual({ ok: false, error: 'too_many', sent: 10 });
   });

   it('all fine: one upload each, no waiting', async () => {
      expect(await send()).toEqual({ ok: true, count: 3, id: 'doc-1' });
      expect(db.upload).toHaveBeenCalledTimes(3);
   });

   it('sending again after a failure uploads only what is missing, and the send still has every file, in order', async () => {
      const files = ['a.png', 'b.png', 'c.png'].map(photo);
      failing('b.png', 2);
      expect(await send({}, files)).toEqual({ ok: false, error: 'failed' });
      const first = triesFor('a.png')[0][0];
      db.upload.mockClear();
      const onFileDone = vi.fn();
      expect(await send({ onFileDone }, files)).toEqual({ ok: true, count: 3, id: 'doc-1' });
      expect(db.upload).toHaveBeenCalledTimes(2);
      expect(triesFor('a.png')).toHaveLength(0);
      expect(onFileDone).toHaveBeenCalledTimes(3);
      const sent = db.rpc.mock.calls[0][1].p_files as Array<{ name: string; path: string }>;
      expect(sent.map((f) => f.name)).toEqual(['a.png', 'b.png', 'c.png']);
      expect(sent[0].path).toBe(first);
      expect(new Set(sent.map((f) => f.path)).size).toBe(3);
   });

   it('the file goes up exactly as they picked it', async () => {
      const files = [photo('same.png')];
      await send({}, files);
      expect(db.upload.mock.calls[0][1]).toBe(files[0]);
      expect(db.upload.mock.calls[0][2]).toEqual({ contentType: 'image/png', upsert: false });
   });

   it('the database said no: the files stay up. No answer, or a file it could not find: they go up fresh', async () => {
      const tries = async (error: { code: string; message: string }) => {
         const files = [photo('x.png')];
         db.rpc.mockResolvedValueOnce({ data: null, error });
         await send({}, files);
         db.upload.mockClear();
         await send({}, files);
         return db.upload.mock.calls.length;
      };
      expect(await tries({ code: 'P0001', message: 'too many sends today' })).toBe(0);
      expect(await tries({ code: '', message: 'TypeError: Failed to fetch' })).toBe(1);
      expect(await tries({ code: 'P0001', message: 'file not found' })).toBe(1);
      expect(await tries({ code: 'PGRST301', message: 'JWT expired' })).toBe(0);
      // The connection to the database broke on the way: it may have been recorded.
      expect(await tries({ code: 'PGRST001', message: 'Database client error' })).toBe(1);
      expect(await tries({ code: '08006', message: 'connection failure' })).toBe(1);
   });

   it('a second batch that was refused does not go up again; the first batch is not kept', async () => {
      const many = Array.from({ length: 12 }, (_, i) => photo(`${i}.png`));
      db.rpc
         .mockResolvedValueOnce({ data: 'doc-1', error: null })
         .mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'too many sends today' } });
      await send({ paper: 'papers_history' }, many);
      db.upload.mockClear();
      expect(await send({ paper: 'papers_history' }, many.slice(10))).toEqual({ ok: true, count: 2, id: 'doc-1' });
      expect(db.upload).not.toHaveBeenCalled();
      await send({ paper: 'papers_history' }, many.slice(0, 1));
      expect(db.upload).toHaveBeenCalledTimes(1);
   });

   it('another account on the same phone never gets the first one’s file', async () => {
      const files = [photo('mine.png'), photo('late.png')];
      failing('late.png', 2);
      await send({}, files);
      db.userId = 'u2';
      expect(await send({}, files)).toMatchObject({ ok: true });
      expect(db.rpc.mock.calls[0][1].p_files.every((f: { path: string }) => f.path.startsWith('u2/'))).toBe(true);
   });

   it('no files, or signed out: nothing is submitted', async () => {
      expect(await send({}, [])).toEqual({ ok: false, error: 'failed' });
      db.userId = null;
      expect(await send()).toEqual({ ok: false, error: 'signin' });
      expect(db.rpc).not.toHaveBeenCalled();
   });
});

describe('the papers picker', () => {
   it('asks only for what the paper reader opens, so an iPhone hands its HEIC photo over as a JPEG', () => {
      expect(ACCEPT.split(',')).toEqual(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
   });
   it('a HEIC that is picked anyway is taken as before: the check says which photo to send', () => {
      for (const type of [...ACCEPT.split(','), 'image/heic', 'image/heif']) expect(ACCEPTED.has(type)).toBe(true);
      expect(ACCEPTED.has('image/gif')).toBe(false);
   });
});
