import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { extractMessengerCodes } from './messengerCodes.ts';

Deno.test('bare ref from the m.me link', () => {
   assertEquals(extractMessengerCodes('MDNG-7E22BE'), ['MDNG-7E22BE']);
});

Deno.test('typed by hand: any case, any separator, surrounding words', () => {
   assertEquals(extractMessengerCodes('mdng 7e22be'), ['MDNG-7E22BE']);
   assertEquals(extractMessengerCodes('MDNG7E22BE'), ['MDNG-7E22BE']);
   assertEquals(extractMessengerCodes('hi my code is MDNG–7E22BE. thanks'), ['MDNG-7E22BE']);
   assertEquals(extractMessengerCodes('verify_MDNG-7E22BE'), ['MDNG-7E22BE']);
});

Deno.test('forgives O / I / L typed for 0 / 1', () => {
   assertEquals(extractMessengerCodes('MDNG-6FF29O'), ['MDNG-6FF290']);
   assertEquals(extractMessengerCodes('MDNG-B0DI0L'), ['MDNG-B0D101']);
});

Deno.test('never lets a wildcard or a non-code through', () => {
   assertEquals(extractMessengerCodes('MDNG-%'), []);
   assertEquals(extractMessengerCodes('%'), []);
   assertEquals(extractMessengerCodes('MDNG-______'), []);
   assertEquals(extractMessengerCodes('MDNG-ZZZZZZ'), []);
   assertEquals(extractMessengerCodes('MDNG-7E22BE7'), []);
   assertEquals(extractMessengerCodes('hello'), []);
   assertEquals(extractMessengerCodes(null), []);
});

Deno.test('several codes in one message, de-duplicated', () => {
   assertEquals(extractMessengerCodes('MDNG-7E22BE or mdng-7e22be or MDNG-84AE0C'), ['MDNG-7E22BE', 'MDNG-84AE0C']);
});

// iPhone: our link writes the code in the message box, and some will paste it too.
Deno.test('the ready-typed code with the same code pasted behind it is still one code', () => {
   assertEquals(extractMessengerCodes('MDNG-7E22BEMDNG-7E22BE'), ['MDNG-7E22BE']);
   assertEquals(extractMessengerCodes('MDNG-7E22BE MDNG-7E22BE'), ['MDNG-7E22BE']);
});
