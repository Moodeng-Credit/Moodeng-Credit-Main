'use client';

import { useEffect, useState } from 'react';

import { Sparkles } from 'lucide-react';

import '@/app/admin/bento/stuck.css';
import { claudeFolder, claudeLink } from '@/app/admin/close/closeApi';

// "Get unstuck with Claude": opens the real Claude on this admin's own computer with one person ready. It reads their
// papers and chat, says what holds them up, and writes to them after a yes. Only for an admin whose folder is in
// claude_folders; nobody else sees the button. How Claude does it: .claude/skills/get-unstuck/SKILL.md on that computer.

/** Claude works on a computer: on a phone the link opens nothing. */
const onPhone = () => Boolean(window.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches);

/** Where Claude works on this admin's computer. null = no button. `preview` skips the server. */
export function useClaudeFolder(preview?: { claude?: string }): string | null {
   const [folder, setFolder] = useState<string | null>(preview?.claude ?? null);
   const real = !preview;
   useEffect(() => {
      if (!real || onPhone()) return undefined;
      let gone = false;
      void claudeFolder().then((got) => !gone && setFolder(got));
      return () => {
         gone = true;
      };
   }, [real]);
   return folder;
}

export default function UnstickLink({ folder, name, userId }: { folder: string | null; name: string; userId: string }) {
   if (!folder) return null;
   return (
      <a aria-label={`Get ${name} unstuck with Claude`} className="bento-btn bento-unstick" href={claudeLink(folder, userId)}>
         <Sparkles aria-hidden className="size-[18px]" strokeWidth={2.4} />
         Get unstuck with Claude
      </a>
   );
}
