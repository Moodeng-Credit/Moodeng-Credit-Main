// The Gemini model every pre-screening call uses (its own file so geminiPreScreen.ts and prescreenV2.ts
// can both import it without importing each other in a circle).
export const GEMINI_MODEL = 'gemini-3.8-flash';
// Smaller, cheaper Gemini models, for the Test lab's photo reader only: nothing live reads with them.
export const GEMINI_LITE_31 = 'gemini-3.1-flash-lite';
export const GEMINI_LITE_35 = 'gemini-3.5-flash-lite';
