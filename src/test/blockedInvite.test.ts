import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';

import { BLOCKED_INVITE_COPY, isBlockedInvite, isBlockedInviteAddress } from '@/lib/blockedInvite';
import { parkInviteCode } from '@/lib/inviteCodeStep';

const at = (url: string) => new URL(url, 'https://moodeng.app');
const routes = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { routes: { src?: string; dest?: string }[] }).routes;
const servedBy = (path: string) => routes.find((r) => r.src && r.dest && new RegExp(r.src).test(path))?.dest;

const HIS_CODES = ['MAHJID', 'mahjid', 'Mahjid', 'MMYMTN27537', 'mmymtn27537', 'FHSUWU03816'];
const OTHERS = ['IRISH', 'IRISH2026', 'ANGEL', 'JAMIE', 'MARCELO', 'ABCDEF12345', 'MAH', ''];

describe('blocked invite codes', () => {
   beforeEach(() => window.localStorage.clear());

   it('blocks his codes and his name typed as one word, nobody else', () => {
      for (const code of [...HIS_CODES, 'MARCELOMAHJID', 'MAHJ', ' mahjid ']) expect(isBlockedInvite(code), code).toBe(true);
      for (const code of [...OTHERS, null, undefined]) expect(isBlockedInvite(code), String(code)).toBe(false);
   });

   it('his links open the warning, on the server and in the app', () => {
      for (const code of HIS_CODES)
         for (const page of ['invite', 'screen']) {
            expect(servedBy(`/${page}/${code}`)).toBe('/scam-warning.html');
            expect(isBlockedInviteAddress(at(`/${page}/${code}`))).toBe(true);
         }
      for (const url of ['/sign-up?ref=MAHJID', '/sign-up?invite=mahjid', '/screen?ref=Mahjid', '/sign-up?code=MMYMTN27537'])
         expect(isBlockedInviteAddress(at(url)), url).toBe(true);
   });

   it('other links are untouched', () => {
      for (const url of [
         '/invite/IRISH',
         '/screen/irish',
         '/invite/ABCDEF12345',
         '/sign-up?ref=IRISH',
         '/sign-up',
         '/follow-up?tab=mahjid'
      ]) {
         expect(isBlockedInviteAddress(at(url)), url).toBe(false);
         expect(servedBy(at(url).pathname), url).toBe('/index.html');
      }
   });

   it('never keeps his code for after sign-up', () => {
      parkInviteCode('MAHJID');
      parkInviteCode('MMYMTN27537');
      expect(window.localStorage.length).toBe(0);
   });

   it('says the same evidence in every language and on the page', () => {
      const page = readFileSync('public/scam-warning.html', 'utf8');
      for (const text of [...Object.values(BLOCKED_INVITE_COPY).map((c) => c.body), page]) {
         expect(text).toContain('₱5,260');
         expect(text).toContain('4');
      }
   });
});
