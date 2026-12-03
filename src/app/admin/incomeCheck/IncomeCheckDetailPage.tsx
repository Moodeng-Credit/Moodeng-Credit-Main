import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { Link, useParams } from 'react-router-dom';

import '@/app/admin/incomeCheck/incomeCheck.css';
import { fetchIncomeCheck, intakeFileUrl } from '@/app/admin/incomeCheck/incomeCheckApi';
import { bkkWhen, type DocView, type IncomeCheckDetail, peso } from '@/app/admin/incomeCheck/incomeCheckModel';
import { isCurrentUserAdmin } from '@/lib/isCurrentUserAdmin';

// One applicant's income questions (/admin/income-checks/:id, spec section 4): the verdict, what to say back
// on the call, the three numbers, why they landed there, each upload with what the AI read, every answer,
// betting, the AI's story check and the placement as stored. Read only: decisions stay where they already
// are (the account page's approve / reject, the pre-screening tab's good fit / not a fit), linked from here.
// Only the row id is in the URL.

function Kv({ label, children }: { label: string; children: ReactNode }) {
   if (children == null || children === '') return null;
   return (
      <div className="ic-kv">
         <span>{label}</span>
         <b>{children}</b>
      </div>
   );
}

function ThumbLines() {
   return (
      <>
         <i />
         <i />
         <i />
         <i />
         <i />
      </>
   );
}

function DocCard({ doc, removed }: { doc: DocView; removed: boolean }) {
   const [thumb, setThumb] = useState<string | null>(null);
   const [err, setErr] = useState<string | null>(null);

   useEffect(() => {
      if (removed || !doc.isImage) return;
      let gone = false;
      intakeFileUrl(doc.path)
         .then((url) => {
            if (!gone) setThumb(url);
         })
         .catch(() => undefined);
      return () => {
         gone = true;
      };
   }, [doc.path, doc.isImage, removed]);

   const open = async () => {
      setErr(null);
      // Opened before the await so a phone's popup blocker allows it.
      const win = window.open('', '_blank');
      if (win) win.opener = null;
      try {
         const url = await intakeFileUrl(doc.path);
         if (win) win.location.href = url;
         else window.location.assign(url);
      } catch (e) {
         win?.close();
         setErr(e instanceof Error ? e.message : 'Could not open it');
      }
   };

   return (
      <div className="ic-doc" data-testid={`doc-${doc.kind}`}>
         {removed ? (
            <div className="ic-thumb" aria-label="Document preview placeholder">
               <ThumbLines />
            </div>
         ) : (
            <button
               type="button"
               className={`ic-thumb${thumb ? ' has-img' : ''}`}
               onClick={() => void open()}
               aria-label={`Open ${doc.kindLabel}`}
               title="Open"
            >
               {thumb ? <img src={thumb} alt={`${doc.kindLabel} preview`} /> : <ThumbLines />}
            </button>
         )}
         <div>
            <div className="ic-doc-top">
               <b>{doc.kindLabel}</b>
               <small>{doc.mime === 'application/pdf' ? 'PDF' : doc.isImage ? 'Photo' : doc.mime || 'File'}</small>
            </div>
            <p className="ic-cap2">AI read</p>
            <ul className="ic-read">
               {doc.lines.map((l, i) => (
                  <li key={i}>{l}</li>
               ))}
            </ul>
            <div className="ic-doc-foot">
               {doc.tags.map((t, i) => (
                  <span key={i} className={`ic-flag ${t.tone}`}>
                     {t.t}
                  </span>
               ))}
               {removed ? (
                  <span className="ic-dim" style={{ marginLeft: 'auto', fontSize: 12 }}>
                     File removed (kept 30 days)
                  </span>
               ) : (
                  <button type="button" className="ic-link" onClick={() => void open()}>
                     Open
                  </button>
               )}
            </div>
            {err ? <p className="ic-note ic-error">{err}</p> : null}
         </div>
      </div>
   );
}

export function IncomeCheckView({ d, now = Date.now() }: { d: IncomeCheckDetail; now?: number }) {
   let n = 0;
   const head = (t: string) => {
      n += 1;
      return (
         <h2 className="ic-card-h">
            <span className="ic-step">{n}</span>
            {t}
         </h2>
      );
   };
   return (
      <div className="ic-wrap ic-detail" data-view="detail" data-id={d.id}>
         <Link to="/admin/income-checks" className="ic-back" data-testid="back">
            ← Income check
         </Link>
         <div className="ic-grid">
            <div className="ic-main">
               <section className="ic-card ic-hero">
                  <div className="ic-hero-top">
                     <h1 className="ic-h1">{d.handle}</h1>
                     <span className={`ic-pill ${d.status.tone}`} data-testid="status">
                        {d.status.label}
                     </span>
                  </div>
                  <p className="ic-sub">
                     {[d.work, d.typedName ? `gave the name “${d.typedName}”` : null, `finished ${bkkWhen(d.finishedAt, now)}`]
                        .filter(Boolean)
                        .join(' · ')}
                  </p>
                  <p className="ic-verdict" data-testid="verdict">
                     {d.verdict}
                  </p>
                  {d.callLines.length ? (
                     <div className="ic-call" data-testid="for-the-call">
                        <p className="ic-cap2">For the call · say this back</p>
                        <ol>
                           {d.callLines.map((l, i) => (
                              <li key={i}>{l}</li>
                           ))}
                        </ol>
                     </div>
                  ) : null}
                  <div className="ic-stats">
                     <div className="ic-stat">
                        <p className="ic-stat-l">Money in{d.moneyIn.said ? ' (said)' : ''}</p>
                        <p className="ic-stat-v" data-testid="money-in">
                           {d.moneyIn.php != null ? peso(d.moneyIn.php) : '—'}
                        </p>
                        <p className="ic-stat-n">{d.moneyIn.note}</p>
                     </div>
                     <div className="ic-stat">
                        <p className="ic-stat-l">Rent, bills and debts</p>
                        <p className="ic-stat-v" data-testid="costs">
                           {d.costs.php != null ? peso(d.costs.php) : '—'}
                        </p>
                        <p className="ic-stat-n">{d.costs.note}</p>
                     </div>
                     <div className={`ic-stat ${d.left.tone}`}>
                        <p className="ic-stat-l">Left over</p>
                        <p className="ic-stat-v" data-testid="left">
                           {d.left.php != null ? peso(d.left.php) : '—'}
                        </p>
                        <p className="ic-stat-n">{d.left.note}</p>
                     </div>
                  </div>
               </section>

               <section className="ic-card">
                  {head('Why they landed here')}
                  <p className="ic-why" data-testid="why">
                     {d.why}
                  </p>
                  <p className="ic-rule" data-testid="said-vs-shown">
                     <b>Said vs shown:</b> {d.saidVsShown}
                     {d.mismatch ? (
                        <b className="ic-mis" data-testid="mismatch">
                           {' '}
                           · mismatch
                        </b>
                     ) : null}
                  </p>
                  {d.helpCard ? (
                     <p className="ic-rule" data-testid="help-card">
                        {d.helpCard}
                     </p>
                  ) : null}
                  <p className="ic-rule">
                     <b>Rule:</b> {d.rule}
                  </p>
                  {d.holds.length ? (
                     <>
                        <p className="ic-cap2">Holds · a person decides</p>
                        <div className="ic-flags" data-testid="holds" style={{ marginTop: 4 }}>
                           {d.holds.map((h) => (
                              <span key={h.code} className="ic-flag bad">
                                 {h.label}
                              </span>
                           ))}
                        </div>
                     </>
                  ) : null}
                  {d.flags.length ? (
                     <>
                        <p className="ic-cap2">Flags · the team sees them</p>
                        <ul className="ic-list" data-testid="flags">
                           {d.flags.map((f, i) => (
                              <li key={i}>{f}</li>
                           ))}
                        </ul>
                     </>
                  ) : null}
               </section>

               <section className="ic-card">
                  {head('Evidence')}
                  {d.filesRemoved ? (
                     <p className="ic-note">Files were removed {bkkWhen(d.filesRemoved, now)}; what the AI read is kept.</p>
                  ) : null}
                  {d.docs.length ? (
                     <div className="ic-docs">
                        {d.docs.map((doc) => (
                           <DocCard key={doc.path} doc={doc} removed={Boolean(d.filesRemoved)} />
                        ))}
                     </div>
                  ) : (
                     <p className="ic-dim" data-testid="no-docs" style={{ margin: 0 }}>
                        No documents sent.{' '}
                        {d.outcome === 'not_yet'
                           ? 'None were asked for.'
                           : d.moneyIn.said
                             ? 'The numbers above use the middle of what they said.'
                             : ''}
                     </p>
                  )}
                  {d.nameLine ? (
                     <p className="ic-note" data-testid="name-line">
                        {d.nameLine}
                     </p>
                  ) : null}
               </section>

               <section className="ic-card">
                  {head('Answers')}
                  {d.answers.length ? (
                     <div className="ic-rows" data-testid="answers">
                        {d.answers.map((a) => (
                           <div className="ic-kv" key={a.card} data-card={a.card}>
                              <span>{a.title}</span>
                              <b>
                                 {a.value}
                                 {a.note ? <small>{a.note}</small> : null}
                              </b>
                           </div>
                        ))}
                     </div>
                  ) : (
                     <p className="ic-dim" style={{ margin: 0 }}>
                        No answers saved.
                     </p>
                  )}
               </section>

               {d.gambling ? (
                  <section className="ic-card" data-testid="gambling">
                     {head('Betting')}
                     <div className="ic-rows">
                        {d.gambling.map(([k, v]) => (
                           <Kv key={k} label={k}>
                              {v}
                           </Kv>
                        ))}
                     </div>
                     {d.gamblingShare != null ? (
                        <div className="ic-bar-wrap">
                           <div className="ic-bar-top">
                              <span>Share of income</span>
                              <b data-testid="gam-share" className={d.gamblingShare > 20 ? 'ic-mis' : undefined}>
                                 {d.gamblingShare}%
                              </b>
                           </div>
                           <div
                              className={`ic-bar${d.gamblingShare > 20 ? ' bad' : ''}`}
                              role="img"
                              aria-label={`${d.gamblingShare}% of income, limit 20%`}
                           >
                              <i style={{ width: `${Math.min(100, d.gamblingShare)}%` }} />
                              <u />
                           </div>
                           <div className="ic-bar-scale">
                              <span>limit: a fifth (20%)</span>
                           </div>
                        </div>
                     ) : null}
                  </section>
               ) : null}

               <section className="ic-card">
                  {head('AI story check')}
                  {d.story.summary ? (
                     <p className="ic-story" data-testid="story">
                        {d.story.summary}
                     </p>
                  ) : (
                     <p className="ic-dim" style={{ margin: 0 }}>
                        No AI summary saved.
                     </p>
                  )}
                  {d.story.flags.length ? (
                     <ul className="ic-list">
                        {d.story.flags.map((f, i) => (
                           <li key={i}>{f}</li>
                        ))}
                     </ul>
                  ) : null}
               </section>
            </div>

            <aside className="ic-aside">
               <section className="ic-card" data-testid="actions">
                  <h2 className="ic-card-h">Decide</h2>
                  <p className="ic-sugg">Decisions are made where they already are. This page is read only.</p>
                  {d.userId ? (
                     <Link to={`/admin/user/${d.userId}`} className="ic-btn" data-testid="user-link">
                        Open their account
                     </Link>
                  ) : (
                     <p className="ic-sugg">No account yet.</p>
                  )}
                  <div className="ic-seconds">
                     <Link to={`/admin/pre-screening?screen=${d.id}`} className="ic-btn2">
                        Their pre-screening
                     </Link>
                  </div>
               </section>
               <section className="ic-card" data-testid="placement">
                  <h2 className="ic-card-h">Placement (as stored)</h2>
                  {d.placement.map(([k, v]) => (
                     <Kv key={k} label={k}>
                        {v}
                     </Kv>
                  ))}
               </section>
               <section className="ic-card">
                  <h2 className="ic-card-h">Team</h2>
                  <ul className="ic-hist" data-testid="history">
                     <li>
                        <div className="ic-hist-top">
                           <b>{d.team.by ?? 'Team'}</b>
                           <span>{d.team.at ? bkkWhen(d.team.at, now) : ''}</span>
                        </div>
                        <p>
                           {d.team.label}
                           {d.team.reason ? <q>{d.team.reason}</q> : null}
                        </p>
                     </li>
                     {d.team.autoCheck ? (
                        <li>
                           <div className="ic-hist-top">
                              <b>Automatic check</b>
                           </div>
                           <p>{d.team.autoCheck}</p>
                        </li>
                     ) : null}
                  </ul>
               </section>
            </aside>
         </div>
      </div>
   );
}

type Access = 'checking' | 'admin' | 'denied';

export default function IncomeCheckDetailPage() {
   const { id = '' } = useParams<{ id: string }>();
   const [access, setAccess] = useState<Access>('checking');
   const [data, setData] = useState<IncomeCheckDetail | null | undefined>(undefined);
   const [error, setError] = useState<string | null>(null);

   // AdminGuard only checks sign-in; the RPC refuses non-admins too, this just says so plainly.
   useEffect(() => {
      let alive = true;
      void isCurrentUserAdmin().then((ok) => {
         if (alive) setAccess(ok ? 'admin' : 'denied');
      });
      return () => {
         alive = false;
      };
   }, []);

   const load = useCallback(async () => {
      setError(null);
      setData(undefined);
      try {
         setData(await fetchIncomeCheck(id));
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not load');
      }
   }, [id]);

   useEffect(() => {
      if (access === 'admin') void load();
   }, [access, load]);

   const box = (testid: string, children: ReactNode) => (
      <div className="ic-wrap">
         <Link to="/admin/income-checks" className="ic-back">
            ← Income check
         </Link>
         <div className="ic-card ic-empty" data-testid={testid}>
            {children}
         </div>
      </div>
   );

   return (
      <main className="ic">
         {access === 'checking' ? (
            box('loading', 'Checking admin access…')
         ) : access === 'denied' ? (
            box('denied', <b>Admins only</b>)
         ) : error ? (
            box(
               'error',
               <>
                  <b>Could not load</b>
                  {error}
                  <br />
                  <button type="button" className="ic-btn-q" onClick={() => void load()}>
                     Try again
                  </button>
               </>
            )
         ) : data === undefined ? (
            box('loading', 'Loading…')
         ) : data === null ? (
            box(
               'not-found',
               <>
                  <b>Not found</b>No income questions on this pre-screening.
               </>
            )
         ) : (
            <IncomeCheckView d={data} />
         )}
      </main>
   );
}
