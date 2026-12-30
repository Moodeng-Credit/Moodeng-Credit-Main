import RecruitingSection from '@/app/admin/RecruitingSection';
import type { AdminRecruitBoard } from '@/lib/recruitBoard';

/** /recruit-team-preview (dev only): the team's side with made-up people. ?empty = nobody is set up yet. */
const SAMPLE: AdminRecruitBoard = {
   recruiters: [{ name: 'Hana', username: 'sample', cap: 10, access: 'ok', signed: true }],
   has_contract: true,
   has_texts: true,
   warnings: [{ platform: 'facebook', by: 'Hana', at: '2026-12-28T05:00:00Z' }],
   people: [
      {
         id: '1',
         ref: 'sample1',
         name: 'Tipid Kitchen',
         platform: 'instagram',
         link: 'https://www.instagram.com/sample_tipid',
         followers: '1k_10k',
         why: 'Cheap meals until payday',
         stage: 'handed_over',
         by: 'Hana',
         member: true,
         app_number: null
      },
      {
         id: '2',
         ref: 'sample2',
         name: 'Budget Nanay',
         platform: 'facebook',
         link: 'https://www.facebook.com/sample.budget',
         followers: '10k_50k',
         why: 'Answers every comment, no loan apps',
         stage: 'applied',
         by: 'Hana',
         member: false,
         app_number: 'CR-1042'
      },
      {
         id: '3',
         ref: 'sample3',
         name: 'Ipon with Tess',
         platform: 'youtube',
         link: 'https://www.youtube.com/@sample-ipon',
         followers: '10k_50k',
         why: 'Weekly budgeting videos',
         stage: 'replied',
         by: 'Hana',
         member: false,
         app_number: null
      }
   ],
   counts: { added: 41, wrote: 36, replied: 9, handed_over: 4, asked_to_stop: 2, approved: 1, active: 0 }
};

export default function TeamPreview() {
   const empty = new URLSearchParams(window.location.search).has('empty');
   return (
      <div className="bento-shell min-h-screen p-4">
         <RecruitingSection sample={empty ? { ...SAMPLE, recruiters: [], people: [], warnings: [] } : SAMPLE} />
      </div>
   );
}
