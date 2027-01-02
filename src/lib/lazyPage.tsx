import { Component, type ComponentProps, type ComponentType, lazy, type ReactElement, type ReactNode, useState } from 'react';

import { isStaleChunkError, reloadIfNewBuild, trackPageLoad } from '@/lib/staleChunkReload';

// Pages that load when they are opened, each from its own file (App.tsx).

const RETRY_AFTER_MS = 800;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Asks for the file, and once more after a moment: one dropped request on mobile data is common. */
export const loadWithRetry = <T,>(load: () => Promise<T>, retryAfterMs = RETRY_AFTER_MS): Promise<T> =>
   trackPageLoad(async () => {
      try {
         return await load();
      } catch {
         await wait(retryAfterMs);
         return await load();
      }
   });

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- pages take any props; each caller keeps its own type
type AnyPage = ComponentType<any>;
export type LazyPage<T extends AnyPage> = ComponentType<ComponentProps<T>> & { preload: () => Promise<void> };

// What to forget once a failed load has been shown, so opening the page again asks the network again.
const failedPages = new Set<() => void>();
/** Call it where a failed page is caught (componentDidCatch): never earlier, or the loading screen starts over for good. */
export const forgetFailedPages = () => {
   failedPages.forEach((forget) => forget());
   failedPages.clear();
};

/**
 * React.lazy, plus:
 *  - preload(): fetch the file early. It never throws and never reloads the page.
 *  - a page whose file is already here shows at once, with no loading screen in between.
 *  - a failed load is not remembered, so the next try asks the network again.
 */
export function lazyPage<T extends AnyPage>(load: () => Promise<{ default: T }>): LazyPage<T> {
   let ready: T | null = null;
   let pending: Promise<{ default: T }> | null = null;
   // Kept outside the component: React throws a page's first render away while it waits, so a loader made in there
   // would start over after every failure and the loading screen would never end.
   let waiting: AnyPage | null = null;
   const fetchPage = () => {
      pending ??= loadWithRetry(load).then(
         (module) => {
            ready = module.default;
            return module;
         },
         (error: unknown) => {
            pending = null;
            failedPages.add(() => (waiting = null));
            throw error;
         }
      );
      return pending;
   };

   function Page(props: ComponentProps<T>) {
      // Chosen once per mount: swapping it later would throw away what the person typed.
      // eslint-disable-next-line react/hook-use-state -- never set again, on purpose
      const [Shown] = useState<AnyPage>(() => ready ?? (waiting ??= lazy(fetchPage)));
      return <Shown {...props} />;
   }
   Page.preload = () =>
      fetchPage().then(
         () => undefined,
         () => undefined
      );
   return Page;
}

/**
 * What stands around some pages (the header and footer of the public ones), from a file of its own. The page inside it is asked for at the same
 * moment: otherwise it would be asked for only once the shell is in.
 */
export function lazyShell(load: () => Promise<{ default: ComponentType<{ children: ReactNode }> }>) {
   const Shell: ComponentType<{ children: ReactNode }> = lazyPage(load);
   return function ShellWithPage({ children }: { children: ReactElement }) {
      void (children.type as Partial<LazyPage<AnyPage>>).preload?.();
      return <Shell>{children}</Shell>;
   };
}

type BoundaryProps = { children: ReactNode; address?: string };
type BoundaryState = { failed: boolean; address?: string };

/** A page file that would not load: reload if the site has a newer version, otherwise say so with one button. Going
 *  to another address clears it. */
export class PageLoadBoundary extends Component<BoundaryProps, BoundaryState> {
   state: BoundaryState = { failed: false, address: this.props.address };

   static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): BoundaryState | null {
      return props.address === state.address ? null : { failed: false, address: props.address };
   }

   static getDerivedStateFromError(error: unknown): Pick<BoundaryState, 'failed'> {
      // Anything else is a real bug in a page: let it through, as before.
      if (!isPageLoadError(error)) throw error;
      return { failed: true };
   }

   componentDidCatch() {
      forgetFailedPages();
      void reloadIfNewBuild();
   }

   render() {
      if (!this.state.failed) return this.props.children;
      return (
         <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6 text-center" role="alert">
            <img alt="" className="h-28 w-28 object-contain" height={112} src="/hippos/loadstory/frame-a.webp" width={112} />
            <p className="max-w-xs text-md-b1 text-md-neutral-1500">Could not reach the server. Check your connection and try again.</p>
            <button
               className="min-h-[48px] rounded-full bg-md-primary-900 px-8 text-md-b1 font-semibold text-white"
               onClick={() => window.location.reload()}
               type="button"
            >
               Try again
            </button>
         </div>
      );
   }
}

export const isPageLoadError = (error: unknown) =>
   isStaleChunkError(error instanceof Error ? error.message : error) ||
   /unable to preload css/i.test(error instanceof Error ? error.message : String(error));
