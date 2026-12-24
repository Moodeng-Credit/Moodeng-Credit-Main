import { percent } from '@/app/admin/charts/peopleChartsModel';
import { peopleText, stageCounts, type StageKey, type StagePerson, STAGES } from '@/app/admin/usersDirectory/directoryStages';

// How many people are at each stage right now, from the Users page's own stage rules, so a bar always says the same as
// its chip. Someone can be at two stages (approved before, asking again), so the bars do not add up to everyone. Pure.

export interface StageBar {
   key: StageKey;
   label: string;
   count: number;
   danger: boolean;
}

/** One bar per stage in the order of the chips. "Everyone" is the total, not a stage. */
export function stageBars(users: readonly StagePerson[]): StageBar[] {
   const counts = stageCounts(users);
   return STAGES.filter((s) => s.key !== 'everyone').map((s) => ({
      key: s.key,
      label: s.label,
      count: counts[s.key],
      danger: s.tone === 'danger'
   }));
}

export function stagesTakeaway(users: readonly StagePerson[]): string {
   if (!users.length) return '';
   const bars = stageBars(users);
   const count = (key: StageKey) => bars.find((b) => b.key === key)?.count ?? 0;
   const [owe, late] = [count('owe'), count('overdue')];
   const everyone = `${peopleText(users.length)} in this list.`;
   if (!owe && !late) return `${everyone} Nobody owes money right now.`;
   return `${everyone} ${owe + late} ${owe + late === 1 ? 'owes' : 'owe'} money now, and ${late} of them ${late === 1 ? 'is' : 'are'} overdue (${percent(late, owe + late)}).`;
}
