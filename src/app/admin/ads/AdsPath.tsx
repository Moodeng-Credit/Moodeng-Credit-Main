import { AdsIcon, type AdsIconName } from '@/app/admin/ads/AdsIcon';
import { cash, count, dayWords, spanWords } from '@/app/admin/ads/adsLook';
import { type AdsMoney, type AdsReport, type AdsScope, biggestDrop, share, type StepRow, stepRows } from '@/app/admin/ads/adsModel';
import { BentoState } from '@/app/admin/bento/Bento';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';

// The heart of the Facebook ads page: every step from "Ad shown" to "Paid it back". For each one: how many people,
// what share of the step before goes on, and what one costs. Meta counts the first three, we count the rest.

type Props = { report: AdsReport; scope: AdsScope; unit: AdsMoney };

const ICONS: Record<StepRow['key'], AdsIconName> = {
   shown: 'ads-shown',
   clicks: 'ads-click',
   opened: 'ads-page',
   account: 'ads-account',
   messenger: 'ads-chat',
   finished: 'ads-form',
   approved: 'ads-approved',
   request: 'ads-request',
   funded: 'ads-loan',
   repaid: 'ads-paid'
};

/** What the biggest drop says, in one sentence. Our own no is part of "Approved", so it never reads as people leaving. */
function dropWords(rows: StepRow[], drop: StepRow): string {
   const before = rows[rows.findIndex((row) => row.key === drop.key) - 1];
   const part = share(drop.fromBefore);
   if (drop.key === 'approved')
      return `Biggest drop: ${part} of the people who finished sign-up were approved. Part of that is our own no.`;
   return `Biggest drop: only ${part} go on from “${before.label}” to “${drop.label}”.`;
}

export default function AdsPath({ report, scope, unit }: Props) {
   const rate = report.thbPerUsd;
   const rows = stepRows(report.meta, report.people[scope]);
   const low = stepRows(report.meta, report.people.all);
   const high = stepRows(report.meta, report.people.tagged);
   const drop = biggestDrop(rows);
   const ours = rows.findIndex((row) => row.key === 'account');

   const line = (row: StepRow, i: number) => {
      const meta = i < ours;
      const empty = row.count === 0;
      const isDrop = drop?.key === row.key;
      const cost =
         row.key === 'shown'
            ? row.cost === null
               ? '–'
               : cash(row.cost * 1000, unit, rate)
            : meta
              ? cash(row.cost, unit, rate)
              : spanWords({ low: low[i].cost, high: high[i].cost }, unit, rate);
      // Why a share is missing or means something else than people leaving.
      const note =
         row.key === 'account'
            ? scope === 'tagged'
               ? 'The ad tag often gets lost here. These are not people who left.'
               : row.fromBefore === null
                 ? 'More than opened our page: some came without the ad.'
                 : null
            : row.key === 'approved' && !empty
              ? 'Partly our own no.'
              : row.key === 'repaid' && report.notDueYet > 0
                ? `Not due yet: ${count(report.notDueYet)}${report.firstDueOn ? `. First due ${dayWords(report.firstDueOn)}` : ''}.`
                : null;
      return (
         <li
            key={row.key}
            className="ads-step"
            data-kind={meta ? 'meta' : 'ours'}
            data-empty={empty ? '' : undefined}
            data-drop={isDrop ? '' : undefined}
         >
            <span className="ads-step-pin" aria-hidden>
               <AdsIcon name={ICONS[row.key]} size={34} fallback={i + 1} />
            </span>
            <span className="ads-step-name">
               <b>{row.label}</b>
               {isDrop ? (
                  <BentoState tone="warn" pill>
                     Biggest drop
                  </BentoState>
               ) : null}
            </span>
            <span className="ads-step-count">
               <span className="ads-label">People </span>
               <b className="bento-num">{empty ? 'Nobody yet' : count(row.count)}</b>
            </span>
            <span className="ads-step-on">
               {i > 0 && row.fromBefore !== null && !empty ? (
                  <span className="ads-step-share">
                     <span className="ads-label">Goes on </span>
                     <b>{share(row.fromBefore)}</b>
                     <span className="sr-only"> of the step before</span>
                     <span className="ads-meter" aria-hidden>
                        <span style={{ width: `${Math.max(2, row.fromBefore * 100)}%` }} />
                     </span>
                  </span>
               ) : null}
               {note ? <span className="ads-step-note">{note}</span> : null}
            </span>
            <span className="ads-step-cost">
               <span className="ads-label">One costs </span>
               <b className="bento-num">{cost}</b>
               {row.key === 'shown' && row.cost !== null ? <span className="ads-sub">for 1,000</span> : null}
               {row.few && !meta ? <span className="ads-few">Too few to trust</span> : null}
            </span>
         </li>
      );
   };

   return (
      <div className="bento-tray ads-tray" role="group" aria-labelledby="ads-path-title">
         <div className="ads-head">
            <h2 id="ads-path-title">From the ad to a loan paid back</h2>
         </div>
         {drop ? (
            <p className="ads-say" data-tone="butter">
               <BentoState tone="warn">{dropWords(rows, drop)}</BentoState>
            </p>
         ) : null}

         <div className="ads-path-cols" aria-hidden>
            <span />
            <span>Step</span>
            <span>People</span>
            <span>Goes on from the step before</span>
            <span>One costs</span>
         </div>
         <p className="ads-path-who">Meta counts these</p>
         <ol className="ads-path">{rows.slice(0, ours).map(line)}</ol>

         <p className="ads-path-who">
            We count these
            <span>Meta counts sign-ups in its own way, so its number and ours differ. That is normal.</span>
         </p>
         <StatGrid className="ads-tiles ads-seam">
            <Stat label="Sign-ups, Meta’s count" tone="white">
               {count(report.meta.signups)}
            </Stat>
            <Stat label="New accounts, our count" tone={scope === 'all' ? 'rice' : 'white'}>
               {count(report.people.all.account)}
            </Stat>
            <Stat label="With our ad tag" tone={scope === 'tagged' ? 'rice' : 'white'}>
               {count(report.people.tagged.account)}
            </Stat>
         </StatGrid>
         <ol className="ads-path" start={ours + 1}>
            {rows.slice(ours).map((row, i) => line(row, i + ours))}
         </ol>
      </div>
   );
}
