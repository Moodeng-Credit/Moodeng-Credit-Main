// A test handle: the Playwright harness page sets it to read the running race. The app never sets it.
// `boxes` = what the renderer drew this frame (logical field units); `fit` = how the field maps to the screen.

export type DebugBox = { n: string; x: number; y: number; w: number; h: number };
export type DebugFit = { ox: number; oy: number; k: number };
type Hook = (info: { game: string; core: unknown; sim: unknown; boxes?: () => DebugBox[]; fit?: () => DebugFit }) => void;
let hook: Hook | null = null;
export const setDebugHook = (h: Hook | null) => {
   hook = h;
};
export const debugHook: Hook = (info) => hook?.(info);
