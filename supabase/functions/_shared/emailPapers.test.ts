import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { addressOf, cardPath, type EmailPapersDeps, fileLine, kindFrom, type Mail, type PaperKind, type Pickup, processEmailPapers, safeName, senderProven, sniffFile } from './emailPapers.ts';

const USER = '11111111-1111-4111-8111-111111111111';
const JOB = 'abcdef12-1111-4111-8111-111111111111';
const pdf = (extra = '') => new TextEncoder().encode(`%PDF-1.4\n${extra}`);
const jpg = (size = 20_000) => {
   const b = new Uint8Array(size);
   b.set([0xff, 0xd8, 0xff]);
   return b;
};

type Log = { cards: Array<[string, string]>; proofs: Array<{ items: string[]; files: string[] }>; saves: Array<Record<string, unknown>>; told: string[] };
const setup = (files: Array<{ name: string; bytes: Uint8Array; kind: PaperKind | null; size?: number }>, over: Partial<EmailPapersDeps> & { job?: Partial<Pickup>; mail_?: Partial<Mail> } = {}) => {
   const log: Log = { cards: [], proofs: [], saves: [], told: [] };
   const { job, mail_, ...deps } = over;
   const all: EmailPapersDeps = {
      claim: () => Promise.resolve({ id: JOB, email_id: 'e1', user_id: USER, tries: 1, give_up: false, result: [], ...job }),
      mail: () => Promise.resolve({ from: 'jane@example.com', proven: true, auth: null, files: files.map((f, i) => ({ name: f.name, size: f.size ?? f.bytes.length, url: String(i) })), ...mail_ }),
      owner: () => Promise.resolve(USER),
      download: (f) => Promise.resolve(files[Number(f.url)].bytes),
      sort: ({ bytes }) => Promise.resolve(files.find((f) => f.bytes === bytes)!.kind),
      card: (_u, card, path) => {
         log.cards.push([card, path]);
         return Promise.resolve({ ok: true, readable: true, reason: 'read' });
      },
      proof: (_id, _u, items, fs) => {
         log.proofs.push({ items: items.map((i) => i.id), files: fs.map((f) => `${f.item}:${f.name}`) });
         return Promise.resolve();
      },
      save: (_id, patch) => {
         log.saves.push(structuredClone(patch));
         return Promise.resolve();
      },
      tell: (_u, text) => {
         log.told.push(text('Jane'));
         return Promise.resolve();
      },
      ...deps
   };
   return { deps: all, log, last: () => log.saves.filter((s) => s.status).at(-1) };
};

Deno.test('a statement and an electric bill: the bill takes the form’s read, the history a proof link', async () => {
   const t = setup([
      { name: 'statement.pdf', bytes: pdf(), kind: 'history' },
      { name: 'Meralco bill.jpg', bytes: jpg(), kind: 'electric_bill' }
   ]);
   const r = await processEmailPapers(t.deps, JOB);
   assertEquals(r.status, 'done');
   assertEquals(t.log.cards, [['bill', `${USER}/evidence/bill-elec-mail-abcdef12-2.jpg`]]);
   assertEquals(t.log.proofs, [{ items: ['papers_history'], files: ['papers_history:statement.pdf'] }]);
   assertEquals(t.last()?.status, 'done');
   assert(t.log.told[0].includes('✅ Electric bill: read and on their account'));
});

Deno.test('only proof link papers: its own post is enough', async () => {
   const t = setup([{ name: 'a.pdf', bytes: pdf(), kind: 'payslip' }]);
   await processEmailPapers(t.deps, JOB);
   assertEquals(t.log.told, []);
});

Deno.test('a sender we cannot prove, or an address no longer theirs: nothing is downloaded or added, the team is told', async () => {
   for (const over of [{ mail_: { proven: false } }, { owner: () => Promise.resolve(null) }, { owner: () => Promise.resolve('someone-else') }]) {
      let downloads = 0;
      const t = setup([{ name: 'a.pdf', bytes: pdf(), kind: 'history' }], { ...over, download: () => (downloads++, Promise.resolve(pdf())) });
      const r = await processEmailPapers(t.deps, JOB);
      assertEquals([r.status, downloads, t.log.proofs.length, t.log.cards.length], ['not_proven', 0, 0, 0]);
      assert(t.log.told[0].includes('Nothing was added'));
   }
});

Deno.test('logos, other files and too many or too big files are left out and named', async () => {
   const t = setup([
      { name: 'logo.png', bytes: jpg(900), kind: 'history' },
      { name: 'x.docx', bytes: new TextEncoder().encode('PK..'), kind: 'history' },
      { name: 'huge.pdf', bytes: pdf(), kind: 'history', size: 11 * 1024 * 1024 },
      { name: 'selfie.jpg', bytes: jpg(), kind: 'not_a_paper' }
   ]);
   const r = await processEmailPapers(t.deps, JOB);
   assertEquals(r.status, 'nothing');
   assertEquals(r.files?.map((f) => f.at), ['skipped', 'skipped', 'skipped', 'skipped']);
   assertEquals(t.log.proofs.length, 0);
   assertEquals(t.log.told.length, 1);
   const many = setup(Array.from({ length: 12 }, (_, i) => ({ name: `${i}.pdf`, bytes: pdf(String(i)), kind: 'history' as const })));
   const m = await processEmailPapers(many.deps, JOB);
   assertEquals(m.files?.filter((f) => f.at === 'skipped').length, 2);
});

Deno.test('only a logo in their signature: no post to the team', async () => {
   const t = setup([{ name: 'logo.png', bytes: jpg(900), kind: 'history' }]);
   assertEquals((await processEmailPapers(t.deps, JOB)).status, 'nothing');
   assertEquals(t.log.told, []);
});

Deno.test('a locked PDF is never shown to the sorter and goes in unsorted', async () => {
   let asked = 0;
   const locked = pdf('trailer << /Encrypt 5 0 R >>');
   const t = setup([{ name: 'locked.pdf', bytes: locked, kind: 'history' }], { sort: () => (asked++, Promise.resolve('history')) });
   await processEmailPapers(t.deps, JOB);
   assertEquals([asked, t.log.proofs[0].files], [0, ['email_other:locked.pdf']]);
});

Deno.test('the AI is down: tried again later, and on the last try the papers still go in', async () => {
   const f = [{ name: 'a.pdf', bytes: pdf(), kind: null }];
   const first = setup(f);
   assertEquals((await processEmailPapers(first.deps, JOB)).status, 'retry');
   assertEquals([first.log.proofs.length, first.last()], [0, undefined]);
   const last = setup(f, { job: { tries: 3 } });
   assertEquals((await processEmailPapers(last.deps, JOB)).status, 'done');
   assertEquals(last.log.proofs[0].files, ['email_other:a.pdf']);
});

Deno.test('a second try repeats nothing that is done, and three tries end with a word to the team', async () => {
   const t = setup(
      [
         { name: 'bill.jpg', bytes: jpg(), kind: 'electric_bill' },
         { name: 'a.pdf', bytes: pdf(), kind: 'history' }
      ],
      { job: { tries: 2, result: [{ n: 1, name: 'bill.jpg', kind: 'electric_bill', at: 'card' }] } }
   );
   await processEmailPapers(t.deps, JOB);
   assertEquals([t.log.cards.length, t.log.proofs.length], [0, 1]);
   const over = setup([], { job: { give_up: true } });
   assertEquals((await processEmailPapers(over.deps, JOB)).status, 'failed');
   assert(over.log.told[0].includes('by hand'));
   const taken = setup([], { claim: () => Promise.resolve(null) });
   assertEquals((await processEmailPapers(taken.deps, JOB)).status, 'not_now');
});

Deno.test('a bill that did not read says so; a GScore as a PDF goes to a person', async () => {
   const t = setup([{ name: 'b.jpg', bytes: jpg(), kind: 'electric_bill' }], { card: () => Promise.resolve({ ok: true, readable: false, reason: 'unreadable' }) });
   await processEmailPapers(t.deps, JOB);
   assert(t.log.told[0].includes('⚠️ Electric bill: the AI could not read it'));
   const g = setup([{ name: 'g.pdf', bytes: pdf(), kind: 'gscore' }]);
   await processEmailPapers(g.deps, JOB);
   assertEquals([g.log.cards.length, g.log.proofs[0].files], [0, ['email_other:g.pdf']]);
});

Deno.test('pure parts', () => {
   assertEquals([{ dmarc: 'pass' }, { dmarc: 'PASS' }].map(senderProven), [true, true]);
   assertEquals([null, undefined, 'pass', {}, { spf: 'pass', dkim: 'pass' }, { dmarc: 'fail' }, { dmarc: 'gray' }, { dmarc: 'unknown' }].map(senderProven), Array(8).fill(false));
   assertEquals(addressOf('"A <b@evil.com>" <Jane@Example.com>'), 'jane@example.com');
   assertEquals(addressOf(['jane@example.com']), 'jane@example.com');
   assertEquals([kindFrom({ kind: 'history', sure: true }), kindFrom({ kind: 'history', sure: false }), kindFrom({ kind: 'approve', sure: true }), kindFrom(null)], ['history', 'other_paper', 'other_paper', 'other_paper']);
   assertEquals(safeName('../../é Bank (Nov).PDF', 'pdf'), 'e-bank-nov.pdf');
   assertEquals(safeName('', 'jpg'), 'file.jpg');
   assertEquals(sniffFile(new TextEncoder().encode('<html>')), null);
   assertEquals(sniffFile(new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic')]))?.ext, 'heic');
   assertEquals(cardPath(USER, 'gscore', JOB, { n: 3, type: { mime: 'image/png', ext: 'png' } }), `${USER}/evidence/gscore-mail-abcdef12-3.png`);
   assert(fileLine({ n: 1, name: 'a', kind: null, at: 'skipped', why: 'Over 10 MB.' }).includes('not added'));
});
