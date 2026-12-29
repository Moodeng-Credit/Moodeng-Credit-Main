import { type ReactNode, useState } from 'react';

import {
   AlertTriangle,
   Banknote,
   BookOpen,
   Calculator,
   ChevronDown,
   CircleDollarSign,
   Clapperboard,
   Dices,
   FileQuestion,
   FileX2,
   Home,
   IdCard,
   Landmark,
   type LucideIcon,
   PhoneCall,
   PiggyBank,
   RefreshCw,
   Smartphone,
   Sparkles,
   UserRoundX,
   Users,
   UsersRound,
   Wallet,
   Wand2
} from 'lucide-react';

import BorrowerTierPanel from '@/components/funding/BorrowerTierPanel';
import { type FundSignal, fundSignals, linkLine, ownAnswer, payBandLine, type SignalTopic } from '@/components/funding/fundSignals';
import type { useBorrowerRead } from '@/components/funding/useBorrowerRead';

import { BentoState } from '@/app/admin/bento/Bento';
import type { TierPanelInput } from '@/lib/borrowerTier/api';
import type { FundingLink, RiskCheck, RiskVerdict } from '@/lib/loanNotes/api';

// "Should we fund this?" in the Fund window: one answer, what is good, and one line per thing to check (fundSignals.ts).
// Only our own checks warn here; both AI reads and every check, word for word, are under "Everything we checked". Advice only: the ticks that hold the
// money back are in FundingMethodModal.

const ICON: Record<SignalTopic, LucideIcon> = {
   same_person: UsersRound,
   fake: FileX2,
   loans: CircleDollarSign,
   account: UserRoundX,
   identity: IdCard,
   linked: UsersRound,
   scan: AlertTriangle,
   pay: Banknote,
   betting: Dices,
   lenders: Landmark,
   math: Calculator,
   through: Wallet,
   tight: PiggyBank,
   name: IdCard,
   story: BookOpen,
   ai_photo: Wand2,
   unread: FileQuestion,
   papers: FileQuestion,
   history: FileQuestion,
   network: Users,
   home: Home,
   device: Smartphone,
   call: PhoneCall,
   prescreen: Clapperboard,
   other: Sparkles
};

/** More than this and the least serious ones wait behind a button. Red ones always show. */
const FIRST = 4;

const clock = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function SignalRow({ signal, children }: { signal: FundSignal; children?: ReactNode }) {
   const Icon = ICON[signal.topic];
   const red = signal.tone === 'bad';
   const text = signal.lines[0] ?? '';
   // A long yellow line is cut to two lines until it is opened; a red one never is.
   const canOpen = signal.more.length > 0 || (!red && text.length > 96);
   const [open, setOpen] = useState(false);
   const body = (
      <>
         <span className="fund-disc" aria-hidden="true">
            <Icon strokeWidth={2.4} />
         </span>
         <span className="fund-signal-text">
            <b>{signal.title}</b>
            {children ??
               signal.lines.map((line) => (
                  <span key={line} className={red || open ? undefined : 'fund-clamp'}>
                     {line}
                  </span>
               ))}
         </span>
         {canOpen ? <ChevronDown className="fund-chevron" data-open={open ? '' : undefined} aria-hidden="true" /> : null}
      </>
   );
   return (
      <li className="fund-signal" data-tone={signal.tone}>
         {canOpen ? (
            <button type="button" className="fund-signal-main" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
               {body}
            </button>
         ) : (
            <div className="fund-signal-main">{body}</div>
         )}
         {open && signal.more.length ? (
            <ul className="fund-signal-more">
               {signal.more.map((line) => (
                  <li key={line}>{line}</li>
               ))}
            </ul>
         ) : null}
      </li>
   );
}

/** The accounts that share details with this one, and what the ID check says about the same thing. */
function LinkedAccounts({ links, also }: { links: FundingLink[]; also: string[] }) {
   return (
      <li className="fund-signal" data-tone="bad">
         <div className="fund-signal-main">
            <span className="fund-disc" aria-hidden="true">
               <UsersRound strokeWidth={2.4} />
            </span>
            <span className="fund-signal-text">
               <b>Same person as {links.length === 1 ? 'another account' : `${links.length} other accounts`}?</b>
               {links.map((l) => (
                  <span key={l.user_id}>
                     <a href={`/admin/user/${l.user_id}`} target="_blank" rel="noreferrer">
                        {l.username ? `@${l.username}` : l.user_id.slice(0, 8)}
                     </a>
                     {l.name ? ` (${l.name})` : ''}: {linkLine(l)}
                  </span>
               ))}
               {also.map((line) => (
                  <span key={line}>{line}</span>
               ))}
               <span>It can be a second account, or somebody borrowing for another person.</span>
            </span>
         </div>
      </li>
   );
}

const STATUS: Record<RiskCheck['status'], { tone: 'good' | 'warn' | 'bad' | 'plain'; word: string }> = {
   ok: { tone: 'good', word: 'clear' },
   watch: { tone: 'warn', word: 'Check' },
   stop: { tone: 'bad', word: 'Stop' },
   none: { tone: 'plain', word: 'No data' }
};

const peso = (v: string | number | undefined) => {
   const n = Number(v);
   return Number.isFinite(n) && n > 0 ? `₱${Math.round(n).toLocaleString('en-US')}` : null;
};
/** What the tier rests on, as short lines. */
const evidence = (input: TierPanelInput): string[] => {
   const ps = input.pre_screening;
   const proof = ps?.income_proof;
   const line = (...parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(', ');
   return [
      input.job && `Job: ${input.job}`,
      ps?.said_money && `They said: “${ps.said_money}”`,
      proof?.type &&
         line(
            `Proof (${proof.type.replace(/_/g, ' ')})`,
            peso(proof.net_pay_php) && `${peso(proof.net_pay_php)} take-home`,
            peso(proof.monthly_in_php) && `${peso(proof.monthly_in_php)} a month in`,
            proof.score_of_10 && `${proof.score_of_10}/10`,
            proof.note
         ),
      ps?.employment_proof && `Employment proof: ${ps.employment_proof}`,
      ...(input.income_documents ?? []).map((d) =>
         line(
            `Paper of ${d.at ?? 'unknown day'}: ${d.type?.replace(/_/g, ' ') ?? 'unknown'}`,
            d.verdict?.replace(/_/g, ' '),
            peso(d.monthly_php) && `${peso(d.monthly_php)} a month`,
            d.team_decision && `team: ${d.team_decision}`
         )
      ),
      payBandLine(input.signup_income_band_usd),
      ps?.score != null && line(`Pre-screening: ${ps.score}/100`, ps.verdict),
      input.team_tier_note && `Team note: ${input.team_tier_note}`,
      input.payday && `Payday: ${input.payday}`
   ].filter((x): x is string => Boolean(x));
};

export default function FundCheck({
   risk,
   links,
   linksFailed,
   read,
   userId,
   compact,
   rerunning,
   onRerun
}: {
   risk: RiskVerdict | null | 'checking' | 'error';
   links: FundingLink[];
   /** The look for other accounts did not run. */
   linksFailed: boolean;
   read: ReturnType<typeof useBorrowerRead>;
   userId: string | null;
   /** One line only: they read it already and are now sending the money. */
   compact: boolean;
   rerunning: boolean;
   onRerun: () => void;
}) {
   const [all, setAll] = useState(false);
   const [details, setDetails] = useState(false);
   const [unfolded, setUnfolded] = useState(false);
   const { panel, asking, askError } = read;

   if (risk === 'checking' || panel === 'loading') {
      return (
         <section className="fund-check" data-tone="wait" aria-busy="true" aria-label="Check before funding">
            <p className="fund-wait-title">
               <Sparkles aria-hidden="true" /> Checking them one last time…
            </p>
            <span className="fund-wait" />
            <span className="fund-wait" style={{ width: '72%' }} />
         </section>
      );
   }

   const verdict = risk && risk !== 'error' ? risk : null;
   const loaded = panel === 'error' ? null : panel;
   // An AI read from before their newest paper, loan or request says nothing about today: it waits for the new one
   // (useBorrowerRead asks for it), and is only shown, with a note, when that one can't be made.
   const saved = loaded?.review ?? null;
   const reading = asking || Boolean(saved?.stale && !askError);
   const review = reading ? null : saved;
   const { signals, payLanded, noPapersNeeded } = fundSignals(verdict, links);
   if (!verdict && !saved && !links.length && !loaded?.input) return null;

   const answer = verdict ? ownAnswer(verdict) : null;
   const stop = answer === 'stop' || links.length > 0;
   // A check that did not run: never green.
   const noCheck = !answer || linksFailed;
   const careful = !stop && (noCheck || answer === 'careful');
   const count = signals.filter((s) => !(links.length && s.topic === 'same_person')).length + (links.length ? 1 : 0);
   const things = `${count} thing${count === 1 ? '' : 's'} to check`;
   const tone = stop ? 'bad' : careful ? 'warn' : 'good';
   const title = stop ? 'Stop and check' : noCheck ? 'Not fully checked' : careful ? 'Be careful' : 'Looks good';

   if (compact && !unfolded) {
      return (
         <button type="button" className="fund-strip" data-tone={tone} onClick={() => setUnfolded(true)} aria-expanded={false}>
            <BentoState tone={tone}>
               {title}
               {count ? `, ${things}` : ''}
            </BentoState>
            <span className="fund-textbtn">Show</span>
         </button>
      );
   }

   // With the accounts on screen, everything about "the same person" is said in that one row.
   const same = links.length ? signals.filter((s) => s.topic === 'same_person') : [];
   const red = signals.filter((s) => s.tone === 'bad' && !same.includes(s));
   const yellow = signals.filter((s) => s.tone === 'warn' && !same.includes(s));
   const room = Math.max(2, FIRST - red.length);
   // One left over is shown too: a button for a single line saves nothing.
   const shown = all || yellow.length <= room + 1 ? yellow : yellow.slice(0, room);
   const hidden = yellow.length - shown.length;

   const hist = loaded?.input?.loan_history;
   const good = [
      hist?.funded
         ? hist.repaid_late
            ? null
            : hist.repaid_on_time
              ? `${hist.repaid_on_time} loan${hist.repaid_on_time === 1 ? '' : 's'} paid on time`
              : null
         : null,
      payLanded ? `Pay seen: ${payLanded}` : null
   ].filter((x): x is string => Boolean(x));
   const plain = [
      noPapersNeeded ? 'No papers needed for this loan' : null,
      hist && !hist.funded ? 'First loan' : null,
      hist?.repaid_late ? `${hist.repaid_on_time ?? 0} on time, ${hist.repaid_late} late` : null
   ].filter((x): x is string => Boolean(x));

   const clear = verdict?.checks.filter((c) => c.status === 'ok').length ?? 0;
   const busy = rerunning || asking;

   return (
      <section className="fund-check" data-tone={tone} aria-label="Check before funding">
         <header>
            <div>
               <h3>{title}</h3>
               <p className="fund-small">{count ? things : noCheck ? 'Look at them in admin first' : 'Our checks found nothing'}</p>
            </div>
            {reading ? (
               <p className="fund-chance" role="status">
                  <span>AI is reading them again…</span>
               </p>
            ) : review?.repay_chance != null && !review.stale ? (
               <p className="fund-chance">
                  <b className="bento-num">{review.repay_chance}%</b>
                  <span>chance to pay on time (AI)</span>
               </p>
            ) : null}
         </header>

         {good.length || plain.length ? (
            <div className="fund-facts">
               {good.map((x) => (
                  <BentoState key={x} tone="good">
                     {x}
                  </BentoState>
               ))}
               {plain.map((x) => (
                  <BentoState key={x} tone="plain">
                     {x}
                  </BentoState>
               ))}
            </div>
         ) : null}

         {count ? (
            <ul className="fund-signals">
               {links.length ? <LinkedAccounts links={links} also={same.flatMap((s) => s.lines)} /> : null}
               {[...red, ...shown].map((s) => (
                  <SignalRow key={s.key} signal={s} />
               ))}
            </ul>
         ) : null}
         {hidden > 0 ? (
            <button type="button" className="fund-textbtn" onClick={() => setAll(true)}>
               Show {hidden} smaller ones
            </button>
         ) : null}

         {verdict?.ai?.error || askError ? (
            <p className="fund-small">The AI could not read them again this time. This is its last saved read.</p>
         ) : null}

         {loaded && userId ? <BorrowerTierPanel userId={userId} panel={{ ...loaded, review }} onSaved={read.reload} /> : null}

         <div className="fund-foot">
            <button type="button" className="fund-textbtn" aria-expanded={details} onClick={() => setDetails((v) => !v)}>
               {details ? 'Hide what we checked' : 'Everything we checked'}
               <ChevronDown className="fund-chevron" data-open={details ? '' : undefined} aria-hidden="true" />
            </button>
            <button type="button" className="fund-textbtn" onClick={onRerun} disabled={busy}>
               <RefreshCw className={busy ? 'animate-spin' : ''} aria-hidden="true" />
               {busy ? 'Checking…' : 'Check again'}
            </button>
         </div>

         {details ? (
            <div className="fund-details">
               {verdict?.pending || verdict?.ai?.summary || review?.summary ? (
                  <div>
                     <h4>What the AI wrote (its opinion, not a check)</h4>
                     {verdict?.pending ? <p role="status">The AI is still writing…</p> : null}
                     {verdict?.ai?.summary ? <p>{verdict.ai.summary}</p> : null}
                     {verdict?.ai?.worries?.length ? (
                        <ul>
                           {verdict.ai.worries.map((w) => (
                              <li key={w}>{w}</li>
                           ))}
                        </ul>
                     ) : null}
                     {review?.summary ? <p>{review.summary}</p> : null}
                     {review?.reasons?.length || review?.flags?.length ? (
                        <ul>
                           {[...new Set([...(review.reasons ?? []), ...(review.flags ?? [])])].map((r) => (
                              <li key={r}>{r}</li>
                           ))}
                        </ul>
                     ) : null}
                  </div>
               ) : null}
               {verdict ? (
                  <div>
                     <h4>
                        {verdict.checks.length} checks, {clear} clear{verdict.at ? ` (${clock(verdict.at)})` : ''}
                     </h4>
                     {answer === 'go' && verdict.verdict !== 'go' ? (
                        <p>Our own checks were fine with it; the AI asked to be careful.</p>
                     ) : null}
                     <ul className="fund-checks">
                        {verdict.checks.map((c) => (
                           <li key={c.key}>
                              <BentoState tone={STATUS[c.status].tone}>
                                 {c.title}
                                 <span className={c.status === 'ok' ? undefined : 'sr-only'}>: {STATUS[c.status].word}</span>
                              </BentoState>
                              {c.lines.map((l) => (
                                 <span key={l}>{l}</span>
                              ))}
                           </li>
                        ))}
                     </ul>
                  </div>
               ) : null}
               {loaded?.input && evidence(loaded.input).length ? (
                  <div>
                     <h4>What we know about them</h4>
                     <ul>
                        {evidence(loaded.input).map((e, i) => (
                           <li key={`${i}-${e}`}>{e}</li>
                        ))}
                     </ul>
                  </div>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}
