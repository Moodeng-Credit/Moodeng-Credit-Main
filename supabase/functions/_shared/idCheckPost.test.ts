import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { idCheckPost } from './diditNotifications.ts';

Deno.test('ID check post: who and what happened in the first line, no computer ids', () => {
   const ana = { display_name: 'Ana Test', username: 'anatest', email: 'phone_0a1b2c@moodeng.app' };
   assertEquals(idCheckPost('✅ Approved — user is now verified', ana), { title: '🪪 ID check — ✅ Approved · Ana Test (@anatest)', reason: null });
   assertEquals(idCheckPost('⚠️ Not Started', { ...ana, display_name: null }).title, '🪪 ID check — ⚠️ Not Started · @anatest');
   assertEquals(idCheckPost('❌ Declined — Document expired — photo blurry', { ...ana, email: 'ana@example.com' }), {
      title: '🪪 ID check — ❌ Declined · Ana Test (@anatest) · ana@example.com',
      reason: 'Document expired — photo blurry'
   });
   assertEquals(idCheckPost('👀 IN MANUAL REVIEW — check the Didit dashboard to expedite', ana).title, '🪪 ID check — 👀 IN MANUAL REVIEW · Ana Test (@anatest)');
   assertEquals(idCheckPost('🚫 Duplicate face — blocked', null), { title: '🪪 ID check — 🚫 Duplicate face, blocked · no name saved', reason: null });
});
