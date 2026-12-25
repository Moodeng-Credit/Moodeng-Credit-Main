// Every claim is saved; only the Discord posts for typed, unverified handles pause in a flood.
// No limit per address: many phones in the Philippines share one.
export const UNVERIFIED_POSTS_PER_HOUR = 60;

/** `saved` = typed-handle claims in the hour up to and including this one. Not known = post, as always. */
export const postTurn = (saved: number | null): 'post' | 'notice' | 'quiet' => {
   if (saved === null || saved <= UNVERIFIED_POSTS_PER_HOUR) return 'post';
   return saved === UNVERIFIED_POSTS_PER_HOUR + 1 ? 'notice' : 'quiet';
};
