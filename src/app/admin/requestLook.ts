// What the rules map is drawn with. Dark classes only: the light admin look remaps them
// (scripts/gen-admin-figma-look.py).
export const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!-outline-offset-2 focus-visible:!outline-[#6b55f7]';
export const LINES = 'border-[#2a1453]';
export const TAP = '!min-h-11 sm:!min-h-9';

/** What went wrong, in the server's own words. */
export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
