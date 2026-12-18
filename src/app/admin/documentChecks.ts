// Admin → Requests, an opened request: every paper the loan form wants, next to the files they sent for it (George,
// 2026-12-18: "a clear dashboard of what they submitted, if it fits the necessary documents, the quality").
// Pure: the files come from filesModel.ts, the papers from requestPipeline.ts. Nothing here decides anything.
import type { RowPaper } from '@/app/admin/requestPipeline';
import { type FileGroup, isHelpFact, type SentItem } from '@/app/admin/user/files/filesModel';

/** The kind of file each paper on the loan form needs. */
const NEEDS: Record<string, FileGroup> = {
   papers_history: 'history',
   papers_pay_lands: 'history',
   papers_payslips: 'pay',
   papers_bill: 'bill',
   papers_electric: 'bill',
   papers_gscore: 'lending'
};
const BILLS = ['papers_bill', 'papers_electric'];
const KIND: Partial<Record<FileGroup, string>> = {
   history: 'a bank or wallet history',
   pay: 'a payslip or pay paper',
   bill: 'a bill',
   lending: 'a GScore screenshot'
};

/** yes = good · no = a problem · ask = nobody knows yet. */
export type Mark = 'yes' | 'no' | 'ask';
export type Check = { key: 'fits' | 'reads' | 'proves'; mark: Mark; words: string };

const first = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** What we know about one file: is it the right kind, can it be read, how much it proves. Pure. */
export function fileChecks(item: SentItem, paperId: string | null): Check[] {
   const out: Check[] = [];
   const need = paperId ? NEEDS[paperId] : undefined;
   if (item.read === 'reading') return [{ key: 'reads', mark: 'ask', words: 'Our AI is still reading it' }];
   if (need) {
      const unsure = !item.mark && (!item.label || item.read === 'not_read' || (item.why !== null && item.why !== 'differs'));
      if (item.read === 'failed' && !item.mark) out.push({ key: 'fits', mark: 'ask', words: `Open it to see if it is ${KIND[need]}` });
      else if (unsure) out.push({ key: 'fits', mark: 'ask', words: `Nobody checked that it is ${KIND[need]}` });
      // Sent through another row (a payslip sent as a work photo) but read as what this paper needs: right kind.
      else if (item.group === need && item.why === 'differs' && item.readGroup !== need && item.whyText)
         out.push({ key: 'fits', mark: 'no', words: item.whyText });
      else if (item.group === need) out.push({ key: 'fits', mark: 'yes', words: 'Right kind of document' });
      else
         out.push({
            key: 'fits',
            mark: 'no',
            words: `Wrong kind: read as ${/^(GCash|GScore|SSS|ID)/.test(item.name) ? item.name : first(item.name)}`
         });
   } else if (item.why === 'differs' && item.whyText) out.push({ key: 'fits', mark: 'no', words: item.whyText });
   out.push(
      item.read === 'read'
         ? { key: 'reads', mark: 'yes', words: 'Clear enough to read' }
         : item.read === 'failed'
           ? { key: 'reads', mark: 'no', words: 'Our AI could not read it' }
           : { key: 'reads', mark: 'ask', words: 'No AI has read it' }
   );
   if (item.help === 'strong') out.push({ key: 'proves', mark: 'yes', words: 'Strong proof of income' });
   else if (item.help === 'some') out.push({ key: 'proves', mark: 'yes', words: 'Some help as proof of income' });
   else if (item.help === 'little') out.push({ key: 'proves', mark: 'no', words: 'Weak proof of income' });
   else if (item.help === 'unusable' && item.read !== 'failed')
      out.push({ key: 'proves', mark: 'no', words: `Can’t be used as proof of income${item.helpWhy ? `: ${item.helpWhy}` : ''}` });
   return out;
}

/** What is on the file ("₱19,200 take-home pay"), without the proof words the checks above already say. Pure. */
export const onTheFile = (item: SentItem): string[] => item.facts.filter((f) => !isHelpFact(f));

export type PaperFiles = { paper: RowPaper; items: SentItem[] };
export type RequestDocuments = { papers: PaperFiles[]; others: SentItem[]; ok: number };

/**
 * Each file under one paper: the one it was sent for on the loan form, else the first paper that needs its kind. A file
 * no paper needs is in `others`. Newest first, as filesTheySent sorts them. Pure.
 */
export function requestDocuments(papers: readonly RowPaper[], items: readonly SentItem[]): RequestDocuments {
   const under = new Map<string, SentItem[]>(papers.map((p) => [p.id, []]));
   const others: SentItem[] = [];
   // “Where your pay arrives” wants one day in a history: it only gets a file sent for it, unless no other paper fits.
   const kin = (item: SentItem) => papers.filter((p) => NEEDS[p.id] === item.group);
   for (const item of items) {
      // A hospital bill and an electric bill never stand in for each other (app_private.paper_states).
      if (item.group === 'bill' && item.slot && BILLS.includes(item.slot) && !under.has(item.slot)) {
         others.push(item);
         continue;
      }
      const id = item.slot && under.has(item.slot) ? item.slot : (kin(item).find((p) => p.id !== 'papers_pay_lands') ?? kin(item)[0])?.id;
      if (id) under.get(id)?.push(item);
      else others.push(item);
   }
   return {
      papers: papers.map((paper) => ({ paper, items: under.get(paper.id) ?? [] })),
      others,
      ok: papers.filter((p) => p.tone === 'good').length
   };
}

/** They sent files of this kind, but none counts: "Not sent" over a list of files would be wrong. Pure. */
export const sentButNotCounted = (p: PaperFiles): boolean => p.paper.tone === 'bad' && p.items.length > 0;

/** "2 of 4 OK, 1 not sent, 1 still needed, 1 for us to check". Pure. */
export function papersSummary(files: readonly PaperFiles[]): string {
   const papers = files.map((f) => f.paper);
   const again = files.filter(sentButNotCounted).length;
   const n = (tone: RowPaper['tone']) => papers.filter((p) => p.tone === tone).length;
   return [
      `${n('good')} of ${papers.length} OK`,
      n('bad') > again ? `${n('bad') - again} not sent` : '',
      again ? `${again} still needed` : '',
      n('warn') ? `${n('warn')} they must fix` : '',
      n('wait') ? `${n('wait')} for us to check` : ''
   ]
      .filter(Boolean)
      .join(', ');
}
