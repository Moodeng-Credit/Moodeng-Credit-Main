import type { BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import { atHome, type FamilyQuestion, monthFor, namedFamilyMonth } from '@/app/admin/scorecard/familyView';
import { basicsNote, helperText, type HouseholdBudget, householdMoney as peso, unbroken } from '@/app/admin/scorecard/householdBudget';
import type { MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { Stat, StatGrid, StatGroup, TileBox } from '@/app/admin/scorecard/StatTiles';
import { type FamilyWho, HELPERS } from '@/lib/familyPeople';
import type { WhoAnswer } from '@/lib/moneyGoes/whoIsThis';

// Opened under the evidence card's "Family" row: what family costs each month, who is at home, who lives somewhere else and
// what they get, and at most two things to ask. One figure a box. From familyView.ts; display only.

const NAME: Record<FamilyWho, string> = { kids: 'Kids', partner: 'Partner', parents: 'Parents', others: 'Other family' };
const ART: Record<FamilyWho, BentoIconName> = { kids: 'fam-kids', partner: 'fam-partner', parents: 'fam-parents', others: 'fam-others' };

export function FamilyBlock({
   household: h,
   questions,
   goes,
   said
}: {
   household: HouseholdBudget;
   questions: readonly FamilyQuestion[];
   goes: MoneyGoes | null | undefined;
   said?: ReadonlyMap<string, WhoAnswer>;
}) {
   const f = h.family;
   if (!f) return null;
   const { helper, school, away } = f.people;
   const home = atHome(h);
   const named = namedFamilyMonth(goes, said);
   const pays = helperText(f.people);
   const schoolNote =
      !school || school.php === 0 ? 'no school costs' : school.php === null ? 'school: not sure' : `school ${peso(school.php)}`;
   // Somebody who helps and is not counted at home (parents who own the house).
   const helperElsewhere = helper && HELPERS.includes(helper.who) && f.people.home[helper.who] === 0;
   return (
      <div className="space-y-2" data-testid="family-block">
         <StatGrid>
            <Stat art="family" big label="For family each month" name="family-month" note={monthFor(h)} tone="nori" wide>
               {f.unsure && f.sentPhp + f.schoolPhp === 0 ? '?' : peso(f.sentPhp + f.schoolPhp)}
            </Stat>
         </StatGrid>
         <StatGroup name="home" title="At home">
            <StatGrid>
               {home.map(({ who, n }) => (
                  <Stat
                     art={ART[who]}
                     key={who}
                     label={NAME[who]}
                     name={`home-${who}`}
                     note={
                        who === 'kids' ? schoolNote : who === helper?.who ? (pays?.replace(/^.*? pays? /, 'pays ') ?? undefined) : undefined
                     }
                     wide={home.length % 2 === 1 && who === home[home.length - 1].who}
                  >
                     {String(n)}
                  </Stat>
               ))}
               {home.length === 0 ? (
                  <Stat art="people" label="Who is there" wide words>
                     Just them
                  </Stat>
               ) : null}
               {helperElsewhere ? (
                  <Stat art="handshake" label="Who helps" wide words>
                     {pays ?? ''}
                  </Stat>
               ) : null}
               {h.needsPhp != null && h.needsHighPhp != null ? (
                  <Stat
                     art="home"
                     label={h.people === 1 ? 'Basics for one person' : `Basics for ${h.people} people`}
                     name="basics"
                     note={basicsNote(h)}
                     wide
                  >
                     {unbroken(`${peso(h.needsPhp)} to ${peso(h.needsHighPhp)}`)}
                  </Stat>
               ) : null}
            </StatGrid>
         </StatGroup>
         {away.length || named != null ? (
            <StatGroup name="away" title="Somewhere else">
               <StatGrid>
                  {away.map((x, i) => (
                     <Stat
                        art={ART[x.who]}
                        key={x.who}
                        label={x.who === 'partner' ? NAME.partner : `${NAME[x.who]}, ${x.n}`}
                        name={`away-${x.who}`}
                        note={x.php === null ? 'not sure how much' : 'a month, they say'}
                        tone={x.php === null ? 'white' : 'rice'}
                        wide={named == null && away.length % 2 === 1 && i === away.length - 1}
                     >
                        {x.php === null ? '?' : peso(x.php)}
                     </Stat>
                  ))}
                  {named != null ? (
                     <Stat
                        art="history"
                        label="In their history"
                        name="named"
                        note="a month to people they named as family"
                        tone="white"
                        wide={away.length % 2 === 0}
                     >
                        {peso(named)}
                     </Stat>
                  ) : null}
               </StatGrid>
            </StatGroup>
         ) : null}
         {questions.length ? (
            <TileBox art="ask" name="family-ask" title="To ask" tone="butter">
               <div className="space-y-2">
                  {questions.map((q) => (
                     <p data-question={q.key} key={q.key}>
                        <span className="font-bold">{q.say}</span> Ask: “{q.ask}”
                     </p>
                  ))}
               </div>
            </TileBox>
         ) : null}
      </div>
   );
}
