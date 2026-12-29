import { Component, type ComponentProps, type ComponentType, lazy, type ReactNode, useState } from 'react';

import { isStaleChunkError, keepOpeningPage, type PageRetryState, reloadFresh, reloadIfNewBuild, trackPageLoad } from '@/lib/staleChunkReload';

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

type BoundaryProps = { children: ReactNode; address?: string };
type BoundaryState = { failed: boolean; retry: PageRetryState; address?: string };

/** A page file that would not load: reload if the site has a newer version, then keep opening it for about a minute
 *  ("One moment…"). No signal, or still shut after that: say so with one button. Going to another address clears it. */
export class PageLoadBoundary extends Component<BoundaryProps, BoundaryState> {
   state: BoundaryState = { failed: false, retry: 'trying', address: this.props.address };
   private stopRetrying: (() => void) | null = null;
   private round = 0;

   static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): BoundaryState | null {
      return props.address === state.address ? null : { failed: false, retry: 'trying', address: props.address };
   }

   static getDerivedStateFromError(error: unknown): Pick<BoundaryState, 'failed'> {
      // Anything else is a real bug in a page: let it through, as before.
      if (!isPageLoadError(error)) throw error;
      return { failed: true };
   }

   componentDidCatch() {
      forgetFailedPages();
      this.stop();
      const round = this.round;
      void reloadIfNewBuild().then((reloading) => {
         // They may have gone to another page while we asked.
         if (reloading || round !== this.round) return;
         this.stopRetrying = keepOpeningPage((retry) => round === this.round && this.setState({ retry }));
      });
   }

   componentDidUpdate(before: BoundaryProps) {
      if (before.address !== this.props.address && !this.state.failed) this.stop();
   }

   componentWillUnmount() {
      this.stop();
   }

   private stop() {
      this.round += 1;
      this.stopRetrying?.();
      this.stopRetrying = null;
   }

   render() {
      if (!this.state.failed) return this.props.children;
      const trying = this.state.retry === 'trying';
      return (
         <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6 text-center" role="alert">
            <img alt="" className="h-28 w-28 object-contain" height={112} src="/hippos/loadstory/frame-a.webp" width={112} />
            {trying ? (
               <>
                  <p className="text-[22px] font-bold leading-[28px] text-md-heading">One moment…</p>
                  <p className="max-w-xs text-md-b1 text-md-neutral-1500">We are getting the newest version of Moodeng. This page opens by itself.</p>
                  <span aria-hidden="true" className="size-7 animate-spin rounded-full border-[3px] border-md-primary-900 border-t-transparent" />
               </>
            ) : (
               <>
                  <p className="max-w-xs text-md-b1 text-md-neutral-1500">Could not reach the server. Check your connection and try again.</p>
                  <button
                     className="min-h-[48px] rounded-full bg-md-primary-900 px-8 text-md-b1 font-semibold text-white"
                     onClick={reloadFresh}
                     type="button"
                  >
                     Try again
                  </button>
               </>
            )}
         </div>
      );
   }
}

export const isPageLoadError = (error: unknown) =>
   isStaleChunkError(error instanceof Error ? error.message : error) ||
   /unable to preload css/i.test(error instanceof Error ? error.message : String(error));
