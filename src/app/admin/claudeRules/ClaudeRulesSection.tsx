'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { BentoState } from '@/app/admin/bento/Bento';
import { type ClaudeSkill, loadClaudeSkill } from '@/app/admin/claudeRules/claudeRulesApi';
import { buildSkillZip, skillFiles } from '@/app/admin/claudeRules/skillZip';
import { PageIcon } from '@/app/admin/PageIcon';

// All tools → Claude's rules (/admin/claude-rules): the rules Claude follows when it reads people's papers, and a button
// that saves them as a skill a team member adds to their own Claude. The text comes from the database, never from this
// repo, and is never recorded. Nothing can be changed here.

const PAGE_LINK = 'https://moodeng.app/admin/claude-rules';
const STEPS = [
   'Press “Download the Moodeng skill”. A file called moodeng-credit.zip is saved.',
   'Open claude.ai on a computer. Click “Plugins” in the sidebar, then “Add”, then “Upload plugin”, and pick that file. If your sidebar says “Customize” instead: Customize, then Skills, then +, then “Create skill”, then “Upload a skill”.',
   'Switch the skill on in your list.',
   'In a chat, add a paper (a photo or a PDF) and write: “Check this paper the Moodeng way.”'
];
const NOTES = [
   'If the upload is refused: in Claude open Settings, then Capabilities, and switch on “Code execution and file creation” (it can also be called “Create and edit files”). Then upload again.',
   'Papers hold private data. In your Claude, open Settings, then Privacy, and switch off “Help improve Claude” before you add anyone’s papers.',
   'Your Claude keeps the copy from the day you downloaded it. When “Last changed” above is newer than your download, download and upload it again.',
   'For the Moodeng team only. Do not send the file or the rules to anyone outside the team.'
];
const errorWords = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.');
/** "28 December 2026, 13:00" in Philippine time. */
const when = (iso: string) => {
   const at = new Date(iso);
   const day = at.toLocaleDateString('en-GB', { timeZone: 'Asia/Manila', day: 'numeric', month: 'long', year: 'numeric' });
   return `${day}, ${at.toLocaleTimeString('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' })}`;
};

function download(skill: ClaudeSkill) {
   const now = new Date();
   const zip = buildSkillZip(skillFiles(skill.files, { changed: skill.updated_at, now }), { folder: 'moodeng-credit', now });
   const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
   const a = document.createElement('a');
   a.href = url;
   a.download = 'moodeng-credit.zip';
   a.click();
   // Not at once: some browsers are still reading it.
   setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function CopyLink() {
   const [said, setSaid] = useState<'copied' | 'failed' | null>(null);
   useEffect(() => {
      if (said !== 'copied') return;
      const timer = setTimeout(() => setSaid(null), 2000);
      return () => clearTimeout(timer);
   }, [said]);
   const copy = async () => {
      try {
         await navigator.clipboard.writeText(PAGE_LINK);
         setSaid('copied');
      } catch {
         setSaid('failed');
      }
   };
   return (
      <>
         <button className="bento-btn" onClick={() => void copy()} type="button">
            <span aria-live="polite">{said === 'copied' ? 'Copied' : 'Copy the link to this page'}</span>
         </button>
         {said === 'failed' ? (
            <p className="w-full break-words" role="alert">
               Couldn’t copy. The link is {PAGE_LINK}
            </p>
         ) : null}
      </>
   );
}

export default function ClaudeRulesSection() {
   const [skill, setSkill] = useState<ClaudeSkill | null>(null);
   const [error, setError] = useState<string | null>(null);
   const mounted = useRef(true);

   const load = useCallback(async () => {
      try {
         const next = await loadClaudeSkill();
         if (!mounted.current) return;
         setSkill(next);
         setError(null);
      } catch (e) {
         if (mounted.current) setError(errorWords(e));
      }
   }, []);
   useEffect(() => {
      mounted.current = true;
      void load();
      return () => {
         mounted.current = false;
      };
   }, [load]);

   const ready = Boolean(skill?.files.some((f) => f.path === 'SKILL.md'));
   const rules = (skill?.files ?? [])
      .filter((f) => f.path.endsWith('.md') && f.path !== 'SKILL.md')
      .sort((a, b) => Number(b.path === 'RULES.md') - Number(a.path === 'RULES.md'));

   return (
      <section className="bento ph-no-capture" data-clarity-mask="True" data-testid="claude-rules">
         <h1>
            <PageIcon tab="claude-rules" />
            Claude’s rules
         </h1>
         <p className="mt-2 max-w-[62ch]">
            These are the rules Claude follows when it reads people’s papers. This is the copy from George’s computer.
         </p>
         {skill?.updated_at ? <p className="bento-dim mt-1">Last changed: {when(skill.updated_at)}</p> : null}

         <div className="bento-tray mt-5">
            <div className="bento-box">
               <h2 className="text-xl">Use them in your own Claude</h2>
               <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button
                     className="bento-btn"
                     data-kind="go"
                     disabled={!ready}
                     onClick={() => {
                        if (skill) download(skill);
                     }}
                     type="button"
                  >
                     Download the Moodeng skill
                  </button>
                  <CopyLink />
               </div>
               {skill && !ready ? <p className="mt-3 font-bold">The skill is not ready yet.</p> : null}
               <ol className="mt-4 max-w-[62ch] list-decimal space-y-1 pl-5">
                  {STEPS.map((step) => (
                     <li key={step}>{step}</li>
                  ))}
               </ol>
               <ul className="mt-4 max-w-[62ch] list-disc space-y-1 pl-5">
                  {NOTES.map((note) => (
                     <li key={note}>{note}</li>
                  ))}
               </ul>
            </div>
         </div>

         {error ? (
            <p className="mt-4 flex flex-wrap items-center gap-3" role="alert">
               <BentoState tone="bad">Couldn’t load the rules. ({error})</BentoState>
               <button className="bento-btn" onClick={() => void load()} type="button">
                  Try again
               </button>
            </p>
         ) : null}
         {!skill && !error ? (
            <p aria-busy="true" className="bento-dim mt-4">
               Loading the rules
            </p>
         ) : null}
         {skill && !skill.files.length ? <p className="mt-4">The rules are not here yet.</p> : null}
         {rules.length ? (
            <div className="mt-5 grid gap-3">
               {rules.map((file) => (
                  <article className="bento-box" data-tone="white" key={file.path}>
                     <h2 className="break-words text-xl">{file.path}</h2>
                     <pre className="mt-3 whitespace-pre-wrap break-words font-sans">{file.body}</pre>
                  </article>
               ))}
            </div>
         ) : null}
      </section>
   );
}
