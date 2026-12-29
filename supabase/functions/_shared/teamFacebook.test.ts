import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { addFacebookLines, facebookLine, facebookLink, type FacebookPerson, handleForms, mentionsIn, pickPeople } from './teamFacebook.ts';

// Made-up people only (no real borrower data in the repo).
const ana: FacebookPerson = { id: 'u1', username: 'anareyes', email: 'ana@example.com', facebook_name: 'An Rey', messenger_psid: 'c-1' };
const ben: FacebookPerson = { id: 'u2', username: 'ben_t', telegram_username: '@bentg', facebook_name: 'Benny', facebook_profile_url: 'https://facebook.com/benny' };
const noFb: FacebookPerson = { id: 'u3', username: 'nofb' };
// Usernames as sign-up makes them: "<start of the email>-<6 characters>" and "moodeng-<6 characters>".
const lita: FacebookPerson = { id: 'u4', username: 'lita88-4f9a2c', facebook_name: 'Lit Mae', messenger_psid: 'c-4' };
const mia: FacebookPerson = { id: 'u5', username: 'mia.cruz+shop-9b1c3d', facebook_name: 'Mimi C', messenger_psid: 'c-5' };
const phone: FacebookPerson = { id: 'u6', username: 'moodeng-k7m2qp', facebook_name: 'Kay Em', messenger_psid: 'c-6' };
// Someone else, named like the start of lita's username: what the old reading of "@lita88-4f9a2c" found.
const lita88: FacebookPerson = { id: 'u7', username: 'lita88', facebook_name: 'Someone Else', messenger_psid: 'c-7' };
const SEARCH = 'search this name in the Page inbox';

Deno.test('facebookLine: name + how to find the chat, profile when known, nothing without either', () => {
   assertEquals(facebookLine(ana), `👤 Facebook: An Rey — ${SEARCH}`);
   assertEquals(facebookLine(ben), '👤 Facebook: Benny — https://facebook.com/benny');
   assertEquals(
      facebookLine({ id: 'x', messenger_psid: 'c-9' }),
      '👤 Facebook: name not saved — find them in the Page inbox by their own name'
   );
   assertEquals(facebookLine({ id: 'x', facebook_name: 'Solo' }), '👤 Facebook: Solo — no Messenger chat yet');
   assertEquals(facebookLine(noFb), null);
   assertEquals(facebookLine(ana, true), `👤 Facebook (@anareyes): An Rey — ${SEARCH}`);
   assertEquals(facebookLine(lita, true), `👤 Facebook (@lita88-4f9a2c): Lit Mae — ${SEARCH}`);
});

Deno.test('facebookLink: the saved profile only, the id of a linked chat never becomes a link', () => {
   assertEquals(facebookLink(ana), null);
   assertEquals(facebookLink(ben), 'https://facebook.com/benny');
   for (const p of [ana, lita, mia, phone]) assertEquals(/sendpulse|https?:/i.test(facebookLine(p) ?? ''), false);
});

Deno.test('mentionsIn: handles and emails, an email is not a handle', () => {
   assertEquals(mentionsIn('⚠️ Ana · @AnaReyes. (ana@example.com) with @george'), { handles: ['anareyes', 'george'], emails: ['ana@example.com'] });
});

Deno.test('mentionsIn: a username with a dash, a dot or a plus is read whole', () => {
   assertEquals(mentionsIn('📥 New paper from @lita88-4f9a2c').handles, ['lita88-4f9a2c']);
   assertEquals(mentionsIn('Lita (@Lita88-4F9A2C) · $20').handles, ['lita88-4f9a2c']);
   assertEquals(mentionsIn('@mia.cruz+shop-9b1c3d and @moodeng-k7m2qp, both late').handles, ['mia.cruz+shop-9b1c3d', 'moodeng-k7m2qp']);
});

Deno.test('mentionsIn: a full stop or dash that only ends the handle is not part of it', () => {
   assertEquals(mentionsIn('Call @lita88-4f9a2c. Then @anareyes - she paid.').handles, ['lita88-4f9a2c', 'anareyes']);
   assertEquals(mentionsIn('Paid: @ben_t- and @lita88-4f9a2c... and @anareyes.').handles, ['ben_t', 'lita88-4f9a2c', 'anareyes']);
   assertEquals(mentionsIn('@lita88-4f9a2c— late, @anareyes–late').handles, ['lita88-4f9a2c', 'anareyes']);
   assertEquals(mentionsIn('too short: @a- @ab.').handles, []);
});

Deno.test('mentionsIn: an email address is never a handle, with a dash or a plus too', () => {
   assertEquals(mentionsIn('write to lita-88@example.com or mia+shop@mail.example.co.uk'), {
      handles: [],
      emails: ['lita-88@example.com', 'mia+shop@mail.example.co.uk']
   });
   assertEquals(mentionsIn('lita-@example.com, x.@example.org').handles, []);
   assertEquals(mentionsIn('Ana <ana@example.com> (@anareyes)'), { handles: ['anareyes'], emails: ['ana@example.com'] });
});

Deno.test('handleForms: whole first, then without a word glued on with a dash', () => {
   assertEquals(handleForms('anareyes'), ['anareyes']);
   assertEquals(handleForms('lita88-4f9a2c'), ['lita88-4f9a2c', 'lita88']);
   assertEquals(handleForms('lita88-4f9a2c-paid'), ['lita88-4f9a2c-paid', 'lita88-4f9a2c', 'lita88']);
   assertEquals(handleForms('mia.cruz+shop-9b1c3d'), ['mia.cruz+shop-9b1c3d', 'mia.cruz+shop', 'mia.cruz']);
   assertEquals(handleForms('ab-cd'), ['ab-cd']);
});

Deno.test('pickPeople: exact one-account matches only, explicit ids first', () => {
   assertEquals(pickPeople('@anareyes repaid', [ana, ben]).map((p) => p.id), ['u1']);
   assertEquals(pickPeople('lender @bentg', [ana, ben]).map((p) => p.id), ['u2']);
   assertEquals(pickPeople('With: Ana (ana@example.com)', [ana]).map((p) => p.id), ['u1']);
   // ilike's _ wildcard can pull in near-misses; they don't count.
   assertEquals(pickPeople('@benxt', [ben]), []);
   // One handle, two accounts → nobody (a wrong Facebook is worse than none).
   assertEquals(pickPeople('@ben_t', [ben, { ...ana, id: 'u9', telegram_username: 'ben_t' }]), []);
   assertEquals(pickPeople('no mention', [ana, ben], ['u2']).map((p) => p.id), ['u2']);
});

Deno.test('pickPeople: a username with a dash finds its own account, not the one named like its start', () => {
   assertEquals(
      pickPeople('📥 New paper from @lita88-4f9a2c.', [lita, lita88]).map((p) => p.id),
      ['u4']
   );
   assertEquals(
      pickPeople('@lita88 and @lita88-4f9a2c', [lita, lita88]).map((p) => p.id),
      ['u7', 'u4']
   );
   assertEquals(
      pickPeople('@mia.cruz+shop-9b1c3d, @moodeng-k7m2qp', [mia, phone]).map((p) => p.id),
      ['u5', 'u6']
   );
   // A word glued on with a dash: the accounts decide which name was meant.
   assertEquals(
      pickPeople('@anareyes-paid late', [ana, lita]).map((p) => p.id),
      ['u1']
   );
   assertEquals(
      pickPeople('@lita88-4f9a2c-paid', [lita, lita88]).map((p) => p.id),
      ['u4']
   );
   // Two accounts share the whole handle → nobody, and not the shorter name either.
   assertEquals(pickPeople('@lita88-4f9a2c', [lita, { ...ana, id: 'u8', telegram_username: 'lita88-4f9a2c' }, lita88]), []);
   assertEquals(pickPeople('@nobody-4f9a2c', [lita, lita88]), []);
});

Deno.test('addFacebookLines: appends, labels several, never twice', () => {
   assertEquals(addFacebookLines('Hi @anareyes', [ana]), `Hi @anareyes\n\n👤 Facebook: An Rey — ${SEARCH}`);
   const once = addFacebookLines('x', [ana]);
   assertEquals(addFacebookLines(once, [ana]), once);
   assertEquals(addFacebookLines('x', [ana, ben]).split('\n').slice(2), [
      `👤 Facebook (@anareyes): An Rey — ${SEARCH}`,
      '👤 Facebook (@ben_t): Benny — https://facebook.com/benny'
   ]);
   assertEquals(addFacebookLines('x', [noFb]), 'x');
   const long = 'a'.repeat(4090);
   assertEquals(addFacebookLines(long, [ana]), long);
});

Deno.test('a post about someone whose username has a dash gets their Facebook line', () => {
   const text = '📥 New paper from @lita88-4f9a2c';
   assertEquals(addFacebookLines(text, pickPeople(text, [lita, lita88])), `${text}\n\n👤 Facebook: Lit Mae — ${SEARCH}`);
});
