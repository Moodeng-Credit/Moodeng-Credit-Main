import { assertEquals, assertThrows } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   clipWarnings,
   gradeWithGemini,
   lyingDown,
   parseGeminiJson,
   SETTING_CUT_MAX,
   settingCut,
   settingIssues,
   toClipCheck,
   toIncomeRead
} from './geminiPreScreen.ts';

Deno.test('toIncomeRead: unreadable keeps the reason, drops the type', () => {
   const r = toIncomeRead({ readable: false, problem: 'Blurry photo', doc_type: 'payslip' });
   assertEquals(r?.readable, false);
   assertEquals(r?.problem, 'Blurry photo');
   assertEquals(r?.doc_type, null);
});

Deno.test('toIncomeRead: numbers from strings, unknown type → other, warnings capped', () => {
   const r = toIncomeRead({
      readable: true,
      doc_type: 'crypto_wallet',
      monthly_income_usd: '210.5',
      months_covered: 1,
      transactions: 7.4,
      warnings: ['a', '', 3, 'b']
   });
   assertEquals(r?.doc_type, 'other');
   assertEquals(r?.monthly_income_usd, 210.5);
   assertEquals(r?.transactions, 7);
   assertEquals(r?.warnings, ['a', 'b']);
   assertEquals(toIncomeRead(null), null);
});

Deno.test('clipWarnings: only what is clearly off', () => {
   assertEquals(clipWarnings(null), []);
   assertEquals(clipWarnings(toClipCheck({ person_visible: true, one_person: true, live_person: true, reading: false, note: 'ok' })), []);
   assertEquals(clipWarnings(toClipCheck({ person_visible: false, reading: true, one_person: null })), [
      'no face on camera',
      'reading from a script'
   ]);
});

Deno.test('toClipCheck: setting fields only take known values', () => {
   const c = toClipCheck({ light: 'Dark', place: 'car', posture: 'lying', sound: 'poor', moving: 'yes', serious: false });
   assertEquals([c?.light, c?.place, c?.posture, c?.sound, c?.moving, c?.serious], ['dark', null, 'lying', 'poor', null, false]);
});

Deno.test('settingIssues: a normal clip at home costs nothing', () => {
   assertEquals(settingIssues(null), []);
   assertEquals(settingIssues(toClipCheck({ light: 'dim', place: 'indoors', posture: 'sitting', sound: 'ok', serious: true })), []);
});

Deno.test('settingCut: each issue once across clips, riding beats parked, job video skipped, lying not in points', () => {
   const seen = {
      intro: toClipCheck({ light: 'dark', posture: 'lying' }),
      q2: toClipCheck({ light: 'dark', place: 'vehicle', moving: false }),
      q3: toClipCheck({ place: 'vehicle', moving: true }),
      q4: toClipCheck({ place: 'outdoors' }),
      job_video: toClipCheck({ place: 'outdoors', sound: 'poor', posture: 'lying' })
   };
   const cut = settingCut(seen, new Set(['job_video']));
   assertEquals(cut.reasons, ['too dark to see them', 'recorded while riding', 'outside']);
   assertEquals(cut.points, 4 + 5 + 2);
   assertEquals(settingCut({ a: toClipCheck({ place: 'outdoors' }) }), { points: 2, reasons: ['outside'] });
   assertEquals(settingCut({}), { points: 0, reasons: [] });
});

Deno.test('settingCut: capped', () => {
   const c = settingCut({ a: toClipCheck({ light: 'dark', place: 'vehicle', moving: true, sound: 'poor', serious: false }) });
   assertEquals(c.points, SETTING_CUT_MAX);
});

Deno.test('lyingDown: any counted clip, not the job video', () => {
   assertEquals(lyingDown({ a: toClipCheck({ posture: 'sitting' }), b: toClipCheck({ posture: 'lying' }) }), true);
   assertEquals(lyingDown({ job_video: toClipCheck({ posture: 'lying' }) }, new Set(['job_video'])), false);
   assertEquals(lyingDown({ a: null }), false);
});

Deno.test('settingIssues: a messy room they did not bother about costs points', () => {
   assertEquals(settingCut({ a: toClipCheck({ messy: true, place: 'indoors' }) }), {
      points: 4,
      reasons: ["messy room they didn't bother about"]
   });
   assertEquals(settingIssues(toClipCheck({ messy: false, place: 'indoors' })), []);
});

Deno.test('parseGeminiJson: good JSON as is; a dropped comma between properties is put back', () => {
   assertEquals(parseGeminiJson('{"a": 1}'), { a: 1 } as never);
   const broken = '{\n  "summary": "Works at KFC."\n  "repay_chance": 80,\n  "flags": []\n  "reasons": ["x"]\n}';
   assertEquals(parseGeminiJson(broken), { summary: 'Works at KFC.', repay_chance: 80, flags: [], reasons: ['x'] } as never);
   // Commas inside a string are never touched.
   assertEquals(parseGeminiJson('{"note": "said \\"hi\\"\\n"}'), { note: 'said "hi"\n' } as never);
   assertThrows(() => parseGeminiJson('not json at all'));
});

type Sent = { parts: Array<{ text?: string; inlineData?: { mimeType: string } }> };
const stubGemini = async (replies: string[], run: (sent: Sent[]) => Promise<void>) => {
   const real = globalThis.fetch;
   const sent: Sent[] = [];
   let n = 0;
   globalThis.fetch = ((_url: unknown, init?: { body?: string }) => {
      sent.push(JSON.parse(init?.body ?? '{}').contents[0]);
      const text = replies[Math.min(n++, replies.length - 1)];
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 }));
   }) as typeof fetch;
   try {
      await run(sent);
   } finally {
      globalThis.fetch = real;
   }
};
const intro = { id: 'intro', text: 'Introduce yourself in English.' };
const good = JSON.stringify({
   answers: [{ q: 'intro', transcript: 'Hi, my name is Ana.', seen: null, score: 8, note: 'ok' }],
   flags: [],
   summary: 's'
});

Deno.test('gradeWithGemini: an intro with only its sound (video never uploaded) is sent as audio and heard', async () => {
   await stubGemini([good], async (sent) => {
      const r = await gradeWithGemini('k', {
         name: 'Ana',
         questions: [intro],
         answers: [{ q: 'intro', text: null, video: null, audio: { mime: 'audio/wav', bytes: new Uint8Array([1, 2, 3]) } }],
         incomeFiles: [],
         examples: []
      });
      assertEquals(r.transcripts.intro, 'Hi, my name is Ana.');
      assertEquals(r.seen.intro, null);
      assertEquals(
         sent[0].parts.some((p) => p.inlineData?.mimeType === 'audio/wav'),
         true
      );
      assertEquals(sent[0].parts[0].text?.includes('sound only'), true);
   });
});

Deno.test('gradeWithGemini: a reply that is not JSON is asked for once more instead of dropping to the backup grader', async () => {
   await stubGemini(['{"answers": [ oops', '{"answers": [ oops', '{"answers": [ oops', good], async (sent) => {
      const r = await gradeWithGemini('k', {
         name: 'Ana',
         questions: [intro],
         answers: [{ q: 'intro', text: null, video: { mime: 'video/mp4', bytes: new Uint8Array([1]) } }],
         incomeFiles: [],
         examples: []
      });
      assertEquals(r.transcripts.intro, 'Hi, my name is Ana.');
      assertEquals(sent.length, 6);
   });
});
