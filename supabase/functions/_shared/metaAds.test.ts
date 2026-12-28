import { assertEquals, assertRejects, assertThrows } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   ASKS,
   dailyBudgetOf,
   isMetaPicture,
   itemsOf,
   META_VERSION,
   MetaRefused,
   numbersOf,
   phoneOf,
   placeOf,
   posterOf,
   posterPath,
   reachOf,
   readMeta,
   refusalWords,
   rowsOf,
   saneThb,
   whereShown
} from './metaAds.ts';

const KEY = 'EAAtestkeytestkeytestkey';
const raw = (day: string, spend: string, extra: Record<string, unknown> = {}) => ({
   date_start: day,
   date_stop: day,
   spend,
   impressions: '100',
   actions: [
      { action_type: 'link_click', value: '8' },
      { action_type: 'landing_page_view', value: '7' },
      { action_type: 'omni_landing_page_view', value: '7' },
      { action_type: 'complete_registration', value: '3' },
      { action_type: 'offsite_conversion.fb_pixel_complete_registration', value: '3' },
      { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '2' }
   ],
   ...extra
});
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

Deno.test('the same people under two names are counted once', () => {
   assertEquals(numbersOf(raw('2026-03-01', '12.34')), { spend: 12.34, shown: 100, clicks: 8, opened: 7, signups: 3, chats: 2 });
   assertEquals(numbersOf({ spend: '1' }), { spend: 1, shown: 0, clicks: 0, opened: 0, signups: 0, chats: 0 });
});

Deno.test('age and gender come in one answer and each list adds up to the same spend', () => {
   const rows = rowsOf(
      ['age', 'gender'],
      [
         raw('2026-03-01', '0.10', { age: '18-24', gender: 'female' }),
         raw('2026-03-01', '0.20', { age: '18-24', gender: 'male' }),
         raw('2026-03-01', '1.00', { age: '65+', gender: 'unknown' })
      ]
   );
   const of = (kind: string) => rows.filter((row) => row.kind === kind);
   assertEquals(
      of('age').map((r) => [r.key, r.label, r.spend]),
      [
         ['18-24', '18 to 24', 0.3],
         ['65+', '65 and over', 1]
      ]
   );
   assertEquals(
      of('gender').map((r) => [r.key, r.spend]),
      [
         ['female', 0.1],
         ['male', 0.2],
         ['unknown', 1]
      ]
   );
});

Deno.test('phones and places fold into plain groups, days stay apart', () => {
   assertEquals(
      ['android_smartphone', 'android_tablet', 'iphone', 'ipad', 'desktop', 'other'].map((d) => phoneOf(d).key),
      ['android', 'android', 'ios', 'ios', 'desktop', 'unknown']
   );
   assertEquals(whereShown('facebook', 'facebook_reels'), 'Facebook, reels');
   assertEquals(whereShown('facebook', 'feed'), 'Facebook, feed');
   assertEquals(whereShown('audience_network', 'unknown'), 'Other apps');
   const rows = rowsOf(
      ['phone'],
      [
         raw('2026-03-01', '1', { impression_device: 'iphone' }),
         raw('2026-03-01', '2', { impression_device: 'ipad' }),
         raw('2026-03-02', '4', { impression_device: 'iphone' })
      ]
   );
   assertEquals(
      rows.map((r) => [r.day, r.key, r.spend, r.clicks]),
      [
         ['2026-03-01', 'ios', 3, 16],
         ['2026-03-02', 'ios', 4, 8]
      ]
   );
});

Deno.test('places: what Meta leaves out stays empty, not zero', () => {
   const [row] = rowsOf(
      ['place'],
      [
         {
            date_start: '2026-03-01',
            spend: '2.5',
            impressions: '10',
            region: 'Davao Region',
            actions: [{ action_type: 'link_click', value: '4' }]
         }
      ]
   );
   assertEquals(row, {
      day: '2026-03-01',
      kind: 'place',
      key: 'davao',
      label: 'Davao',
      spend: 2.5,
      shown: 10,
      clicks: 4,
      opened: null,
      signups: null,
      chats: null
   });
   assertEquals(
      ['Metro Manila', 'Cordillera Administrative Region', 'Autonomous Region in Muslim Mindanao', 'Bicol Region'].map(
         (r) => placeOf(r).key
      ),
      ['metro manila', 'cordillera', 'bangsamoro', 'bicol']
   );
});

Deno.test('a row without its day or its ad is refused, not saved as something else', () => {
   assertThrows(() => rowsOf(['total'], [{ spend: '1' }]));
   assertThrows(() => rowsOf(['ad'], [raw('2026-03-01', '1')]));
});

Deno.test('the ads keep their campaign number, which is our ad tag', () => {
   const list = [
      raw('2026-03-01', '1', { ad_id: '9', ad_name: 'A', campaign_id: '77', campaign_name: 'C' }),
      raw('2026-03-02', '1', { ad_id: '9', ad_name: 'A new', campaign_id: '77', campaign_name: 'C' })
   ];
   assertEquals(itemsOf(list), [{ id: '9', name: 'A new', campaign_id: '77', campaign: 'C' }]);
});

Deno.test('the budget is counted once, and only for what is running', () => {
   assertEquals(
      dailyBudgetOf(
         [{ id: '1', effective_status: 'ACTIVE', daily_budget: '10000' }],
         [{ campaign_id: '1', effective_status: 'ACTIVE', daily_budget: '5000' }]
      ),
      100
   );
   assertEquals(
      dailyBudgetOf(
         [
            { id: '1', effective_status: 'ACTIVE' },
            { id: '2', effective_status: 'PAUSED', daily_budget: '90000' }
         ],
         [
            { campaign_id: '1', effective_status: 'ACTIVE', daily_budget: '5000' },
            { campaign_id: '1', effective_status: 'PAUSED', daily_budget: '5000' },
            { campaign_id: '2', effective_status: 'ACTIVE', daily_budget: '5000' }
         ]
      ),
      50
   );
});

Deno.test('every question has a version, never the key in the address, and the next page uses the cursor', async () => {
   const seen: string[] = [];
   const get = ((address: string, init: RequestInit) => {
      seen.push(address);
      assertEquals(new Headers(init.headers).get('authorization'), `Bearer ${KEY}`);
      return Promise.resolve(
         seen.length === 1
            ? answer({ data: [{ a: 1 }], paging: { next: `https://graph.facebook.com/x?access_token=${KEY}`, cursors: { after: 'c/2' } } })
            : answer({ data: [{ a: 2 }], paging: { cursors: { after: 'c/3' } } })
      );
   }) as unknown as typeof fetch;
   assertEquals(await readMeta('act_1/insights?fields=spend', KEY, get), [{ a: 1 }, { a: 2 }]);
   assertEquals(seen.length, 2);
   assertEquals(
      seen.every((address) => address.includes(`/${META_VERSION}/`) && !address.includes(KEY)),
      true
   );
   assertEquals(seen[1].includes('after=c%2F2'), true);
});

Deno.test('a refusal is told in our words, without the key', async () => {
   const said = async (body: unknown, status: number) => {
      const err = await assertRejects(
         () => readMeta('act_1/ads', KEY, (() => Promise.resolve(answer(body, status))) as unknown as typeof fetch),
         MetaRefused
      );
      assertEquals((err as Error).message.includes(KEY), false);
      return (err as Error).message;
   };
   assertEquals(
      await said({ error: { code: 190, message: `bad token ${KEY}` } }, 400),
      'The Facebook key stopped working. Make a new one.'
   );
   assertEquals(await said({ error: { code: 17 } }, 400), refusalWords(400, 17));
   assertEquals(await said({ error: { code: 2635 } }, 400), 'Facebook refused the question (code 2635).');
   // A page of HTML, or an answer without a list, is not "no ads".
   assertEquals(await said({}, 200), 'Facebook did not answer.');
   const down = (() => Promise.reject(new Error(KEY))) as unknown as typeof fetch;
   assertEquals(((await assertRejects(() => readMeta('x', KEY, down), MetaRefused)) as Error).message, 'Facebook did not answer.');
});

Deno.test('six questions, one per split', () => {
   assertEquals(
      ASKS.flatMap((ask) => ask.kinds),
      ['total', 'ad', 'age', 'gender', 'place', 'phone', 'where_shown']
   );
   assertEquals([saneThb('31.2'), saneThb(0), saneThb(undefined), saneThb(400)], [31.2, null, null, null]);
});

Deno.test('the poster and its text are found wherever Meta keeps them', () => {
   const picture = posterOf({
      id: '12',
      creative: {
         thumbnail_url: 'https://x.fbcdn.net/small.jpg',
         object_story_spec: {
            link_data: { message: ' Short of cash? ', name: 'A headline', image_hash: 'abc1', call_to_action: { type: 'APPLY_NOW' } }
         }
      }
   });
   assertEquals(picture, {
      id: '12',
      headline: 'A headline',
      words: 'Short of cash?',
      button: 'Apply now',
      hash: 'abc1',
      url: 'https://x.fbcdn.net/small.jpg'
   });
   assertEquals(posterPath(picture), '12/abc1');
   const mixed = posterOf({
      id: '13',
      creative: {
         call_to_action_type: 'NO_BUTTON',
         asset_feed_spec: { bodies: [{ text: 'One' }, { text: 'Two' }], titles: [{ text: 'Title' }], images: [{ hash: 'h2' }] }
      }
   });
   assertEquals([mixed.words, mixed.headline, mixed.button, mixed.hash], ['One', 'Title', null, 'h2']);
   const video = posterOf({
      id: '14',
      creative: { object_story_spec: { video_data: { message: 'V', image_url: 'https://y.fbcdn.net/v/t1/99_n.png?sig=1' } } }
   });
   assertEquals([video.words, posterPath(video)], ['V', '14/99_n']);
   const nothing = posterOf({ id: '15' });
   assertEquals([nothing.words, nothing.headline, nothing.button, posterPath(nothing)], [null, null, null, null]);
   assertEquals(posterPath({ ...picture, id: '../x' }), null);
});

Deno.test('pictures only come from Meta', () => {
   assertEquals(isMetaPicture('https://scontent.xx.fbcdn.net/a.jpg'), true);
   for (const bad of [
      'http://a.fbcdn.net/a.jpg',
      'https://fbcdn.net.evil.com/a',
      'https://evilfbcdn.net/a',
      'https://169.254.169.254/',
      '',
      'x'
   ])
      assertEquals(isMetaPicture(bad), false, bad);
});

Deno.test('reach: different people, and how often each', () => {
   assertEquals(reachOf([{ reach: '200', impressions: '300' }]), { people: 200, times: 1.5 });
   assertEquals(reachOf([]), null);
   assertEquals(reachOf([{ impressions: '5' }]), null);
});
