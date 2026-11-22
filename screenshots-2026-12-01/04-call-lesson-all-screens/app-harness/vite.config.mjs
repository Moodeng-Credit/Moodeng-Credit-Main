import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Harness: the real /onboarding/connect (ConnectBeforeKyc + ConnectStep + VideoCallStep + the call lesson step) on a
// MOCK Supabase (no network). Build with cwd = the worktree so Tailwind reads its config and src/.
const W = '/Users/georgelerner/Claude/Moodeng/Moodeng-Credit-Main/.claude/worktrees/agent-a9caabb24431e6bdb';
const H = '/private/tmp/claude-501/-Users-georgelerner-Claude-Moodeng-Moodeng-Credit-Main/a8ab9ce7-cc94-4276-80c3-5e10802ad83d/scratchpad/call-lesson/app-harness';
export default defineConfig({
   root: H,
   base: '/',
   publicDir: false,
   plugins: [react()],
   css: { postcss: W },
   resolve: {
      alias: [
         { find: /^@\/lib\/supabase\/client$/, replacement: resolve(H, 'stubs/supabaseClient.ts') },
         { find: /^@\/hooks\/usePreKycGate$/, replacement: resolve(H, 'stubs/preKycGate.ts') },
         { find: /^@\/views\/indonesia\/idFlow$/, replacement: resolve(H, 'stubs/idFlow.ts') },
         { find: /^@W\//, replacement: W + '/src/' },
         { find: /^@\//, replacement: W + '/src/' }
      ]
   },
   define: { 'import.meta.env.DEV': 'false' },
   build: { outDir: resolve(H, 'dist'), emptyOutDir: true, chunkSizeWarningLimit: 99999 }
});
