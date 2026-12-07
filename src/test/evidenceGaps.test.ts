import { describe, expect, it } from 'vitest';

import { STOCK_NOTE_MIN_PHP, STOCK_PHOTO_IDS, stockNote } from '@/lib/evidence/bizStock';
import { CALL_ITEM, callOpenItems } from '@/lib/evidence/callItems';
import {
   APPS_UNREAD_LINE,
   buildClaims,
   type Claim,
   type ClaimId,
   type ClaimsEvidenceRow,
   type ClaimsInput,
   PENDING_STALE_MS,
   pendingStale,
   settlePending
} from '@/lib/evidence/claims';
import { evidenceBucketOf, pathsOf } from '@/lib/evidence/teamView';
import { BANDS, type IntakeAnswers } from '@/lib/intake/cards';

import { appsEvidenceValue, appsPendingValue } from '../../supabase/functions/_shared/appsRead';
import { BIZ_STOCK_PHOTOS, bizEvidenceValue } from '../../supabase/functions/_shared/bizRead';

// Three gap fixes in the evidence build, team side only (no borrower-visible change). Everyone here is made up.

const row = (claim: ClaimId, key: string, value: Record<string, unknown> = {}, source = 'signup'): ClaimsEvidenceRow => ({
   claim,
   key,
   value,
   source
});
const get = (input: ClaimsInput, id: ClaimId): Claim => buildClaims(input).find((c) => c.id === id) as Claim;

const STARTED = '2026-12-07T05:00:00.000Z';
const T0 = Date.parse(STARTED);
const MIN = 60_000;
const APPS_PATH = '0123456789abcdef0123456789abcdef/intake-apps-1.mp4';
// The row the server writes before the read, as the server builds it (appsRead.ts).
const pendingApps = () =>
   row(
      'apps',
      'apps:recording',
      appsPendingValue({ via: 'recording', paths: [APPS_PATH], bytes: 9_000_000, startedAt: STARTED }),
      'system'
   );

describe('fix 1: a slow apps-recording read never vanishes', () => {
   it('pendingStale: older than 10 minutes, or no usable start time; no clock = not yet', () => {
      expect(PENDING_STALE_MS).toBe(10 * MIN);
      expect(pendingStale(STARTED, T0 + 9 * MIN)).toBe(false);
      expect(pendingStale(STARTED, T0 + 10 * MIN)).toBe(false);
      expect(pendingStale(STARTED, T0 + 10 * MIN + 1)).toBe(true);
      expect(pendingStale(STARTED, null)).toBe(false);
      expect(pendingStale(undefined, T0)).toBe(true);
      expect(pendingStale('not a date', null)).toBe(true);
   });

   it('the read died after the pending write: still being read at 5 minutes, failed with a call-sheet line after 10', () => {
      const rows = [pendingApps()];
      // 5 minutes in: no call line yet, the team sees it is being read, no flag.
      expect(callOpenItems(rows, T0 + 5 * MIN)).toEqual([]);
      const fresh = get({ evidenceRows: rows, now: T0 + 5 * MIN }, 'apps');
      expect(fresh.status).toBe('none');
      expect(fresh.flags).toEqual([]);
      expect(fresh.reads).toEqual([{ by: 'Apps screen recording', summary: 'sent, still being read' }]);
      // 11 minutes in: shown as failed, with the new line (once), on the claim and on the call sheet.
      const stale = get({ evidenceRows: rows, now: T0 + 11 * MIN }, 'apps');
      expect(stale.status).toBe('none');
      expect(stale.flags).toEqual([APPS_UNREAD_LINE]);
      expect(callOpenItems(rows, T0 + 11 * MIN)).toEqual([CALL_ITEM.appsUnread]);
      expect(CALL_ITEM.appsUnread).toBe('Recording sent but not read: look at it or ask to see the apps on their phone');
      // The team can still open the file.
      expect(pathsOf(stale, rows)).toEqual([APPS_PATH]);
      // The stored row itself is not changed.
      expect(rows[0].value.status).toBe('pending');
   });

   it('a pending row with no usable start time is shown as failed at once', () => {
      const rows = [row('apps', 'apps:recording', { via: 'recording', status: 'pending', path: APPS_PATH }, 'system')];
      expect(callOpenItems(rows)).toEqual([CALL_ITEM.appsUnread]);
      expect(get({ evidenceRows: rows }, 'apps').flags).toEqual([APPS_UNREAD_LINE]);
   });

   it('pending with an old "in the call" row: one line only', () => {
      const call = row('apps', 'apps:call', { status: 'call', shown_in_call_needed: true });
      expect(callOpenItems([pendingApps(), call], T0 + MIN)).toEqual([CALL_ITEM.apps]);
      expect(callOpenItems([pendingApps(), call], T0 + 20 * MIN)).toEqual([CALL_ITEM.appsUnread]);
   });

   it('finished reads keep the lines they had: read = none; failed / not_it = the usual line', () => {
      const done = (failed: boolean, quality = 'ok') =>
         row(
            'apps',
            'apps:recording',
            appsEvidenceValue({
               via: 'recording',
               read: failed
                  ? null
                  : {
                       is_app_screens: true,
                       quality: quality as 'ok',
                       banks_wallets: ['GCash'],
                       lending: [],
                       betting: [],
                       games: [],
                       other_count: 3
                    },
               failed,
               paths: [APPS_PATH],
               readOn: '2026-12-07',
               model: 'm'
            }),
            'system'
         );
      expect(callOpenItems([done(false)], T0 + 30 * MIN)).toEqual([]);
      expect(callOpenItems([done(true)], T0 + 30 * MIN)).toEqual([CALL_ITEM.apps]);
      expect(callOpenItems([done(false, 'too_fast')], T0 + 30 * MIN)).toEqual([CALL_ITEM.apps]);
      expect(get({ evidenceRows: [done(true)], now: T0 + 30 * MIN }, 'apps').flags).toEqual([
         'Apps recording could not be read: ask to see the apps in the call'
      ]);
   });

   it('a business video read that died: "still running" for 10 minutes, then "never finished"', () => {
      const video = row(
         'business',
         'business:photo:0',
         bizEvidenceValue({
            type: 'other',
            photo: 'video',
            path: '0123456789abcdef0123456789abcdef/intake-biz0-1.mp4',
            read: null,
            video: true,
            warnings: [],
            readOn: '2026-12-07',
            sha256: null,
            model: 'm',
            videoAi: { status: 'pending', read: null, model: 'g', started_at: STARTED }
         }),
         'system'
      );
      const rows = [row('business', 'business:type', { type: 'other' }), video];
      const line = (now: number) => get({ answers: { work: 'sell' }, evidenceRows: rows, now }, 'business').reads[0].summary;
      expect(line(T0 + 2 * MIN)).toBe('video · video on file (the video read is still running)');
      expect(line(T0 + 12 * MIN)).toBe('video · video on file (the video read never finished: look at it)');
      expect(settlePending(rows, T0 + 12 * MIN)[1].value.ai_read).toBe('failed');
   });
});

describe('fix 2: near-empty shelves vs high sales (team note only)', () => {
   const shelves = (level: string, matches = true) =>
      row(
         'business',
         'business:photo:0',
         { photo: 'shelves', status: matches ? 'read' : 'not_it', matches_ask: matches, numbers: {}, stock_level: level, warnings: [] },
         'system'
      );
   const sari = (answers: IntakeAnswers, photo: ClaimsEvidenceRow) =>
      get({ answers, evidenceRows: [row('business', 'business:type', { type: 'sari' }), photo] }, 'business');

   it('the client list of goods photos is the server reader’s list', () => {
      expect([...STOCK_PHOTO_IDS].sort()).toEqual([...BIZ_STOCK_PHOTOS].sort());
      expect(STOCK_NOTE_MIN_PHP).toBe(14_000);
      expect(BANDS.b14.lo).toBe(14_000);
   });

   it('nearly empty and said sales of ₱14,000 or more: a team flag with the number', () => {
      const c = sari({ work: 'sell', sales: 25_000 }, shelves('nearly_empty'));
      expect(c.flags).toContain('Shelves look nearly empty; says about ₱25,000 a month');
      expect(c.reads.find((r) => r.by === 'Photo reader')?.summary).toContain('stock nearly empty');
      // Exactly ₱14,000 counts.
      expect(sari({ work: 'sell', sales: 14_000 }, shelves('nearly_empty')).flags).toContain(
         'Shelves look nearly empty; says about ₱14,000 a month'
      );
   });

   it('no said figure: the band they picked (₱14,001 – 20,000 and up), as its low end', () => {
      expect(sari({ work: 'sell', band: 'b14' }, shelves('nearly_empty')).flags).toContain(
         'Shelves look nearly empty; says about ₱14,000 a month'
      );
      expect(sari({ work: 'sell', band: 'b10' }, shelves('nearly_empty')).flags).toEqual([]);
      // A job-holder with a side store: their band is their salary, not the store's sales.
      expect(sari({ work: 'job', band: 'b20' }, shelves('nearly_empty')).flags).toEqual([]);
   });

   it('nothing when sales are lower, the shelves are not nearly empty, or it was not the photo asked for', () => {
      expect(sari({ work: 'sell', sales: 13_999 }, shelves('nearly_empty')).flags).toEqual([]);
      for (const level of ['full', 'some', 'cannot_tell']) expect(sari({ work: 'sell', sales: 50_000 }, shelves(level)).flags).toEqual([]);
      expect(sari({ work: 'sell', sales: 50_000 }, shelves('nearly_empty', false)).flags).toEqual([]);
   });

   it('online seller: nearly empty stock vs the orders the seller dashboard shows', () => {
      const notes = stockNote({
         photos: [
            { photo: 'dashboard', matches_ask: true, stock_level: null, numbers: { orders_total: 32_000 } },
            { photo: 'stock', matches_ask: true, stock_level: 'nearly_empty', numbers: {} }
         ],
         saidPhp: null,
         band: null
      });
      expect(notes).toEqual([{ line: 'Shelves look nearly empty; seller dashboard shows ₱32,000 in orders this month', far: true }]);
      // A stock level on a photo that is not a goods photo is ignored.
      expect(
         stockNote({
            photos: [{ photo: 'menu', matches_ask: true, stock_level: 'nearly_empty', numbers: {} }],
            saidPhp: 90_000,
            band: null
         })
      ).toEqual([]);
   });

   it('it never changes the business claim’s status or what counts', () => {
      const withNote = sari({ work: 'sell', sales: 25_000 }, shelves('nearly_empty'));
      const without = sari({ work: 'sell', sales: 25_000 }, shelves('full'));
      expect([withNote.status, withNote.counts]).toEqual([without.status, without.counts]);
   });
});

describe('fix 3: a dashboard bill and GScore show for the team', () => {
   const USER = '00000000-0000-4000-8000-0000000000b1';
   const BILL_PATH = `${USER}/evidence/bill-abc123.jpg`;
   const bill = (over: Record<string, unknown> = {}) =>
      row(
         'bills',
         'bills:bill',
         {
            status: 'read',
            readable: true,
            name: 'Sample Person',
            amount_due: 1_845.5,
            due_date: '2026-12-20',
            biller: 'Sample Electric Co',
            months_late: null,
            path: BILL_PATH,
            read_on: '2026-12-07',
            model: 'm',
            ...over
         },
         'dashboard'
      );

   it('a readable dashboard bill makes the bills claim shown, with biller, amount, due date and the file', () => {
      const c = get({ evidenceRows: [bill()] }, 'bills');
      expect(c.status).toBe('shown');
      expect(c.reads).toEqual([
         { by: 'Bill reader (sent from the dashboard)', summary: 'Sample Electric Co · ₱1,846 due · due 2026-12-20' }
      ]);
      expect(c.sources).toEqual([{ kind: 'document', label: 'bill', ref: BILL_PATH }]);
      expect(pathsOf(c, [bill()])).toEqual([BILL_PATH]);
      // The file is in income-docs (its folder is the user id, not a 32-hex pre-screening token).
      expect(evidenceBucketOf(BILL_PATH)).toBe('income-docs');
      expect(evidenceBucketOf('0123456789abcdef0123456789abcdef/intake-bill-1.jpg')).toBe('pre-screenings');
      expect(evidenceBucketOf('x/y.jpg', 'proof_request')).toBe('proof-requests');
   });

   it('with rent and bills answers it is shown, not said; an unreadable row changes nothing', () => {
      const answers: IntakeAnswers = { rent: { mode: 'none', amount: null }, bills: { none: false, amount: 2_000 } };
      expect(get({ answers, evidenceRows: [bill()] }, 'bills').status).toBe('shown');
      expect(get({ answers, evidenceRows: [bill({ readable: false })] }, 'bills').status).toBe('said');
      expect(get({ evidenceRows: [bill({ readable: false })] }, 'bills').status).toBe('none');
   });

   it('a dashboard GScore "in the call" row gives the call-sheet line and the debts flag, like sign-up', () => {
      const call = row('debts', 'debts:gscore', { status: 'call', shown_in_call_needed: true }, 'dashboard');
      expect(callOpenItems([call])).toEqual([CALL_ITEM.gscore]);
      expect(CALL_ITEM.gscore).toBe('Ask to see GScore and GCredit');
      expect(get({ evidenceRows: [call] }, 'debts').flags).toContain('Show GScore in the call (screenshot not sent)');
      // A dashboard GScore read: shown with the reader's summary, no call line.
      const readRow = row('debts', 'debts:gscore', { status: 'read', score: 612, has_gcredit: false }, 'dashboard');
      expect(callOpenItems([readRow])).toEqual([]);
      expect(get({ evidenceRows: [readRow] }, 'debts').status).toBe('shown');
   });
});
