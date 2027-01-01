import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import {
   daySigns,
   oncePerRow,
   aiLineHits,
   benchScore,
   checkPhotosForGambling,
   chunk,
   cleanLine,
   gamblingInLines,
   gamblingMerchantsFrom,
   gamblingName,
   gamblingNotCheckedLine,
   gamblingRedFlag,
   keepEarlierGambling,
   LINES_PROMPT,
   photoMark,
   salvageLines,
   scanForGambling,
   scannedPdfNames,
   summarizeGambling,
   toAiLines,
   toPesos
} from './statementGambling.ts';
import { GAMBLING_SEED } from './intakeInterviewSignals.ts';
import { plainRedFlags } from './preScreeningAsk.ts';

// Lines shaped like a GCash PDF history (made up, no real account numbers).
const GCASH = [
   '2026-10-31 09:44 PM Payment to ArionPlay 1234567890123 120.00 0.52',
   '2026-11-01 11:06 PM Payment to Gamezone OLWP 1234567890123 811.00 0.52',
   '2026-11-01 11:21 PM Received GCash from Gamemaster Integrated Inc_GameZone FDS CI 1234567890123 160.00 160.52',
   '2026-11-02 08:20 AM Received GCash from PayMongo with account ending in 2824 and',
   '2026-11-02 09:00 AM Transfer from 09171234567 to 09181234567 1234567890123 610.00 80.52',
   '2026-11-03 07:10 PM Payment to BINGO PLUS 1234567890123 300.00 10.00',
   '2026-11-04 10:00 AM Payment to Puregold 1234567890123 450.00 5.00'
];

Deno.test('every listed gambling line in a GCash history is found, normal lines are not', () => {
   const hits = gamblingInLines(GCASH, GAMBLING_SEED);
   assertEquals(hits.length, 4);
   assertEquals(new Set(hits.map((h) => h.name)), new Set(['ArionPlay', 'GameZone', 'BingoPlus']));
   assert(hits.every((h) => !/\d{7,}/.test(h.line)), 'account numbers are cut');
});

Deno.test('a surname like Casiño/Casino is not a casino', () => {
   assertEquals(gamblingName('Account name: TALA ROSE CASINO', GAMBLING_SEED, ['Tala Rose Casiño']), null);
   assertEquals(gamblingName('Payment to Casino Plus', GAMBLING_SEED, ['Tala Rose Casiño']), 'Casino Plus');
   assertEquals(gamblingName('Elizabeth Santos', GAMBLING_SEED), null);
});

Deno.test('red flag line names the sites, most lines first', () => {
   const g = summarizeGambling(gamblingInLines(GCASH, GAMBLING_SEED), { pdfs: 1, images: 0, lines: 7, skipped: 0 });
   assertEquals(g.count, 4);
   assertEquals(gamblingRedFlag(g), '🎰 Gambling in their statement: GameZone ×2, ArionPlay, BingoPlus (4 lines, ₱1,231)');
   assertEquals(gamblingRedFlag(summarizeGambling([], g.checked)), null);
});

Deno.test('gambling in the grade blocks auto ✅ (plain red flag)', () => {
   const gambling = summarizeGambling(gamblingInLines(GCASH, GAMBLING_SEED), { pdfs: 1, images: 0, lines: 7, skipped: 0 });
   const flags = plainRedFlags({ answers: [], gambling } as never);
   assert(flags.some((f) => f.startsWith('🎰 Gambling')));
   assertEquals(
      plainRedFlags({ answers: [] } as never).some((f) => f.startsWith('🎰')),
      false
   );
});

Deno.test('AI lines: the list first, then lines only the AI calls betting; shops and gateways stay out', () => {
   const lines = toAiLines({
      lines: [
         { text: 'Cash In via BingoPlus', amount: 500, dir: 'out', betting: true, name: 'BingoPlus' },
         { text: 'Payment to NewCasinoSite PH', amount: 200, dir: 'out', betting: true, name: 'NewCasinoSite' },
         { text: 'Received from Starpay Corporation', amount: 511, dir: 'in', betting: false, name: null },
         { text: 'Payment to 7-Eleven', amount: 80, dir: 'out', betting: false, name: null },
         { text: '', amount: 1, dir: 'in', betting: true, name: 'x' }
      ]
   });
   assertEquals(lines.length, 4);
   const hits = aiLineHits(lines, GAMBLING_SEED, ['Juan Dela Cruz']);
   assertEquals(
      hits.map((h) => h.name),
      ['BingoPlus', 'NewCasinoSite']
   );
   assertEquals(toAiLines(null), []);
});

Deno.test('cleanLine cuts long numbers and spaces', () => {
   assertEquals(cleanLine('Payment   to  GameZone 1234567890123  811.00'), 'Payment to GameZone # 811.00');
});

Deno.test('a re-grade that cannot open the locked PDF keeps the earlier find', () => {
   const before = summarizeGambling(gamblingInLines(GCASH, GAMBLING_SEED), { pdfs: 1, images: 0, lines: 7, skipped: 0 });
   const now = summarizeGambling([], { pdfs: 0, images: 0, lines: 0, skipped: 1 });
   assertEquals(keepEarlierGambling(now, before), before);
   assertEquals(keepEarlierGambling(null, before), before);
   const cleanNow = summarizeGambling([], { pdfs: 1, images: 0, lines: 7, skipped: 0 });
   assertEquals(keepEarlierGambling(cleanNow, before), cleanNow);
   assertEquals(keepEarlierGambling(cleanNow, null), cleanNow);
});

Deno.test('the card says when the check could not run', () => {
   assertEquals(gamblingNotCheckedLine(summarizeGambling([], { pdfs: 0, images: 0, lines: 0, skipped: 1 })), '🎰 A locked PDF couldn’t be checked for gambling');
   assert(gamblingNotCheckedLine(summarizeGambling([], { pdfs: 0, images: 0, lines: 0, skipped: 0 }, 'gemini 500'))?.includes('couldn’t read'));
   assertEquals(gamblingNotCheckedLine(summarizeGambling([], { pdfs: 1, images: 0, lines: 9, skipped: 0 })), null);
});

Deno.test('images without a Gemini key: not silently clean', async () => {
   const g = await scanForGambling({
      files: [{ name: 'a.jpg', mime: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) }],
      geminiKey: null,
      merchants: GAMBLING_SEED
   });
   assertEquals(g?.count, 0);
   assertEquals(g?.error, 'no Gemini key');
   assertEquals(await scanForGambling({ files: [], geminiKey: null, merchants: GAMBLING_SEED }), null);
   // …and it blocks auto ✅ like a find does (fail closed).
   assert(plainRedFlags({ answers: [], gambling: g } as never).some((f) => f.startsWith('🎰')));
});

Deno.test('a cut-off or broken AI reply still gives the lines it has', () => {
   const cut = '{"lines":[{"text":"Payment to OKBet","betting":true,"name":"OKBet"},{"text":"Payment to Jollibee","betting":false,"name":null},{"text":"Cash in via Bingo';
   assertEquals(salvageLines(cut).map((l) => l.text), ['Payment to OKBet', 'Payment to Jollibee']);
   const noComma = '{"lines":[{"text":"Payment to P1 GAMING" "betting":true,"name":"P1 Gaming"}]}';
   assertEquals(salvageLines(noComma), [{ text: 'Payment to P1 GAMING', amount: null, dir: null, betting: true, name: 'P1 Gaming' }]);
   assertEquals(salvageLines('nonsense'), []);
});

Deno.test('groups of screenshots, in order', () => {
   assertEquals(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
   assertEquals(chunk([], 2), []);
});

Deno.test('bench score', () => {
   const r = (id: string, expected: boolean, found: number) => ({ id, expected, found, names: [], checked: null, error: null, ok: expected === found > 0 });
   const s = benchScore([r('aaaaaaaa-1', true, 3), r('bbbbbbbb-1', true, 0), r('cccccccc-1', false, 0), r('dddddddd-1', false, 2)]);
   assertEquals(s, { caught: '1/2', false_alarms: '1/2', missed: ['bbbbbbbb'], wrongly_flagged: ['dddddddd'] });
});

Deno.test('gamblingMerchantsFrom: the stored list plus the seed; anything else = the seed', () => {
   assertEquals(gamblingMerchantsFrom(null), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom(undefined), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom('not json'), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom('[]'), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom('{"a": 1}'), GAMBLING_SEED);
   assertEquals(gamblingMerchantsFrom('[" Lucky Test Bet ", "x", 7]'), [...new Set(['Lucky Test Bet', ...GAMBLING_SEED])]);
});

// A scanned PDF: `pages` pages, each one a JPEG page photo (60 KB of filler after the JPEG marker), no text at all.
const scannedPdf = (pages: number, withPhotos = true) => {
   const objs: string[] = [];
   const add = (body: string) => objs.push(body);
   const kids = Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ');
   add('<< /Type /Catalog /Pages 2 0 R >>');
   add(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`);
   const jpeg = '\u00ff\u00d8' + 'x'.repeat(59_998);
   for (let i = 0; i < pages; i++) {
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]${withPhotos ? ` /Resources << /XObject << /Im0 ${4 + i * 2} 0 R >> >>` : ''} >>`);
      add(withPhotos ? `<< /Type /XObject /Subtype /Image /Filter /DCTDecode /Width 10 /Height 10 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${jpeg.length} >>\nstream\n${jpeg}\nendstream` : '<< >>');
   }
   let out = '%PDF-1.4\n';
   const offsets: number[] = [];
   objs.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
   });
   const xref = out.length;
   out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
   out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
   return Uint8Array.from(out, (c) => c.charCodeAt(0));
};

/** Gemini stubbed: every read answers with these lines. Returns how many reads were made. */
const withGemini = async (lines: string[], run: () => Promise<void>) => {
   const real = globalThis.fetch;
   let calls = 0;
   globalThis.fetch = (() => {
      calls += 1;
      const text = JSON.stringify({ lines: lines.map((t) => ({ text: t, betting: false, name: null })) });
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 }));
   }) as typeof fetch;
   try {
      await run();
   } finally {
      globalThis.fetch = real;
   }
   return calls;
};

Deno.test('a scanned PDF: its page photos are read for gambling, not counted as a clean PDF', async () => {
   const file = { name: 'scan.pdf', mime: 'application/pdf', bytes: scannedPdf(3) };
   // No key: said, not silently clean.
   const noKey = await scanForGambling({ files: [file], geminiKey: null, merchants: GAMBLING_SEED });
   assertEquals(noKey?.error, 'no Gemini key');
   let found: Awaited<ReturnType<typeof scanForGambling>> = null;
   const calls = await withGemini(['Payment to Puregold', 'Payment to BINGO PLUS'], async () => {
      found = await scanForGambling({ files: [file], geminiKey: 'k', merchants: GAMBLING_SEED });
   });
   // 3 page photos, one per read, each with one betting line.
   assertEquals(calls, 3);
   const g = found as unknown as NonNullable<Awaited<ReturnType<typeof scanForGambling>>>;
   assertEquals(g.checked.images, 3);
   assertEquals(g.count, 3);
   assert(gamblingRedFlag(g)?.includes('×3'));
});

// Up to 60 pages without text are looked at one by one since 2026-12-31 (picturePdf.test.ts).
Deno.test('a scanned PDF with more pages than we look at: the first ones are looked at, the team is told, and auto ✅ is blocked', async () => {
   let g: Awaited<ReturnType<typeof scanForGambling>> = null;
   const calls = await withGemini(['Payment to Jollibee'], async () => {
      g = await scanForGambling({ files: [{ name: 'scan.pdf', mime: 'application/pdf', bytes: scannedPdf(61, false) }], geminiKey: 'k', merchants: GAMBLING_SEED });
   });
   const got = g as unknown as NonNullable<Awaited<ReturnType<typeof scanForGambling>>>;
   assertEquals([calls >= 60, got.count, got.checked.unread_scans], [true, 0, 1]);
   assert(gamblingNotCheckedLine(got)?.includes('scanned PDF'));
   assert(plainRedFlags({ answers: [], gambling: got } as never).some((f) => f.startsWith('🎰')));
});

Deno.test('scannedPdfNames: listed names from every page photo; a PDF with text is not a scan', async () => {
   let r: Awaited<ReturnType<typeof scannedPdfNames>> = null;
   const calls = await withGemini(['Cash In via BingoPlus', 'Payment to Jollibee'], async () => {
      r = await scannedPdfNames({ bytes: scannedPdf(9), geminiKey: 'k', merchants: GAMBLING_SEED });
   });
   assertEquals(calls, 9);
   const got = r as unknown as NonNullable<Awaited<ReturnType<typeof scannedPdfNames>>>;
   assertEquals(got.pages, 9);
   assertEquals(got.unread, false);
   assertEquals(got.names.length, 1);
   // No key, or no page photos: unread, never a quiet pass.
   assertEquals((await scannedPdfNames({ bytes: scannedPdf(9), geminiKey: null, merchants: GAMBLING_SEED }))?.unread, true);
   assertEquals((await scannedPdfNames({ bytes: scannedPdf(2, false), geminiKey: 'k', merchants: GAMBLING_SEED }))?.unread, true);
   assertEquals(await scannedPdfNames({ bytes: new TextEncoder().encode('not a pdf'), geminiKey: 'k', merchants: GAMBLING_SEED }), null);
});

// ── Photos outside pre-screening (2026-12-16): the statement step and proof of income ──────────────────────────
const shot = (name: string, mime = 'image/jpeg') => ({ name, mime, bytes: new Uint8Array([1, 2, 3]) as Uint8Array<ArrayBuffer> });
const photoOpts = { geminiKey: 'k', merchants: GAMBLING_SEED, feature: 'statement_gambling' };
/** Gemini stubbed with one raw answer for every read. */
const answering = async <T>(answer: () => Response, run: () => Promise<T>): Promise<T> => {
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(answer())) as typeof fetch;
   try {
      return await run();
   } finally {
      globalThis.fetch = real;
   }
};
const reply = (text: string) => () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const copied = (...lines: Array<[string, string?]>) => reply(JSON.stringify({ lines: lines.map(([text, name]) => ({ text, betting: Boolean(name), name: name ?? null })) }));

Deno.test('photo check, found: listed names apart from names only the AI calls betting', async () => {
   const c = await answering(copied(['Payment to ArionPlay 100.00', 'ArionPlay'], ['Cash out from ARIONPLAY 50.00'], ['Payment to Test Lucky Site 20.00', 'Test Lucky Site'], ['Payment to Test Grocery 80.00']), () =>
      checkPhotosForGambling({ ...photoOpts, files: [shot('a.jpg')] })
   );
   assertEquals([c?.ok, c?.files, c?.lines, c?.listed, c?.ai], [true, 1, 4, [{ name: 'ArionPlay', count: 2 }], ['Test Lucky Site']]);
   assertEquals(photoMark(c!, 4), { ok: true, names: ['ArionPlay'], ai: ['Test Lucky Site'] });
});

Deno.test('photo check, clean: read and nothing found', async () => {
   const c = await answering(copied(['Payment to Test Grocery 80.00']), () => checkPhotosForGambling({ ...photoOpts, files: [shot('a.jpg')] }));
   assertEquals(photoMark(c!, 1), { ok: true });
});

Deno.test('photo check, failed read: out of credit, an empty reply, no key or a file type it cannot open is never "clean"', async () => {
   const files = [shot('a.jpg')];
   const down = await answering(() => new Response('{"error":{"code":402}}', { status: 402 }), () => checkPhotosForGambling({ ...photoOpts, files }));
   const empty = await answering(reply(''), () => checkPhotosForGambling({ ...photoOpts, files }));
   const noKey = await checkPhotosForGambling({ ...photoOpts, geminiKey: null, files });
   const gif = await checkPhotosForGambling({ ...photoOpts, files: [shot('a.gif', 'image/gif')] });
   for (const c of [down, empty, noKey, gif]) assertEquals([c?.ok, photoMark(c!, 0)], [false, { ok: false }]);
   // It answered, but with no line at all for a photo the other reader found rows on.
   const blind = await answering(copied(), () => checkPhotosForGambling({ ...photoOpts, files }));
   assertEquals([photoMark(blind!, 0), photoMark(blind!, 12)], [{ ok: true }, { ok: false }]);
});

Deno.test('photo check: one of two reads failing keeps what the other found, and is not "checked"', async () => {
   let n = 0;
   const c = await answering(
      () => (++n === 1 ? copied(['Payment to ArionPlay 100.00', 'ArionPlay'])() : new Response('busy', { status: 503 })),
      () => checkPhotosForGambling({ ...photoOpts, files: [shot('a.jpg'), shot('b.jpg'), shot('c.jpg')] })
   );
   assertEquals([c?.ok, c?.listed.map((l) => l.name)], [false, ['ArionPlay']]);
});

Deno.test('photo check: a pair that is too much is read again one by one, and a reply that was cut off is not "checked"', async () => {
   const sizes: number[] = [];
   const real = globalThis.fetch;
   const run = async (answer: (images: number) => Response, count: number) => {
      sizes.length = 0;
      globalThis.fetch = ((_u: string, init: { body: string }) => {
         const body = JSON.parse(init.body);
         assertEquals(body.generationConfig.thinkingConfig.thinkingLevel, 'low');
         const images = body.contents[0].parts.filter((p: { inlineData?: unknown }) => p.inlineData).length;
         sizes.push(images);
         return Promise.resolve(answer(images));
      }) as typeof fetch;
      try {
         return await checkPhotosForGambling({ ...photoOpts, files: Array.from({ length: count }, (_, i) => shot(`${i}.jpg`)) });
      } finally {
         globalThis.fetch = real;
      }
   };
   const line = copied(['Payment to ArionPlay', 'ArionPlay']);
   const few = await run(line, 6);
   assertEquals([few?.ok, few?.listed[0].count, sizes], [true, 6, [1, 1, 1, 1, 1, 1]]);
   const many = await run((n) => (n > 1 ? new Response('too slow', { status: 504 }) : line()), 14);
   assertEquals([many?.ok, many?.listed[0].count, sizes.filter((n) => n === 2).length, sizes.filter((n) => n === 1).length], [true, 14, 7, 14]);
   const cut = await run(
      () => new Response(JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"lines":[{"text":"Payment to ArionPlay","betting":true,"name":"ArionPlay"},{"te' }] } }] }), { status: 200 }),
      1
   );
   assertEquals([cut?.ok, cut?.listed.map((n) => n.name), cut?.unread?.names], [false, ['ArionPlay'], ['0.jpg']]);
});

Deno.test('winnings from the company behind BingoPlus are betting', () => {
   assertEquals(gamblingInLines(['Received GCash from AB Leisure Exponent Inc 2'], GAMBLING_SEED).map((h) => h.name), ['AB Leisure']);
});

Deno.test('photo check: a scanned PDF is photos; a send with no photos is not read at all', async () => {
   let c: Awaited<ReturnType<typeof checkPhotosForGambling>> = null;
   const calls = await withGemini(['Payment to BINGO PLUS'], async () => {
      c = await checkPhotosForGambling({ ...photoOpts, files: [{ name: 'scan.pdf', mime: 'application/pdf', bytes: scannedPdf(2) as Uint8Array<ArrayBuffer> }] });
   });
   assertEquals([calls, (c as unknown as { listed: Array<{ name: string }> }).listed.map((l) => l.name)], [2, ['BingoPlus']]);
   assertEquals(await checkPhotosForGambling({ ...photoOpts, files: [{ name: 'x.csv', mime: 'text/csv', bytes: new Uint8Array([1]) as Uint8Array<ArrayBuffer> }] }), null);
});

Deno.test('the example answer shows a betting line with its amount, and an amount written as words still counts', () => {
   const example = LINES_PROMPT.slice(LINES_PROMPT.lastIndexOf('{"lines"'));
   const bet = JSON.parse(example).lines.find((l: { betting: boolean }) => l.betting);
   assertEquals(Object.keys(bet), ['text', 'betting', 'name', 'amount', 'dir', 'when']);
   assertEquals([1200, '1,200.00', '₱50', '-10.00', 'PHP 9,420.5'].map(toPesos), [1200, 1200, 50, 10, 9420.5]);
   assertEquals([null, '', 'n/a', '12/06', '1.200.00', NaN].map(toPesos), [null, null, null, null, null, null]);
});

Deno.test('dates without a year or in numbers: different days are different bets, the same day on two screenshots is one', () => {
   const count = (...when: string[]) => oncePerRow(when.map((w, page) => ({ name: 'B', line: 'Payment to B', from: 'ai_read' as const, amount: 500, page, when: w })), (h) => ({ ...daySigns(h.when), clock: null })).length;
   assertEquals(count('12/03/2026', '12/10/2026', '12/17/2026'), 3);
   assertEquals(count('Dec 3', 'Dec 4', '5 Dec'), 3);
   assertEquals([count('12/03/2026', '12/3'), count('Dec 3', 'Dec 3, 2026'), count('2026-12-03', 'December 3'), count('Dec 3', '')], [1, 1, 1, 1]);
   assertEquals(daySigns('no date 9:10 PM'), { day: null, monthDay: null, numbers: null });
});

Deno.test('a slow read goes on while the second one starts, and the first full answer counts', async () => {
   const real = globalThis.fetch;
   const run = async (ms: number[], timeoutMs: number) => {
      let calls = 0;
      globalThis.fetch = ((_u: string, init: RequestInit) => {
         const wait = ms[calls++] ?? 0;
         return new Promise((ok, no) => {
            const t = setTimeout(() => ok(copied(['Payment to ArionPlay', 'ArionPlay'])()), wait);
            init.signal?.addEventListener('abort', () => (clearTimeout(t), no(new Error('Signal timed out.'))));
         });
      }) as typeof fetch;
      const g = await scanForGambling({ files: [shot('a.jpg')], geminiKey: 'k', merchants: GAMBLING_SEED, timeoutMs });
      return [g?.count, calls, !!g?.error];
   };
   try {
      // In time; slow but ends before the limit; stuck, and the second one answers; both stuck.
      assertEquals(await run([5], 100), [1, 1, false]);
      assertEquals(await run([130, 900], 100), [1, 2, false]);
      assertEquals(await run([900, 5], 100), [1, 2, false]);
      assertEquals(await run([900, 900], 100), [0, 2, true]);
      await new Promise((r) => setTimeout(r, 200));
   } finally {
      globalThis.fetch = real;
   }
});

Deno.test('a late first answer that is cut off or empty never beats a full second one, nor the other way round', async () => {
   const real = globalThis.fetch;
   const line = { text: 'Payment to ArionPlay', betting: true, name: 'ArionPlay' };
   const answer = (n: number, cut = false) =>
      new Response(JSON.stringify({ candidates: [{ finishReason: cut ? 'MAX_TOKENS' : 'STOP', content: { parts: [{ text: JSON.stringify({ lines: Array.from({ length: n }, () => line) }) }] } }] }));
   const run = async (...plan: Array<[number, number, boolean?]>) => {
      let calls = 0;
      globalThis.fetch = (() => {
         const [wait, n, cut] = plan[calls++];
         return new Promise((ok) => setTimeout(() => ok(answer(n, cut)), wait));
      }) as typeof fetch;
      const g = await scanForGambling({ files: [shot('a.jpg')], geminiKey: 'k', merchants: GAMBLING_SEED, timeoutMs: 100 });
      return [g?.count, g?.blank ?? [], Boolean(g?.error)];
   };
   try {
      assertEquals(await run([120, 0], [40, 5]), [5, [], false]);
      assertEquals(await run([120, 1, true], [40, 5]), [5, [], false]);
      assertEquals(await run([140, 5], [10, 0]), [5, [], false]);
      // Neither is full: what the better one copied stays, and the screenshot is not "read".
      assertEquals(await run([120, 3, true], [40, 1, true]), [3, [], true]);
      assertEquals(await run([120, 0], [40, 0]), [0, ['a.jpg'], false]);
   } finally {
      globalThis.fetch = real;
   }
});

Deno.test('betting found while some screenshots were not read: the line says it can be more', () => {
   const g = summarizeGambling(gamblingInLines(GCASH, GAMBLING_SEED), { pdfs: 1, images: 3, lines: 7, skipped: 0 }, '2 of 3 screenshot(s) not read: timeout');
   assertEquals(gamblingRedFlag(g), '🎰 Gambling in their statement: GameZone ×2, ArionPlay, BingoPlus (4 lines, ₱1,231). Not every screenshot was read, so it can be more');
});
