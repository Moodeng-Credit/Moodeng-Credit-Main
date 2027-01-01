import { type ReactNode, useEffect, useState } from 'react';

import { Loader2, Minus } from 'lucide-react';
import posthog from 'posthog-js';

import { chipClass } from '@/components/aboutYou/familyParts';
import { FAMILY_PEOPLE_COPY, type FamilyPeopleCopy } from '@/components/aboutYou/familyPeopleCopy';
import FamilyStage from '@/components/aboutYou/FamilyStage';
import { chip, ChipText, ChoiceChips, Label, Peso, withCommas } from '@/components/aboutYou/moneyParts';

import { useLocalization } from '@/i18n/LocalizationProvider';
import {
   FAMILY_MAX,
   FAMILY_PEOPLE_OFF,
   FAMILY_WHO,
   type FamilyHelper,
   type FamilyPeople,
   type FamilyPeopleState,
   familyPeopleState,
   type FamilyWho,
   HELPER_SHARES,
   HELPERS,
   type HelperShare,
   saveFamilyPeople
} from '@/lib/familyPeople';
import { ANSWER_ICONS, answerIconSrc, type IncomeIcon } from '@/lib/intake/icons';
import { MAX_PESOS } from '@/lib/pesos';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

const track = (action: 'shown' | 'answered' | 'save_failed', extra?: Record<string, unknown>) => {
   try {
      posthog.capture('family_people_step', { action, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/** Should "Your family" show for this signed-in borrower (switch family_people, off by default)? null = not known yet. */
export function useFamilyPeople(enabled: boolean): FamilyPeopleState & { ready: boolean; done: (saved: FamilyPeople | null) => void } {
   const [state, setState] = useState<FamilyPeopleState | null>(null);
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void familyPeopleState().then((s) => {
         if (live) setState(s);
      });
      return () => {
         live = false;
      };
   }, [enabled]);
   return {
      ...((enabled && state) || FAMILY_PEOPLE_OFF),
      ready: !enabled || state !== null,
      done: (saved) => setState((s) => (s ? { ...s, show: false, saved: saved ?? s.saved } : s))
   };
}

const PICTURE: Record<FamilyWho, IncomeIcon> = { kids: 'children', partner: 'partner', parents: 'parents', others: 'relatives' };

type Counts = Record<FamilyWho, number>;
const NOBODY: Counts = { kids: 0, partner: 0, parents: 0, others: 0 };
const some = (c: Counts) => FAMILY_WHO.some((w) => c[w] > 0);

/** An amount on its way: one of ours, their own, or "not sure". null = not picked yet. */
export type AmountPick = { kind: 'chip'; php: number } | { kind: 'other'; text: string } | { kind: 'unsure' } | null;
const SCHOOL_CHIPS = [0, 500, 1000, 2000, 3000];
const AWAY_CHIPS = [500, 1000, 2000, 3000, 5000];
/** From here we ask once if it is really every month. It never stops them. */
const BIG_PHP = 30_000;
/** undefined = not answered yet, null = not sure. */
const phpOf = (p: AmountPick): number | null | undefined => {
   if (!p) return undefined;
   if (p.kind === 'unsure') return null;
   if (p.kind === 'chip') return p.php;
   return Number(p.text) > 0 ? Math.min(Number(p.text), MAX_PESOS) : undefined;
};
const pickOf = (php: number | null | undefined, chips: readonly number[]): AmountPick =>
   php === undefined
      ? null
      : php === null
        ? { kind: 'unsure' }
        : chips.includes(php)
          ? { kind: 'chip', php }
          : { kind: 'other', text: String(php) };
const peso = (n: number) => `₱${withCommas(String(n))}`;

/** Who it is: a tap adds one, the small minus takes one away. */
function PersonTile({
   who,
   n,
   max,
   place,
   copy,
   onChange
}: {
   who: FamilyWho;
   n: number;
   max: number;
   place: 'home' | 'away';
   copy: FamilyPeopleCopy;
   onChange: (n: number) => void;
}) {
   const name = copy.group[who];
   return (
      <div className="relative" data-testid={`${place}-${who}`}>
         <button
            aria-label={copy.tile(name, n)}
            aria-pressed={n > 0}
            className={`flex h-full min-h-[104px] w-full flex-col items-center justify-center gap-1 rounded-[18px] border-2 px-2 py-3 text-[15px] font-extrabold leading-tight text-[#3b2f4a] dark:text-[#f5f0ff] ${chipClass(n > 0)}`}
            // Only one partner: a second tap takes it off again, like a chip.
            onClick={() => onChange(max === 1 ? 1 - n : Math.min(max, n + 1))}
            type="button"
         >
            <img
               alt=""
               className="size-12 shrink-0 select-none object-contain"
               decoding="async"
               draggable={false}
               height={48}
               src={answerIconSrc(PICTURE[who])}
               width={48}
            />
            <span>{name}</span>
         </button>
         {n > 0 ? (
            <>
               <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-[#6b55f7] text-[16px] font-extrabold text-white"
                  data-testid={`${place}-${who}-count`}
               >
                  {n}
               </span>
               <button
                  aria-label={copy.oneLess(name)}
                  className="absolute left-0 top-0 grid size-11 place-items-center"
                  onClick={() => onChange(n - 1)}
                  type="button"
               >
                  <span className="grid size-7 place-items-center rounded-full border-2 border-[#d9cfff] bg-white text-[#6b55f7]">
                     <Minus aria-hidden="true" className="size-4" strokeWidth={3.5} />
                  </span>
               </button>
            </>
         ) : null}
      </div>
   );
}

/** An amount a month: five of ours, "Other" opens a box, "Not sure" is an answer too. */
function AmountChips({
   label,
   hint,
   picture,
   amounts,
   value,
   onChange,
   copy,
   testId
}: {
   label: string;
   hint?: string;
   picture: IncomeIcon;
   amounts: readonly number[];
   value: AmountPick;
   onChange: (v: AmountPick) => void;
   copy: FamilyPeopleCopy;
   testId: string;
}) {
   const php = phpOf(value);
   return (
      <div className="flex flex-col gap-2" data-testid={testId}>
         <Label hint={hint} picture={picture} text={label} />
         <div aria-label={label} className="grid grid-cols-3 gap-2" role="radiogroup">
            {amounts.map((n) => {
               const on = value?.kind === 'chip' && value.php === n;
               return (
                  <button
                     aria-checked={on}
                     className={`${chip(on)} max-[374px]:px-1`}
                     key={n}
                     onClick={() => onChange({ kind: 'chip', php: n })}
                     role="radio"
                     type="button"
                  >
                     {n === 0 ? copy.none : peso(n)}
                  </button>
               );
            })}
            <button
               aria-checked={value?.kind === 'other'}
               className={chip(value?.kind === 'other')}
               onClick={() => value?.kind !== 'other' && onChange({ kind: 'other', text: '' })}
               role="radio"
               type="button"
            >
               {copy.other}
            </button>
            <button
               aria-checked={value?.kind === 'unsure'}
               className={`col-span-3 ${chip(value?.kind === 'unsure')}`}
               onClick={() => onChange({ kind: 'unsure' })}
               role="radio"
               type="button"
            >
               {copy.unsure}
            </button>
         </div>
         {value?.kind === 'other' ? (
            <Peso label={copy.typed} onChange={(text) => onChange({ kind: 'other', text })} testId={`${testId}-other`} value={value.text} />
         ) : null}
         {value?.kind === 'other' && php != null && php >= BIG_PHP ? (
            <p className="text-[13px] font-semibold text-[#7b6b8c]" data-testid={`${testId}-big`}>
               {copy.big(peso(php))}
            </p>
         ) : null}
      </div>
   );
}

/** What they picked, said back in one line over the button. */
function ReadBack({ children }: { children: ReactNode }) {
   return (
      <p
         aria-live="polite"
         className="rounded-[14px] bg-[#f3ecff] px-3 py-2 text-center text-[14px] font-bold text-[#4a3a8c] dark:bg-[#2a1740] dark:text-[#d9cfff]"
         data-testid="family-read-back"
      >
         {children}
      </p>
   );
}

/**
 * "Your family": two short screens of taps. At home: who lives there and who else pays. Each month: school, and money sent to
 * family somewhere else. Nobody is asked what a person at home costs: nobody knows that. A failed save shows one retry, then
 * lets them go on; the card comes back next time.
 */
export default function FamilyPeopleStep({
   state,
   onDone
}: {
   state: Pick<FamilyPeopleState, 'kids' | 'helper' | 'sends' | 'saved'> &
      Partial<Pick<FamilyPeopleState, 'gender' | 'others' | 'inSchool'>>;
   onDone: (saved: FamilyPeople | null) => void;
}) {
   const { locale } = useLocalization();
   const copy = FAMILY_PEOPLE_COPY[locale] ?? FAMILY_PEOPLE_COPY.en;
   const before = state.saved;
   const inSchool = state.inSchool ?? null;
   const [step, setStep] = useState<0 | 1>(0);
   const [home, setHome] = useState<Counts>(() => before?.home ?? { ...NOBODY, kids: state.kids ?? 0 });
   // Asked once: no kids and nobody else on "About you" opens on "Just me", one tap to go on. Kids are filled in the same way.
   const [justMe, setJustMe] = useState(before ? !some(before.home) : state.kids === 0 && state.others === 0);
   const [helper, setHelper] = useState<FamilyHelper | 'me' | null>(before ? (before.helper?.who ?? 'me') : state.helper);
   const [share, setShare] = useState<HelperShare | null>(before?.helper?.share ?? null);
   // Asked once: "none are in school" on "About you" opens the school question on "None"; she can still pick an amount.
   const [school, setSchool] = useState<AmountPick>(
      before ? pickOf(before.school?.php, SCHOOL_CHIPS) : state.inSchool === 0 ? { kind: 'chip', php: 0 } : null
   );
   const [sends, setSends] = useState<boolean | null>(before ? before.away.length > 0 : state.sends ? true : null);
   const [away, setAway] = useState<Counts>(() => ({ ...NOBODY, ...Object.fromEntries((before?.away ?? []).map((x) => [x.who, x.n])) }));
   const [amounts, setAmounts] = useState<Partial<Record<FamilyWho, AmountPick>>>(() =>
      Object.fromEntries((before?.away ?? []).map((x) => [x.who, pickOf(x.php, AWAY_CHIPS)]))
   );
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);

   useEffect(() => track('shown'), []);
   // The second screen starts at its top, not where the button of the first one was.
   const top = (el: HTMLDivElement | null) => {
      if (el && el.dataset.step !== String(step)) {
         el.dataset.step = String(step);
         el.scrollTop = 0;
      }
   };

   const others = some(home);
   // A partner who lives with them is not somewhere else.
   const awayWho = FAMILY_WHO.filter((w) => !(w === 'partner' && home.partner > 0));
   const sentTo = sends ? awayWho.filter((w) => away[w] > 0) : [];
   const schoolPhp = home.kids > 0 ? phpOf(school) : 0;
   const sentPhp = sentTo.map((w) => phpOf(amounts[w] ?? null));
   const ready =
      step === 0
         ? (justMe || others) && (!others || helper === 'me' || (helper !== null && share !== null))
         : schoolPhp !== undefined && sends !== null && (!sends || (sentTo.length > 0 && !sentPhp.includes(undefined)));
   const month = [schoolPhp, ...sentPhp];
   const known = month.reduce<number>((n, p) => n + (p ?? 0), 0);

   const setCount = (who: FamilyWho, n: number) => {
      setJustMe(false);
      setHome((h) => ({ ...h, [who]: n }));
   };

   const finish = async () => {
      if (!ready || busy) return;
      if (step === 0) return setStep(1);
      const family: FamilyPeople = {
         v: 1,
         home,
         helper: others && helper && helper !== 'me' && share ? { who: helper, share } : null,
         away: sentTo.map((who, i) => ({ who, n: away[who], php: sentPhp[i] ?? null })),
         school: home.kids > 0 ? { php: schoolPhp ?? null } : null
      };
      setBusy(true);
      const ok = await saveFamilyPeople(family);
      setBusy(false);
      if (!ok && !failedOnce) {
         setFailedOnce(true);
         setError(copy.error);
         track('save_failed');
         return;
      }
      if (ok)
         track('answered', {
            helped: family.helper !== null,
            away: family.away.length,
            unsure: month.includes(null),
            again: before !== null
         });
      onDone(ok ? family : null);
   };

   return (
      <div className="fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page" data-testid="family-people-step" ref={top}>
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            {/* No overflow-hidden here: the family band must stay in view while the card scrolls. */}
            <div className="flex flex-col gap-5 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
               <div>
                  <h3 className="text-[20px] font-extrabold leading-[24px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {copy.title}
                  </h3>
                  <p className="mt-1 text-[14px] font-normal leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
                     {`${step + 1}/2 · ${copy.steps[step]}`}
                  </p>
               </div>
               {/* At home: each tap on a tile puts that person in the band, or takes them out. Woman or Man comes from
                   "About you"; someone who never said gets the soft shape, and then no partner can be drawn. */}
               {step === 0 ? (
                  <FamilyStage
                     gender={state.gender ?? null}
                     home={{ kids: home.kids, partner: home.partner, parents: home.parents, otherFamily: home.others }}
                  />
               ) : null}

               {step === 0 ? (
                  <>
                     <div className="flex flex-col gap-2">
                        <Label hint={copy.tap} text={copy.who} />
                        <div className="grid grid-cols-2 gap-2">
                           {FAMILY_WHO.map((w) => (
                              <PersonTile
                                 copy={copy}
                                 key={w}
                                 max={FAMILY_MAX[w]}
                                 n={home[w]}
                                 onChange={(n) => setCount(w, n)}
                                 place="home"
                                 who={w}
                              />
                           ))}
                           <button
                              aria-pressed={justMe}
                              className={`col-span-2 ${chip(justMe)}`}
                              data-testid="just-me"
                              onClick={() => {
                                 setJustMe(true);
                                 setHome(NOBODY);
                              }}
                              type="button"
                           >
                              <span className="flex justify-center">
                                 <ChipText picture="just-me" text={copy.justMe} />
                              </span>
                           </button>
                        </div>
                     </div>
                     {others ? (
                        <ChoiceChips
                           icons={ANSWER_ICONS.familyHelper}
                           label={copy.helper}
                           onPick={(id) => {
                              setHelper(id);
                              if (id === 'me') setShare(null);
                           }}
                           options={[{ id: 'me' as const, text: copy.onlyMe }, ...HELPERS.map((id) => ({ id, text: copy.group[id] }))]}
                           testId="family-helper"
                           value={helper}
                        />
                     ) : null}
                     {others && helper && helper !== 'me' ? (
                        <ChoiceChips
                           cols={3}
                           icons={ANSWER_ICONS.familyShare}
                           label={copy.share}
                           onPick={setShare}
                           options={HELPER_SHARES.map((id) => ({ id, text: copy.shares[id] }))}
                           testId="family-share"
                           value={share}
                        />
                     ) : null}
                     {justMe || others ? <ReadBack>{copy.readHome(home)}</ReadBack> : null}
                  </>
               ) : (
                  <>
                     {home.kids > 0 ? (
                        <AmountChips
                           amounts={SCHOOL_CHIPS}
                           copy={copy}
                           // Her number from "About you" is said back, unless she has fewer kids at home here than that.
                           hint={inSchool == null || inSchool > home.kids ? copy.schoolHint : copy.schoolTold(inSchool)}
                           label={copy.school}
                           onChange={setSchool}
                           picture="school"
                           testId="family-school"
                           value={school}
                        />
                     ) : null}
                     <div className="flex flex-col gap-2" data-testid="family-sends">
                        <Label picture="send" text={copy.send} />
                        <div aria-label={copy.send} className="grid grid-cols-2 gap-2" role="radiogroup">
                           {[false, true].map((yes) => (
                              <button
                                 aria-checked={sends === yes}
                                 className={chip(sends === yes)}
                                 key={String(yes)}
                                 onClick={() => setSends(yes)}
                                 role="radio"
                                 type="button"
                              >
                                 {yes ? copy.yes : copy.no}
                              </button>
                           ))}
                        </div>
                     </div>
                     {sends ? (
                        <div className="flex flex-col gap-2">
                           <Label hint={copy.tap} text={copy.whoAway} />
                           <div className="grid grid-cols-2 gap-2">
                              {awayWho.map((w) => (
                                 <PersonTile
                                    copy={copy}
                                    key={w}
                                    max={FAMILY_MAX[w]}
                                    n={away[w]}
                                    place="away"
                                    onChange={(n) => setAway((a) => ({ ...a, [w]: n }))}
                                    who={w}
                                 />
                              ))}
                           </div>
                        </div>
                     ) : null}
                     {sentTo.map((w) => (
                        <AmountChips
                           amounts={AWAY_CHIPS}
                           copy={copy}
                           key={w}
                           label={copy.amount[w]}
                           onChange={(v) => setAmounts((a) => ({ ...a, [w]: v }))}
                           picture={PICTURE[w]}
                           testId={`family-amount-${w}`}
                           value={amounts[w] ?? null}
                        />
                     ))}
                     {ready ? <ReadBack>{copy.readMonth(known > 0 ? peso(known) : null, month.includes(null))}</ReadBack> : null}
                  </>
               )}

               {error ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{error}</p> : null}
               <PrimaryButton busy={busy} disabled={!ready || busy} onClick={() => void finish()}>
                  {busy ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.next}
               </PrimaryButton>
               {step === 1 ? (
                  <button
                     className="-mt-2 min-h-[44px] text-center text-[14px] font-bold text-[#7b6b8c]"
                     onClick={() => setStep(0)}
                     type="button"
                  >
                     {copy.back}
                  </button>
               ) : null}
            </div>
         </div>
      </div>
   );
}
