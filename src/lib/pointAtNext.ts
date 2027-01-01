const reduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The step's own button: purple, or Messenger's blue on the steps that open Messenger (a link there). */
const NEXT = 'button[class*="bg-[#6b55f7]"], button[class*="bg-[#0866FF]"], a[class*="bg-[#0866FF]"], [data-next-step]';

/**
 * Her words or her picture were tapped, which do nothing by themselves: the step's own button comes into view and moves a
 * little, so nobody taps her again and again. It never presses the button.
 */
export function pointAtNext(from: Element): void {
   let box: Element | null = from.parentElement;
   for (let up = 0; box && up < 8; up += 1, box = box.parentElement) {
      const next = [...box.querySelectorAll<HTMLElement>(NEXT)].find((b) => !(b as HTMLButtonElement).disabled && !from.contains(b));
      if (!next) continue;
      next.scrollIntoView?.({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
      if (!reduced())
         next.animate?.([{ transform: 'none' }, { transform: 'translateY(-5px)' }, { transform: 'none' }, { transform: 'translateY(-3px)' }, { transform: 'none' }], {
            duration: 620,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
         });
      return;
   }
}
