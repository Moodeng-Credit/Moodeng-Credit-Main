import type { Plugin } from 'vite';

// Every page is its own file (App.tsx), so without help a phone would fetch the main file, run it, and only then learn
// which page file it needs. This puts a tiny script in index.html that knows it from the address and asks for the
// page's files at the same time as the main one. A page missing from this list still works; it just starts later.

/** Address → the name of its page in App.tsx. The most opened pages (PostHog, December 2026). */
export const PRELOADED_ROUTES: Record<string, string> = {
   '/sign-in': 'Login',
   '/sign-up': 'SignUp',
   '/auth/verify-code': 'AuthVerifyCode',
   '/forgot-password': 'ForgotPassword',
   '/screen': 'PreScreeningPage',
   '/onboarding/connect': 'ConnectBeforeKycPage',
   '/dashboard': 'DashboardV2',
   '/request-board': 'RequestBoard',
   '/repay': 'RepayRoute',
   '/withdraw': 'WithdrawRoute',
   '/documents': 'DocumentsPage',
   '/history': 'TransactionHistory',
   '/account': 'Account',
   '/account/settings': 'AccountSettings',
   '/account-restricted': 'AccountRestrictedPage',
   '/affiliate': 'AffiliateDashboardPage',
   '/lender/dashboard': 'LenderDashboard'
};

/** Page name → the file App.tsx loads it from, e.g. Login → src/app/sign-in/page. */
export const pageSources = (appSource: string): Record<string, string> =>
   Object.fromEntries(
      [...appSource.matchAll(/const (\w+) = \/\* @__PURE__ \*\/ (?:lazyPage|walletPage)\(\(\) =>\s*import\('@\/([^']+)'\)/g)].map((m) => [
         m[1],
         `src/${m[2]}`
      ])
   );

/** The pages that bring the wallet stack (src/lib/walletPage.tsx): its files are asked for with theirs. */
const WALLET_STACK = 'src/components/WalletStack';
const usesWallet = (appSource: string, page: string) => new RegExp(`const ${page} = [^\\n]*walletPage\\(`).test(appSource);

type Chunk = {
   type: string;
   isEntry?: boolean;
   imports?: string[];
   moduleIds?: string[];
   isDynamicEntry?: boolean;
   facadeModuleId?: string | null;
   /** What Vite notes down: the style files that come with this one. */
   viteMetadata?: { importedCss?: Set<string> };
};

/** The start of the app. A dictionary (scripts/stableChunks.ts) is a file with an address of its own too, and is no start. */
const isStart = (chunk: Chunk) => Boolean(chunk.isEntry) && !chunk.facadeModuleId?.includes('/src/i18n/coverage/');

const withImports = (start: string, bundle: Record<string, Chunk>, seen = new Set<string>()): Set<string> => {
   if (seen.has(start) || bundle[start]?.type !== 'chunk') return seen;
   seen.add(start);
   for (const next of bundle[start].imports ?? []) withImports(next, bundle, seen);
   return seen;
};

/** Address → the files its page needs beyond the ones every page loads. */
export const routeFiles = (bundle: Record<string, Chunk>, appSource: string): Record<string, string[]> => {
   const sources = pageSources(appSource);
   const names = Object.keys(bundle);
   const everyPage = new Set(names.filter((name) => isStart(bundle[name])).flatMap((name) => [...withImports(name, bundle)]));
   const fileHolding = (source: string, route: string) => {
      const isIt = (id?: string | null) =>
         (id ?? '')
            .replace(/\\/g, '/')
            .replace(/\.(tsx|ts)$/, '')
            .endsWith(`/${source}`);
      const chunk = names.find((name) => isIt(bundle[name].facadeModuleId)) ?? names.find((name) => (bundle[name].moduleIds ?? []).some(isIt));
      if (!chunk) throw new Error(`routePreloads: no built file holds ${source} (for ${route})`);
      return chunk;
   };
   const everyPageStyles = new Set([...everyPage].flatMap((name) => [...(bundle[name].viteMetadata?.importedCss ?? [])]));
   const out: Record<string, string[]> = {};
   for (const [route, page] of Object.entries(PRELOADED_ROUTES)) {
      const source = sources[page];
      if (!source) throw new Error(`routePreloads: App.tsx has no lazyPage called ${page} (for ${route})`);
      const wanted = [source, ...(usesWallet(appSource, page) ? [WALLET_STACK] : [])];
      const scripts = [...new Set(wanted.flatMap((file) => [...withImports(fileHolding(file, route), bundle)]))].filter((name) => !everyPage.has(name));
      // Their style files too: the page is not shown before those are in, and the app would only ask for them once it runs.
      const styles = new Set(scripts.flatMap((name) => [...(bundle[name].viteMetadata?.importedCss ?? [])]).filter((name) => !everyPageStyles.has(name)));
      out[route] = [...styles, ...scripts];
   }
   return out;
};

/** The script for index.html. Files are listed once and pointed at by number, to keep it small. */
export const preloadScript = (routes: Record<string, string[]>, base = '/'): string => {
   const files = [...new Set(Object.values(routes).flat())];
   const byNumber = Object.fromEntries(Object.entries(routes).map(([route, names]) => [route, names.map((name) => files.indexOf(name))]));
   return `(function(){var f=${JSON.stringify(files)},r=${JSON.stringify(byNumber)},p=location.pathname.replace(/\\/+$/,'').replace(/^\\/screen\\/[^/]+$/,'/screen');(r.hasOwnProperty(p)?r[p]:[]).forEach(function(i){var l=document.createElement('link');if(/\\.css$/.test(f[i])){l.rel='preload';l.as='style'}else l.rel='modulepreload';l.crossOrigin='';l.href=${JSON.stringify(base)}+f[i];document.head.appendChild(l)})})();`;
};

export const routePreloadsPlugin = (readApp: () => string): Plugin => ({
   name: 'route-preloads',
   apply: 'build',
   transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
         if (!ctx.bundle) return html;
         const script = preloadScript(routeFiles(ctx.bundle as unknown as Record<string, Chunk>, readApp()));
         // After the stylesheet, on purpose: a script there can't run until the stylesheet is in, so these files never
         // compete with it for a slow line. (The browser's "first paint" number reads later on these pages than what
         // people see: it misses the hippo fading in and waits for the font. Filmed: hippo at 2.8 s, 3.0 s before.)
         return { html, tags: [{ tag: 'script', children: script, injectTo: 'head' }] };
      }
   }
});
