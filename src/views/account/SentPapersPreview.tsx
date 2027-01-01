import { useSearchParams } from 'react-router-dom';

import type { SentPaper } from '@/lib/sentPapers';
import SentPapers from '@/views/account/SentPapers';

const NOW = Date.parse('2030-01-12T04:00:00Z');
const paper = (at: string, what: SentPaper['what'], more: Partial<SentPaper> = {}): SentPaper => ({
   at: `${at}T04:00:00Z`,
   door: 'form',
   what,
   days: [],
   files: 1,
   state: 'received',
   reason: null,
   why: null,
   to: null,
   ...more
});
const AGAIN = '/documents?again=1';
const MANY: SentPaper[] = [
   paper('2030-01-11', 'gcash', { door: 'messenger', files: 4, state: 'reading' }),
   paper('2030-01-10', 'payslip', { door: 'link', files: 2, days: [{ from: '2029-12-01', to: '2029-12-31' }] }),
   paper('2030-01-09', 'pdf', { door: 'link', state: 'not_opened', reason: 'password_protected', to: '/proof/preview' }),
   paper('2030-01-08', 'bank', {
      files: 6,
      days: [
         { from: '2029-11-01', to: '2029-11-20' },
         { from: '2029-11-28', to: '2029-12-03' }
      ]
   }),
   paper('2030-01-07', 'photo', { door: 'messenger', state: 'unused', reason: 'not_financial' }),
   paper('2030-01-06', 'bill', { door: 'home' }),
   paper('2030-01-05', 'history', { door: 'sign_up', files: 12 }),
   paper('2030-01-05', 'photo', { door: 'sign_up', state: 'unused' })
];
const SETS: Record<string, { papers: SentPaper[] | null; needed?: string }> = {
   many: { papers: MANY },
   needed: { papers: MANY, needed: 'preview' },
   again: { papers: [paper('2030-01-11', 'gcash', { door: 'page', state: 'again', reason: 'cut_off', to: AGAIN }), ...MANY.slice(1)] },
   long: { papers: [...MANY, ...MANY.map((p) => ({ ...p, at: p.at.replace('2030-01', '2028-12'), to: null }))] },
   empty: { papers: [] },
   failed: { papers: null }
};

/** Dev only: /account-papers-preview?set=many|needed|again|long|empty|failed. Everything is made up. */
export default function SentPapersPreview() {
   const [params] = useSearchParams();
   return <SentPapers preview={{ ...(SETS[params.get('set') ?? ''] ?? SETS.many), now: NOW }} />;
}
