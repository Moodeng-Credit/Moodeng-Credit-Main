// What everybody downloads before the first screen stays without the wallet stack (2027-01-01: it was a third of it), and every page that uses a wallet
// brings it. The size itself is checked on the built files: scripts/check-first-load.mjs.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import * as wagmi from '@/config/wagmiConfig';
import { ALLOWED_CHAIN_ID, BASE_USDC_ADDRESS, getAllowedChainTokenConfig } from '@/config/walletChain';

import { BUDGET, measure } from '../../scripts/check-first-load.mjs';

const WALLET_PACKAGE = /^(wagmi|@wagmi\/|viem|@rainbow-me\/)/;
const file = (spec: string, from: string): string | null => {
   const base = spec.startsWith('@/')
      ? `src/${spec.slice(2)}`
      : spec.startsWith('.')
        ? path.posix.join(path.posix.dirname(from), spec)
        : null;
   if (!base) return null;
   return (
      ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => base + end).find((f) => existsSync(f) && statSync(f).isFile()) ?? null
   );
};
const onlyTypes = (names: string) =>
   names.startsWith('{') &&
   names.endsWith('}') &&
   names
      .slice(1, -1)
      .split(',')
      .every((name) => !name.trim() || name.trim().startsWith('type '));
type Imports = { now: string[]; later: Array<{ spec: string; by: string }> };
const read = new Map<string, Imports>();
const importsOf = (name: string): Imports => {
   const known = read.get(name);
   if (known) return known;
   // Line by line and by hand: one pattern over a whole file of pictures or words takes minutes.
   const lines = readFileSync(name, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line));
   const now: string[] = [];
   for (let n = 0; n < lines.length; n++) {
      if (!/^(import|export)\b/.test(lines[n]) || /^(import|export) type\b/.test(lines[n])) continue;
      // An import over several lines ends with the line that has the quotes.
      let whole = lines[n];
      if (/^(import|export) \{[^}]*$/.test(whole) || /^import \w+, \{[^}]*$/.test(whole))
         while (!whole.includes('}') && n + 1 < lines.length) whole += lines[++n];
      const spec = /(?:from |^import )['"]([^'"]+)['"];?/.exec(whole)?.[1];
      // import { type A, type B } is gone after the build.
      const names = whole.slice(whole.indexOf(' ') + 1, whole.lastIndexOf(' from ')).trim();
      if (spec && !onlyTypes(names)) now.push(spec);
   }
   const later: Imports['later'] = [];
   for (const [n, line] of lines.entries())
      for (let at = line.indexOf('import('); at >= 0; at = line.indexOf('import(', at + 1)) {
         const spec = /^import\(\s*['"]([^'"]+)['"]/.exec(line.slice(at, at + 200))?.[1];
         const before = `${lines[n - 1] ?? ''} ${line.slice(0, at)}`.slice(-90);
         if (spec) later.push({ spec, by: /([\w$]+)\s*(?:\(|=)\s*(?:async\s*)?\(\)\s*=>\s*$/.exec(before)?.[1] ?? '' });
      }
   const found = { now, later };
   read.set(name, found);
   return found;
};
/** Every file reached by ordinary imports, and the way to it. */
const reach = (start: string): Map<string, string | null> => {
   const seen = new Map<string, string | null>([[start, null]]);
   for (const at of seen.keys()) {
      if (!/\.tsx?$/.test(at)) continue;
      for (const spec of importsOf(at).now) {
         const next = file(spec, at);
         if (next && !seen.has(next)) seen.set(next, at);
      }
   }
   return seen;
};
const way = (seen: Map<string, string | null>, at: string) => {
   const out: string[] = [];
   for (let f: string | null | undefined = at; f; f = seen.get(f)) out.push(f);
   return out.join(' < ');
};
const walletFiles = (start: string) => {
   const seen = reach(start);
   return [...seen.keys()]
      .filter((f) => /\.tsx?$/.test(f) && importsOf(f).now.some((spec) => WALLET_PACKAGE.test(spec)))
      .map((f) => way(seen, f));
};

describe('the first script', () => {
   it('has no wallet package in it', () => {
      expect(walletFiles('src/main.tsx')).toEqual([]);
   });

   it('leaves the bar with their next step, for signed-in borrowers only, out of it', () => {
      expect([...reach('src/main.tsx').keys()].filter((f) => /JourneyNudge\.tsx$|NextStepCard\.tsx$|papersStep\.ts$/.test(f))).toEqual([]);
   });

   // 2027-01-02: 31 KB of it was for some people only, and the next addition by anybody would have stopped the build check.
   it.each([
      ['what lies over the pages of somebody signed in', /\/(SignedInExtras|GuestAccountGate|AccountMergeGate|DuplicateAccountGate|OtherAccountCard|NewUserPause\w+)\.tsx$/],
      ['the notices for somebody signed in', /\/(ExpiredLoanRequestNotifier|SocialContactRequiredNotifier|VerifiedCelebrationNotifier|KycDeclinedNotifier)\.tsx$/],
      ['what only a lender sees', /\/(LenderFundingPrompt|LenderHomeScreenPushPrompt|LenderPopupShell)\.tsx$|views\/lender\//],
      ['the screens for Facebook\u2019s browser', /\/(InAppBrowserNotice|OpenInBrowserScreen|MenuGuide|BrowserBadge|LateFilm)\.tsx$/],
      ['the contact card, the Indonesian pages and the friend rewards', /\/ContactLinesCard\.tsx$|views\/indonesia\/|hooks\/useFriendReferrals\.ts$/],
      ['the header and footer of the public pages', /\/(MarketingPageShell|SiteLayout|Footer|Header|UserAvatar)\.tsx$/],
      ['the made-up answers of the preview pages', /previewPages\.tsx$|creditRecordSample\.ts$|lib\/spinWheel\.ts$/]
   ])('leaves out %s', (_what, files) => {
      const seen = reach('src/main.tsx');
      expect([...seen.keys()].filter((f) => files.test(f)).map((f) => way(seen, f))).toEqual([]);
   });

   it('asks for them at the start when this visit can need them, not after the page', () => {
      const app = readFileSync('src/App.tsx', 'utf8');
      const start = app.slice(app.indexOf('if (hasStoredSession()) {'), app.indexOf('const MarketingPageShell'));
      for (const part of ['SignedInExtras', 'InAppBrowserNotice', 'OpenInBrowserScreen']) expect(start).toContain(`void ${part}.preload()`);
   });

   it('loads whatever uses a wallet with walletPage, which brings the wallet stack', () => {
      const wrong: string[] = [];
      let right = 0;
      const look = (from: string, seen = new Set<string>()) => {
         for (const at of reach(from).keys()) {
            if (seen.has(at) || !/\.tsx?$/.test(at)) continue;
            seen.add(at);
            for (const { spec, by } of importsOf(at).later) {
               const page = file(spec, at);
               if (!page || page === 'src/components/WalletStack.tsx') continue;
               if (!walletFiles(page).length) {
                  // It may open something that uses one itself.
                  look(page, seen);
                  continue;
               }
               // The Instant Wallet's own kit: called, never shown, and it keeps its own connection.
               if (page === 'src/lib/web3/openfort/embeddedWallet.ts') continue;
               // Signs one operation, called on a tap; no wallet hook in it.
               if (page === 'src/lib/web3/openfort/wrongNetworkSign.ts') continue;
               if (by === 'walletPage' || by === 'withWalletStack' || (at === 'src/App.tsx' && by === 'loadAdminPanel')) right++;
               else wrong.push(`${at} loads ${page} with ${by || 'import()'}`);
            }
         }
      };
      look('src/main.tsx');
      expect(wrong).toEqual([]);
      expect(right).toBeGreaterThan(20);
      expect(readFileSync('src/App.tsx', 'utf8')).toContain('withWalletStack(loadAdminPanel)');
   }, 60_000);

   it('home does not wait for the wallet: its balance is read once the page is there', () => {
      expect(walletFiles('src/views/dashboard-v2/DashboardV2.tsx')).toEqual([]);
   });

   it('drops an old wallet connection once, in the config, and no WagmiProvider does it again', () => {
      // That it really drops it: savedWalletDropped.test.ts.
      expect(readFileSync('src/config/wagmiConfig.tsx', 'utf8')).toContain('onFinishHydration(dropSavedWallet)');
      for (const at of ['src/components/WalletStack.tsx', 'src/components/providers.tsx'])
         expect(readFileSync(at, 'utf8')).not.toMatch(/<WagmiProvider/);
   });

   it('knows the same chain and money as the wallet config', () => {
      expect(ALLOWED_CHAIN_ID).toBe(wagmi.ALLOWED_CHAIN_ID);
      expect(BASE_USDC_ADDRESS).toBe(wagmi.BASE_USDC_ADDRESS);
      expect(getAllowedChainTokenConfig()).toEqual(wagmi.getAllowedChainTokenConfig());
   });
});

describe('the size check on the built files (scripts/check-first-load.mjs)', () => {
   const build = (extra: string) => {
      const dist = mkdtempSync(path.join(tmpdir(), 'first-load-'));
      mkdirSync(path.join(dist, 'assets'));
      const put = (name: string, text: string) => writeFileSync(path.join(dist, name), text);
      put(
         'index.html',
         '<script type="module" crossorigin src="/assets/index-a.js"></script><link rel="stylesheet" crossorigin href="/assets/index-b.css">'
      );
      put('assets/index-a.js', `import{a as b}from"./shared-c.js";import"./side-d.js";const page=()=>import("./page-e.js");${extra}`);
      put('assets/shared-c.js', 'export const a=1;');
      put('assets/side-d.js', 'console.log(1);');
      put('assets/page-e.js', 'x'.repeat(10));
      put('assets/index-b.css', 'a{color:red}');
      return dist;
   };

   it('counts the first script with what it needs to start, not the pages', () => {
      const { scripts, styles, script } = measure(build(''));
      expect(scripts).toEqual(['assets/index-a.js', 'assets/shared-c.js', 'assets/side-d.js']);
      expect(styles).toEqual(['assets/index-b.css']);
      expect(script).toBeLessThan(1);
   });

   it('fails over the budget and says what to do', () => {
      const run = (dist: string) => spawnSync(process.execPath, ['scripts/check-first-load.mjs', dist], { encoding: 'utf8' });
      expect(run(build('')).status).toBe(0);
      const big = run(build(`/*${randomBytes(BUDGET.script * 1000).toString('hex')}*/`));
      expect(big.status).toBe(1);
      expect(big.stderr).toContain('over its budget');
      expect(big.stderr).toContain('scripts/first-load.mjs');
   });
});
