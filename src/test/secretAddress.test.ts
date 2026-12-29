// No private link leaves for PostHog: the real library, its real before_send, on a page whose address is a key.
// Made-up tokens only.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import posthog, { type CaptureResult } from 'posthog-js';
import { afterEach, describe, expect, it } from 'vitest';

import { hideSecretAddresses, holdsKey, holdsKeyOrContact, withoutKeys, withoutKeysOrContacts } from '@/lib/analytics/secretAddress';

const KEY = 'aBcD1234_made-up-token';
const HEX = 'abcdef0123456789'.repeat(2);
const HOST = 'https://moodeng.app';

describe('the key leaves the address, the rest stays', () => {
   it.each([
      [`${HOST}/proof/${KEY}`, `${HOST}/proof/[link]`],
      [`/proof/${KEY}`, '/proof/[link]'],
      [`${HOST}/proof/${KEY}?src=m#top`, `${HOST}/proof/[link]?src=m#top`],
      [`${HOST}/PROOF/${KEY}/`, `${HOST}/PROOF/[link]/`],
      [`${HOST}/send/${KEY}?l=fil`, `${HOST}/send/[link]?l=fil`],
      [`${HOST}/partner/${KEY}`, `${HOST}/partner/[link]`],
      [`${HOST}/screen-interview/${KEY}`, `${HOST}/screen-interview/[link]`],
      [`${HOST}/guide/history/${KEY}?lang=fil`, `${HOST}/guide/history/[link]?lang=fil`],
      [`${HOST}/r/7KQ2-M4XD?src=m`, `${HOST}/r/[link]?src=m`],
      [`${HOST}/fb/MDNG-ABC123?from=fb`, `${HOST}/fb/[link]?from=fb`],
      [`${HOST}/t/${KEY}`, `${HOST}/t/[link]`],
      [`${HOST}/unsubscribe?u=u1&t=${KEY}`, `${HOST}/unsubscribe?u=u1&t=[link]`],
      [`${HOST}/sms-test?t=${KEY}`, `${HOST}/sms-test?t=[link]`],
      [`${HOST}/auth/confirm?token_hash=${KEY}&type=email`, `${HOST}/auth/confirm?token_hash=[link]&type=email`],
      [`${HOST}/auth/line/callback?code=${KEY}&state=xyz`, `${HOST}/auth/line/callback?code=[link]&state=[link]`],
      [`${HOST}/reset-password?code=${KEY}`, `${HOST}/reset-password?code=[link]`],
      [`${HOST}/sign-in#access_token=${KEY}&refresh_token=${KEY}`, `${HOST}/sign-in#access_token=[link]&refresh_token=[link]`],
      [`${HOST}/auth/confirm?token_hash=abc%3D%3Dtail&type=email`, `${HOST}/auth/confirm?token_hash=[link]&type=email`],
      [`${HOST}/company#madeupsecret`, `${HOST}/company#[link]`],
      [`${HOST}/dashboard?fbcode=MDNG-ABC123`, `${HOST}/dashboard?fbcode=[link]`],
      [`${HOST}/sign-up?ps=${KEY}`, `${HOST}/sign-up?ps=[link]`],
      [`${HOST}/sign-in?next=%2Fproof%2F${KEY}`, `${HOST}/sign-in?next=%2Fproof%2F[link]`],
      [
         `https://x.supabase.co/storage/v1/object/proof-requests/${HEX}/work/a.jpg`,
         'https://x.supabase.co/storage/v1/object/proof-requests/[link]/work/a.jpg'
      ],
      [
         `https://x.supabase.co/storage/v1/object/sign/pre-screenings/${HEX}/q1.wav?token=${KEY}`,
         'https://x.supabase.co/storage/v1/object/sign/pre-screenings/[link]/q1.wav?token=[link]'
      ],
      [
         `https://x.supabase.co/storage/v1/object/income-docs/ana/link-${HEX.slice(0, 24)}/a.jpg`,
         'https://x.supabase.co/storage/v1/object/income-docs/ana/link-[link]/a.jpg'
      ],
      ['https://m.me/123?ref=MDNG-ABC123', 'https://m.me/123?ref=[link]'],
      [`a:href="/proof/${KEY}"nth-child="1";div`, 'a:href="/proof/[link]"nth-child="1";div']
   ])('%s', (address, out) => {
      expect(withoutKeys(address)).toBe(out);
      // a second time changes nothing
      expect(withoutKeys(out)).toBe(out);
   });

   it.each([
      `${HOST}/sign-up?code=ANA10`,
      `${HOST}/request-board?continue=1`,
      `${HOST}/admin/proof-requests`,
      `${HOST}/admin/pre-screenings/12345678-1234-4123-8123-123456789012`,
      `${HOST}/screen/TEAM1`,
      `${HOST}/user/ana.r`,
      `${HOST}/repay/abc`,
      'https://x.supabase.co/functions/v1/send-otp',
      'proof_link_shown'
   ])('stays as it is: %s', (address) => expect(withoutKeys(address)).toBe(address));
});

describe('emails and phone numbers in an address', () => {
   it.each([
      [`${HOST}/auth/verify-code?email=ana%40example.com&next=%2Fdashboard`, `${HOST}/auth/verify-code?email=[contact]&next=%2Fdashboard`],
      [`${HOST}/auth/verify-code?phone=%2B639170000000`, `${HOST}/auth/verify-code?phone=[contact]`],
      [`${HOST}/sign-up?email=ana@example.com`, `${HOST}/sign-up?email=[contact]`],
      [
         `${HOST}/sign-in?next=%2Fsign-up%3Femail%3Dana%2540example.com%26a%3D1`,
         `${HOST}/sign-in?next=%2Fsign-up%3Femail%3D[contact]%26a%3D1`
      ]
   ])('%s', (address, out) => {
      expect(withoutKeysOrContacts(address)).toBe(out);
      expect(withoutKeysOrContacts(out)).toBe(out);
      expect([holdsKey(address), holdsKeyOrContact(address), holdsKeyOrContact(out)]).toEqual([false, true, false]);
   });

   it('goes from the address, stays where it is meant to be (their own email on the person)', () => {
      const out = hideSecretAddresses({
         uuid: 'u',
         event: '$pageview',
         properties: { token: 't', $current_url: `${HOST}/auth/verify-code?email=ana%40example.com`, method: 'email' },
         $set: { email: 'ana@example.com' }
      });
      expect(out?.properties).toMatchObject({ $current_url: `${HOST}/auth/verify-code?email=[contact]`, method: 'email' });
      expect(out?.$set).toEqual({ email: 'ana@example.com' });
   });
});

describe('PostHog itself', () => {
   afterEach(() => window.history.replaceState(null, '', '/'));

   it('page view, our own events, the person’s first page and the heatmap: no key in anything that would be sent', () => {
      window.history.replaceState(null, '', `/proof/${KEY}`);
      const out: CaptureResult[] = [];
      const raw: CaptureResult[] = [];
      const ph = posthog.init(
         'phc_made_up',
         {
            api_host: 'https://posthog.invalid',
            persistence: 'memory',
            autocapture: false,
            capture_pageview: false,
            capture_pageleave: false,
            disable_session_recording: true,
            advanced_disable_flags: true,
            disable_external_dependency_loading: true,
            person_profiles: 'always',
            opt_out_useragent_filter: true,
            // the last one keeps what would have been sent, and sends nothing
            before_send: [
               (e) => {
                  if (e) raw.push(structuredClone(e));
                  return e;
               },
               hideSecretAddresses,
               (e) => {
                  if (e) out.push(e);
                  return null;
               }
            ]
         },
         'secret_address_test'
      );
      ph.capture('$pageview', { $current_url: window.location.href });
      ph.capture('proof_link_pick', { place: 'proof_link', item: 'work', files: 1 });
      ph.capture('$$heatmap', { $heatmap_data: { [window.location.href]: [{ x: 1, y: 2 }] } });
      ph.capture('$set', { $set: { last_page: window.location.href }, $set_once: { first_page: window.location.href } });

      expect(out.map((e) => e.event)).toEqual(['$pageview', 'proof_link_pick', '$$heatmap', '$set']);
      // the library did put the key there …
      expect(raw.every((e) => JSON.stringify(e).includes(KEY))).toBe(true);
      expect(JSON.stringify(raw[0].$set_once ?? raw[0].properties.$set_once)).toContain(KEY);
      // … and none is left
      expect(JSON.stringify(out)).not.toContain(KEY);
      expect(out[1].properties.$pathname).toBe('/proof/[link]');
      expect(out[1].properties).toMatchObject({ place: 'proof_link', item: 'work', files: 1, token: 'phc_made_up' });
      expect(Object.keys(out[2].properties.$heatmap_data)[0]).toMatch(/\/proof\/\[link\]$/);
      expect(out[0].timestamp).toEqual(raw[0].timestamp);
   });

   it('leaves the packed frames of a recording as they are, and lets a dropped event stay dropped', () => {
      const frames = [{ type: 3, data: `/proof/${KEY}` }];
      const out = hideSecretAddresses({
         uuid: 'u',
         event: '$snapshot',
         properties: { token: 't', $snapshot_data: frames, $lib_page: `/send/${KEY}` }
      });
      expect(out?.properties.$snapshot_data).toBe(frames);
      expect(out?.properties.$lib_page).toBe('/send/[link]');
      expect(hideSecretAddresses(null)).toBeNull();
   });

   it('is switched on in main.tsx, for events and for the addresses in a recording', () => {
      const main = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8');
      expect(main).toMatch(/before_send: \[dropSyntheticExceptions, hideSecretAddresses\]/);
      expect(main).toMatch(/data\.name = withoutKeysOrContacts\(data\.name\)/);
      expect(main).toMatch(/maskAttributeFn: maskReplayAttribute/);
      expect(main).toMatch(/maskInputOptions: REPLAY_INPUT_KINDS,\s+(\/\/.*\s+)?maskInputFn: maskReplayInput/);
   });
});
