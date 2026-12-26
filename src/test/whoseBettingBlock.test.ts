// "Whose betting" on the person page. Everything here is made up.
import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { WhoseBettingBlock } from '@/app/admin/scorecard/WhoseBettingBlock';

import { betFacts, savedWhose, settleWhose } from '../../supabase/functions/_shared/betWhose';

describe('whose betting it looks like', () => {
   it('shows their words, that a partner can’t be proved, and that a person decides', () => {
      const facts = betFacts([]);
      const talk = [{ n: 1, who: 'them' as const, where: 'Messenger', at: '2026-12-02T01:00:00Z', text: 'my cousin plays here' }];
      const raw = { says: 'family', said: [{ line: 1, words: 'my cousin plays here' }], money: 'cant_tell', next: 'none' };
      const saved = savedWhose({ whose: settleWhose(raw, facts, talk), facts, read_at: '2026-12-02T02:00:00Z' });
      const html = renderToStaticMarkup(createElement(WhoseBettingBlock, saved!));
      for (const words of ['We can’t prove that', 'my cousin plays here', 'You decide', 'ph-no-capture', 'Looked at on 2 Dec'])
         expect(html).toContain(words);
   });
});
