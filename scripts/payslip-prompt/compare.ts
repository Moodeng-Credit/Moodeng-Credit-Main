// The income reader's prompt, before and after "also give the pay date and the bank" (2026-12-15), on the SAME files.
// The old one is the code at another git ref, loaded as it is, so everything around the prompt is compared too.
//
//   node scripts/payslip-prompt/samples.mjs /tmp/slips
//   deno run -A --no-lock --no-check --node-modules-dir=none scripts/payslip-prompt/compare.ts /tmp/slips --dry          (what would run; no AI call)
//   DEEPSEEK_API_KEY=… deno run -A --no-lock --no-check --node-modules-dir=none scripts/payslip-prompt/compare.ts /tmp/slips --runs 3
//
//   --old <ref>     the code to compare with (default 1bf48e835: staging just before this change)
//   --runs <n>      reads per file and prompt (default 3: the AI does not answer the same every time)
//   --definitions   with the income definitions at the end of both prompts, as live reads have them while the
//                   setting income_definitions is on
// A folder without expected.json works too (your own files): the two reads are printed side by side, nothing is judged.
// It only reads: the files go to the reader's AI (DeepSeek), as a real upload does. Nothing is saved anywhere, and it
// drops the Supabase keys from its own environment first, so the AI-cost log cannot write either.
import { extname, fromFileUrl, join, toFileUrl } from 'https://deno.land/std@0.224.0/path/mod.ts';

for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) Deno.env.delete(k);

const args = [...Deno.args];
const flag = (name: string, fallback: string) => {
   const i = args.indexOf(name);
   return i < 0 ? fallback : (args.splice(i, 2)[1] ?? fallback);
};
const ref = flag('--old', '1bf48e835');
const runs = Math.max(1, Number(flag('--runs', '3')) || 3);
const dry = args.includes('--dry');
const definitions = args.includes('--definitions');
const folder = args.find((a) => !a.startsWith('--'));
if (!folder) throw new Error('Say which folder of files to read.');
const key = Deno.env.get('DEEPSEEK_API_KEY') ?? '';
if (!dry && !key) throw new Error('DEEPSEEK_API_KEY is not set (or add --dry).');

const MIME: Record<string, string> = {
   '.png': 'image/png',
   '.jpg': 'image/jpeg',
   '.jpeg': 'image/jpeg',
   '.webp': 'image/webp',
   '.pdf': 'application/pdf'
};
const repo = fromFileUrl(new URL('../../', import.meta.url));

type Doc = {
   readable: boolean;
   doc_type: string;
   period_end: string | null;
   payslip: Record<string, unknown> | null;
   fields: Array<{ key: string; label: string; value: string }>;
   transactions: Array<{ amount: number }>;
};
type Code = {
   docs: {
      readerSystem: (extra?: string) => string;
      readIncomeDoc: (
         key: string,
         files: unknown[],
         opts: Record<string, unknown>
      ) => Promise<{ read: { problem: string | null }; doc: Doc | null }>;
      PAYSLIP_LIST_NOTE: string;
   };
   landing: { payDateOf: (d: Doc) => string | null; paidToOf: (d: Doc) => string | null };
};
const load = async (root: string): Promise<Code> => ({
   docs: await import(toFileUrl(join(root, 'supabase/functions/_shared/incomeDocs.ts')).href),
   landing: await import(toFileUrl(join(root, 'supabase/functions/_shared/payLanding.ts')).href)
});

const tmp = await Deno.makeTempDir({ prefix: 'old-reader-' });
const taken = await new Deno.Command('sh', {
   args: ['-c', 'git -C "$1" archive -o "$3/old.tar" "$2" supabase/functions && tar -x -f "$3/old.tar" -C "$3"', 'sh', repo, ref, tmp]
}).output();
if (!taken.success) throw new Error(`Could not take ${ref} out of git: ${new TextDecoder().decode(taken.stderr)}`);

try {
   const code = { old: await load(tmp), new: await load(repo) };
   const [before, after] = [code.old.docs.readerSystem(), code.new.docs.readerSystem()];
   if (before === after) throw new Error(`The prompt at ${ref} is the same as here: name an older commit with --old.`);
   // The part that differs (one stretch per line).
   const [a, b] = [before.split('\n'), after.split('\n')];
   console.log(`Old prompt: ${ref} (${before.length} characters). New prompt: this folder (${after.length}).`);
   for (const line of b.filter((x) => !a.includes(x))) console.log(`\nNEW LINE\n${line}`);
   for (const line of a.filter((x) => !b.includes(x))) console.log(`\nOLD LINE\n${line}`);

   const files = [...Deno.readDirSync(folder)]
      .filter((f) => f.isFile && MIME[extname(f.name).toLowerCase()])
      .map((f) => f.name)
      .sort();
   const expected: Record<string, Record<string, unknown>> = await Deno.readTextFile(join(folder, 'expected.json')).then(
      JSON.parse,
      () => ({})
   );
   console.log(`\n${files.length} files, ${runs} reads each with both prompts = ${files.length * runs * 2} AI reads.`);
   if (dry) {
      for (const f of files) console.log(`  ${f}${expected[f] ? '' : ' (nothing to check it against)'}`);
   } else {
      const facts = (c: Code, out: Awaited<ReturnType<Code['docs']['readIncomeDoc']>>): Record<string, unknown> => {
         const d = out.doc;
         if (!d) return { failed: out.read.problem };
         const p = d.payslip ?? {};
         return {
            readable: d.readable,
            doc_type: d.doc_type,
            employer: p.employer ?? null,
            gross_pay: p.gross_pay ?? null,
            total_deductions: p.total_deductions ?? null,
            net_pay: p.net_pay ?? null,
            sections: ((p.deduction_sections as Array<{ amount: number }> | undefined) ?? []).filter((x) => x.amount > 0).length,
            period_end: d.period_end,
            transactions: d.transactions.length,
            money_in: d.transactions.reduce((s, t) => s + Math.max(0, t.amount), 0),
            // As the papers rule uses them: the reader's own answer, else its list of other facts (the old way).
            pay_date: c.landing.payDateOf(d),
            paid_to: c.landing.paidToOf(d),
            // Do the two still come in the list of other facts? Code not deployed yet looks there only.
            in_fields: [c.landing.payDateOf({ ...d, payslip: null }), c.landing.paidToOf({ ...d, payslip: null })]
               .map((x) => (x ? 'yes' : 'no'))
               .join('/')
         };
      };
      const same = (want: unknown, got: unknown) =>
         typeof want === 'string' && !/^\d{4}-/.test(want)
            ? String(got ?? '')
                 .toLowerCase()
                 .replace(/[^a-z0-9 ]/g, '')
                 .includes(want)
            : typeof want === 'number'
              ? Math.abs(Number(got ?? NaN) - want) < 0.01
              : (got ?? null) === want;
      const score: Record<string, Record<'old' | 'new', number>> = {};
      const total: Record<string, number> = {};
      const worse: string[] = [];
      for (const f of files) {
         const bytes = await Deno.readFile(join(folder, f));
         const got: Record<'old' | 'new', Array<Record<string, unknown>>> = { old: [], new: [] };
         for (let i = 0; i < runs; i += 1)
            for (const side of ['old', 'new'] as const) {
               const c = code[side];
               // As /documents reads a payslip: the payslip list and the deduction lines on.
               const out = await c.docs.readIncomeDoc(
                  key,
                  [{ name: f, mime: MIME[extname(f).toLowerCase()], bytes: new Uint8Array(bytes) }],
                  {
                     note: c.docs.PAYSLIP_LIST_NOTE,
                     scan: true,
                     ...(definitions ? { definitions: true } : {})
                  }
               );
               got[side].push(facts(c, out));
            }
         console.log(`\n${f}`);
         const want = expected[f];
         for (const k of [...new Set([...got.old, ...got.new].flatMap(Object.keys))]) {
            const show = (side: 'old' | 'new') => got[side].map((g) => String(g[k] ?? '-')).join(' | ');
            const judged = want && k in want;
            const right = (side: 'old' | 'new') => got[side].filter((g) => !('failed' in g) && same(want[k], g[k])).length;
            if (judged) {
               score[k] ??= { old: 0, new: 0 };
               total[k] = (total[k] ?? 0) + runs;
               score[k].old += right('old');
               score[k].new += right('new');
               if (right('new') < right('old'))
                  worse.push(`${f}: ${k} right ${right('old')} of ${runs} before, ${right('new')} of ${runs} now`);
            }
            console.log(`  ${k.padEnd(17)} old ${show('old')}   new ${show('new')}${judged ? `   printed: ${want[k] ?? 'nothing'}` : ''}`);
         }
      }
      if (Object.keys(score).length) {
         console.log('\nRight answers        old      new');
         for (const [k, s] of Object.entries(score))
            console.log(`  ${k.padEnd(17)} ${`${s.old}/${total[k]}`.padEnd(8)} ${s.new}/${total[k]}`);
         console.log(worse.length ? `\nWORSE THAN BEFORE:\n  ${worse.join('\n  ')}` : '\nNothing was read worse than before.');
      }
   }
} finally {
   await Deno.remove(tmp, { recursive: true });
}
