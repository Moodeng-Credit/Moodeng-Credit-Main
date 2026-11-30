// A test handle: the Playwright harness page sets it to read the running race. The app never sets it.

type Hook = (info: { game: string; core: unknown; live: unknown }) => void;
let hook: Hook | null = null;
export const setDebugHook = (h: Hook | null) => {
   hook = h;
};
export const debugHook: Hook = (info) => hook?.(info);
