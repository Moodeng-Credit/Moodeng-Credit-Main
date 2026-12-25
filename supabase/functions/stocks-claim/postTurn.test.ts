import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { postTurn, UNVERIFIED_POSTS_PER_HOUR as LIMIT } from './postTurn.ts';

Deno.test('posts up to the limit, says that posts pause, then stays quiet; not known = post', () => {
   assertEquals([null, 1, LIMIT, LIMIT + 1, LIMIT + 2].map(postTurn), ['post', 'post', 'post', 'notice', 'quiet']);
});
