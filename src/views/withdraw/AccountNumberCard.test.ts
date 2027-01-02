import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import AccountNumberCard from '@/views/withdraw/AccountNumberCard';

const noop = () => {};

describe('AccountNumberCard', () => {
   it('tells people to use the account number, not the card number', () => {
      const html = renderToStaticMarkup(createElement(AccountNumberCard, { onContinue: noop }));
      expect(html).toContain('Use your account number');
      expect(html).toContain('Not the long number on your card.');
      expect(html).toContain('I have my account number');
      expect(html.match(/<button/g)?.length).toBe(1);
      expect(html.toLowerCase()).not.toContain('wallet');
   });
});
