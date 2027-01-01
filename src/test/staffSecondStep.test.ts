import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { FaceStrip } from '@/app/admin/CallFaces';

vi.mock('@/app/admin/adminSupabase', () => ({ getAdminCallFaces: async () => ({}) }));

const ROOT = 'supabase/functions';
// These look a person up in admin_users to choose what to show, not to let them do staff work.
// preScreenDaily.ts (2027-01-01): reads who is on the team only to leave them out of the nightly list.
const NOT_STAFF_WORK = ['_shared/messengerSpinReply.ts', '_shared/preScreenDaily.ts', 'stableyard-deposit-address/relay.ts'];

const files = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
   .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.includes('node_modules'))
   .map((f) => ({ name: f, code: readFileSync(join(ROOT, f), 'utf8') }))
   .filter((f) => /from\(\s*['"`]admin_users/.test(f.code));

describe('staff second step', () => {
   it('is asked wherever a person is let in as staff', () => {
      const without = files.filter((f) => !f.code.includes('needsAuthenticatorCode(')).map((f) => f.name);
      expect(without.sort()).toEqual(NOT_STAFF_WORK);
      expect(files.length).toBeGreaterThanOrEqual(19);
   });

   it('comes right after the staff check in every admin function', () => {
      for (const { name, code } of files.filter((f) => f.name.startsWith('admin-'))) {
         const refused = code.indexOf("if (!adminRow) return json({ error: 'Forbidden: admin account required' }, 403)");
         const asked = code.indexOf('if (needsAuthenticatorCode(');
         expect(refused, name).toBeGreaterThan(-1);
         expect(asked, name).toBeGreaterThan(refused);
         expect(asked - refused, name).toBeLessThan(260);
         expect(code.slice(asked, asked + 120), name).toContain('return json(MFA_REQUIRED, 403)');
      }
   });

   it('never stops a borrower who only asks for a fee discount quote', () => {
      const { code } = files.find((f) => f.name === '_shared/feeDiscountHandler.ts')!;
      expect(code.indexOf('if (needsAuthenticatorCode(')).toBeGreaterThan(code.indexOf("if (action === 'fee_discount_quote') return"));
   });
});

describe('FaceStrip', () => {
   it('shows the profile picture without a link; photos still open', () => {
      const face = { avatar: 'https://t.me/i/userpic/320/x.jpg', clip: null, photos: [{ label: 'Work', url: 'https://example.com/work.jpg' }] };
      const html = renderToStaticMarkup(createElement(FaceStrip, { face }));
      expect(html).toContain('src="https://t.me/i/userpic/320/x.jpg"');
      expect(html).not.toContain('href="https://t.me');
      expect(html).toContain('href="https://example.com/work.jpg"');
   });
});
