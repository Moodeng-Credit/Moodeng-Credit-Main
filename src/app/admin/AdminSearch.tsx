'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { useLocation } from 'react-router-dom';

import { mergePeople, usePeopleSearch } from '@/app/admin/adminPeopleSearch';
import {
   type AdminSearchResult,
   isNumberQuery,
   meaningfulWords,
   type PersonResult,
   type SearchablePage,
   type SearchableRequest,
   type SearchableUser,
   searchAdmin,
   userResult
} from '@/app/admin/adminSearchModel';
import AdminSearchResults, { type SearchRow, searchRowId } from '@/app/admin/AdminSearchResults';
import { type AdminSearchAiPick, askAdminSearchAi } from '@/app/admin/adminSupabase';
import '@/app/admin/bento/shell.css';
import { clearTrail, saveTrail } from '@/app/admin/trail/adminTrail';
import { readRecentPeople } from '@/app/admin/trail/recentPeople';

// Global admin search: jump to any page, person (name, name on ID, phone, email, wallet) or loan request.
// People come from the lists the page has loaded, at once, and then from the server, which knows everyone.
// Empty, it offers the people opened last, then every page.
// Focus with ⌘K / Ctrl+K or "/" from anywhere in the panel; ↑ ↓ to move, Enter to open, Esc to close.
// Local matches show instantly; for a plain-words question ("who's late this week") DeepSeek also picks
// the tabs that answer it, each with a short reason. Enter with nothing found asks DeepSeek right away.

const KIND_LABEL: Record<AdminSearchResult['kind'], string> = {
   page: 'Pages',
   ai: 'AI suggestions',
   user: 'People',
   request: 'Loan requests'
};

const AI_DEBOUNCE_MS = 500;
const RECENT_SHOWN = 8;
const LIST_ID = 'admin-search-results';

type AiAnswer = { status: 'loading' } | { status: 'done'; picks: AdminSearchAiPick[] } | { status: 'error'; message: string };

const aiKey = (query: string) => query.trim().toLowerCase().replace(/\s+/g, ' ');

// Emails, wallets and numbers are user / request lookups, so they never go to the AI.
const isLookup = (query: string) => /@|^0x/i.test(query.trim()) || isNumberQuery(query);

// Ask DeepSeek for questions, not lookups: two or more real words, or one word nothing matched locally.
function wantsAi(query: string, localCount: number): boolean {
   const trimmed = query.trim();
   if (trimmed.length < 3 || isLookup(trimmed)) return false;
   const words = meaningfulWords(trimmed);
   return words.length >= 2 || (words.length === 1 && localCount === 0);
}

interface AdminSearchProps {
   pages: SearchablePage[];
   users: SearchableUser[];
   requests: SearchableRequest[];
   onSelect: (result: AdminSearchResult) => void;
}

const isTypingTarget = (target: EventTarget | null) =>
   target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** People first, everything else in its existing order. Pure. */
export const personFirst = (results: AdminSearchResult[]): AdminSearchResult[] => [
   ...results.filter((r) => r.kind === 'user'),
   ...results.filter((r) => r.kind !== 'user')
];

export default function AdminSearch({ pages, users, requests, onSelect }: AdminSearchProps) {
   const [query, setQuery] = useState('');
   const [open, setOpen] = useState(false);
   // The highlighted row, by its key: rows that arrive late don't move the highlight. Null = the first row.
   const [picked, setPicked] = useState<{ key: string; byKeyboard: boolean } | null>(null);
   // Enter was pressed on these words while people were still being looked up.
   const [enterFor, setEnterFor] = useState<string | null>(null);
   const location = useLocation();
   const inputRef = useRef<HTMLInputElement>(null);
   const wrapperRef = useRef<HTMLDivElement>(null);

   const [aiAnswers, setAiAnswers] = useState<Record<string, AiAnswer>>({});
   const aiAnswersRef = useRef(aiAnswers);
   aiAnswersRef.current = aiAnswers;

   const local = useMemo(() => searchAdmin(query, { pages, users, requests }), [query, pages, users, requests]);
   const everyone = usePeopleSearch(query);
   const aiAnswer: AiAnswer | undefined = aiAnswers[aiKey(query)];

   // AI picks go right after the local page matches. A page already matched locally keeps its place and
   // gains the AI's reason; only new pages get their own row, so arrow positions don't jump around.
   // A person who matches comes first, so typing a name and pressing Enter opens that person.
   const results = useMemo(() => {
      const people = mergePeople(
         local.filter((r): r is PersonResult => r.kind === 'user'),
         everyone.people,
         query,
         everyone.twins
      );
      return personFirst([...people, ...mergeAi().filter((r) => r.kind !== 'user')]);
   }, [local, aiAnswer, pages, everyone.people, everyone.twins, query]); // eslint-disable-line react-hooks/exhaustive-deps
   function mergeAi(): AdminSearchResult[] {
      if (aiAnswer?.status !== 'done' || aiAnswer.picks.length === 0) return local;
      const why = new Map(aiAnswer.picks.map((pick) => [pick.id, pick.why]));
      const localPages = local
         .filter((r) => r.kind === 'page')
         .map((r) => (why.has(r.id) ? { ...r, detail: `${r.detail} · ${why.get(r.id)}` } : r));
      const localPageIds = new Set(localPages.map((r) => r.id));
      const aiRows = aiAnswer.picks.flatMap<AdminSearchResult>((pick) => {
         const page = pages.find((p) => p.id === pick.id);
         return page && !localPageIds.has(page.id) ? [{ kind: 'ai', id: page.id, title: page.label, detail: pick.why || page.group }] : [];
      });
      return [...localPages, ...aiRows, ...local.filter((r) => r.kind !== 'page')];
   }

   const typed = query.trim();
   // Nothing typed: the people opened last (not the one on screen), then every page. Read again at each opening.
   const startRows = useMemo<SearchRow[]>(() => {
      if (typed || !open) return [];
      const recent = readRecentPeople()
         .filter((person) => location.pathname !== `/admin/user/${person.id}`)
         .slice(0, RECENT_SHOWN)
         .map((person): SearchRow => {
            const user = users.find((u) => u.id === person.id);
            return {
               key: `user:${person.id}`,
               heading: 'Recently opened',
               result: user ? userResult(user, '', requests) : { kind: 'user', id: person.id, title: person.name, detail: '' }
            };
         });
      return [
         ...recent,
         ...pages.map(
            (page): SearchRow => ({
               key: `page:${page.id}`,
               heading: KIND_LABEL.page,
               result: { kind: 'page', id: page.id, title: page.label, detail: page.group }
            })
         )
      ];
   }, [typed, open, pages, users, requests, location.pathname]);
   const rows = useMemo<SearchRow[]>(
      () =>
         typed ? results.map((result) => ({ key: `${result.kind}:${result.id}`, heading: KIND_LABEL[result.kind], result })) : startRows,
      [typed, results, startRows]
   );
   const active = Math.max(
      0,
      rows.findIndex((row) => row.key === picked?.key)
   );
   const activeKey = rows[active]?.key ?? null;

   const askAi = (raw: string) => {
      const key = aiKey(raw);
      if (!key || aiAnswersRef.current[key]) return;
      setAiAnswers((prev) => ({ ...prev, [key]: { status: 'loading' } }));
      askAdminSearchAi(raw.trim(), pages)
         .then((picks) => setAiAnswers((prev) => ({ ...prev, [key]: { status: 'done', picks } })))
         .catch((err: unknown) =>
            setAiAnswers((prev) => ({
               ...prev,
               [key]: { status: 'error', message: err instanceof Error ? err.message : 'AI search failed.' }
            }))
         );
   };

   // One word may be somebody's name: only when the server doesn't know it either is it a question for the AI.
   const foundCount = everyone.status === 'loading' ? 1 : local.length + everyone.people.length;
   useEffect(() => {
      if (!wantsAi(query, foundCount)) return;
      const timer = window.setTimeout(() => askAi(query), AI_DEBOUNCE_MS);
      return () => window.clearTimeout(timer);
      // askAi only reads refs and props that local already depends on.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [query, foundCount]);
   const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

   useEffect(() => setPicked(null), [query, open]);

   useEffect(() => {
      const onKey = (event: KeyboardEvent) => {
         const combo = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
         const slash = event.key === '/' && !isTypingTarget(event.target);
         if ((combo || slash) && !document.querySelector('[aria-modal="true"], dialog[open]')) {
            event.preventDefault();
            inputRef.current?.focus();
            inputRef.current?.select();
            setOpen(true);
         }
      };
      const onClick = (event: MouseEvent) => {
         if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) setOpen(false);
      };
      window.addEventListener('keydown', onKey);
      document.addEventListener('mousedown', onClick);
      return () => {
         window.removeEventListener('keydown', onKey);
         document.removeEventListener('mousedown', onClick);
      };
   }, []);

   const close = () => {
      setQuery('');
      setOpen(false);
      inputRef.current?.blur();
   };

   // The person page then offers "Back", Previous and Next through these people.
   // From a person's page the list they were working down stays: a look at somebody else must not lose it.
   const rememberList = (row: SearchRow) => {
      if (row.result.kind !== 'user' || location.pathname.startsWith('/admin/user/')) return;
      // "Recently opened" is no list: an old one would offer the wrong Next.
      if (!typed) return clearTrail();
      saveTrail({
         label: `Search: ${typed}`,
         path: `${location.pathname}${location.search}`,
         ids: rows.filter((r) => r.result.kind === 'user').map((r) => r.result.id)
      });
   };

   const choose = (row: SearchRow) => {
      rememberList(row);
      onSelect(row.result);
      close();
   };

   useEffect(() => {
      if (enterFor == null || everyone.status === 'loading') return;
      setEnterFor(null);
      if (enterFor === typed && open && rows[active]) choose(rows[active]);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [enterFor, everyone.status, typed]);

   const move = (step: number) => {
      const next = rows[Math.min(rows.length - 1, Math.max(0, active + step))];
      if (next) setPicked({ key: next.key, byKeyboard: true });
   };

   // Nothing found and it isn't a phone number, email or wallet: Enter asks the AI, once everyone has been searched.
   const canAskAi = typed.length >= 2 && !isLookup(typed) && everyone.status !== 'loading';

   const onInputKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'ArrowDown') {
         event.preventDefault();
         move(1);
      } else if (event.key === 'ArrowUp') {
         event.preventDefault();
         move(-1);
      } else if (event.key === 'Enter' && rows[active]) {
         event.preventDefault();
         // Still looking people up: a page must not open just because it matched first. Opens once they are in.
         if (typed && !picked && rows[active].result.kind !== 'user' && everyone.status === 'loading') setEnterFor(typed);
         else choose(rows[active]);
      } else if (event.key === 'Enter' && canAskAi) {
         event.preventDefault();
         askAi(query);
      } else if (event.key === 'Escape') {
         setOpen(false);
         inputRef.current?.blur();
      }
   };

   return (
      <div ref={wrapperRef} className="relative w-full">
         <div className="bento-search">
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 shrink-0 fill-none stroke-[#a89bb8] stroke-2">
               <circle cx="8.5" cy="8.5" r="5.5" />
               <path d="m13 13 4 4" strokeLinecap="round" />
            </svg>
            <input
               ref={inputRef}
               value={query}
               onChange={(event) => {
                  setQuery(event.target.value);
                  setOpen(true);
               }}
               onFocus={() => setOpen(true)}
               onKeyDown={onInputKey}
               role="combobox"
               aria-expanded={open}
               aria-controls={LIST_ID}
               aria-activedescendant={open && activeKey ? searchRowId(activeKey) : undefined}
               aria-label="Search the admin panel"
               placeholder="Name, phone, email, or ask"
               className="min-w-0 flex-1 bg-transparent text-base text-white placeholder:text-[#a89bb8] focus:outline-none"
            />
            <kbd className="hidden shrink-0 rounded-md border border-[#3d1f6e] px-1.5 py-0.5 text-[11px] font-bold text-[#a89bb8] sm:block">
               {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
         </div>

         {open ? (
            <div
               id={LIST_ID}
               role="listbox"
               className="absolute inset-x-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-[#3d1f6e] bg-[#1c0a3a] p-1.5 shadow-2xl"
            >
               {typed && rows.length === 0 && aiAnswer?.status !== 'loading' && everyone.status !== 'loading' ? (
                  <p className="px-3 py-4 text-sm text-[#a89bb8]">
                     No matches for “{typed}”.{aiAnswer || !canAskAi ? null : ' Press Enter to ask AI.'}
                  </p>
               ) : null}
               <AdminSearchResults
                  rows={rows}
                  activeKey={activeKey}
                  follow={picked?.byKeyboard === true}
                  onHover={(key) => setPicked({ key, byKeyboard: false })}
                  onChoose={choose}
                  onNewTab={rememberList}
                  onExtraLink={close}
               />
               {everyone.status === 'loading' ? <p className="px-3 py-2.5 text-xs text-[#a89bb8]">Searching everyone…</p> : null}
               {everyone.status === 'failed' ? (
                  <p className="px-3 py-2.5 text-xs text-[#a89bb8]">Couldn’t search everyone just now. Someone may be missing here.</p>
               ) : null}
               {aiAnswer?.status === 'loading' ? (
                  <p className="flex items-center gap-2 px-3 py-2.5 text-xs font-bold text-[#a89bb8]">
                     <span
                        aria-hidden="true"
                        className="h-3 w-3 animate-spin rounded-full border-2 border-[#8336f0] border-t-transparent"
                     />
                     Asking AI which page fits…
                  </p>
               ) : null}
               {aiAnswer?.status === 'error' ? (
                  <p className="px-3 py-2.5 text-xs text-[#a89bb8]">AI search unavailable: {aiAnswer.message}</p>
               ) : null}
            </div>
         ) : null}
      </div>
   );
}
