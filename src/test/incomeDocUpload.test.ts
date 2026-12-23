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

const { uploadIncomeDocuments } = await import('@/app/documents/incomeDocUpload');

const photo = (name: string) => new File(['x'], name, { type: 'image/png' });
const FILES = [photo('one.png'), photo('two.png'), photo('three.png')];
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

   it('no files, or signed out: nothing is submitted', async () => {
      expect(await send({}, [])).toEqual({ ok: false, error: 'failed' });
      db.userId = null;
      expect(await send()).toEqual({ ok: false, error: 'signin' });
      expect(db.rpc).not.toHaveBeenCalled();
   });
});
