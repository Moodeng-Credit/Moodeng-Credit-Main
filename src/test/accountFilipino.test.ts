// Lines the app builds with a name, a number or a date inside (sign-in, confirming the email, changing a request,
// the proof link, the pre-screening): each one still finds its Filipino.
import { describe, expect, it } from 'vitest';

import { screenCoverage } from '@/i18n/coverage/fil';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';

const map = buildPhraseMap('fil', screenCoverage);

describe('built lines in Filipino', () => {
   it.each([
      ['Google sign-in works in Chrome, not inside TikTok.', 'Gumagana ang Google sign-in sa Chrome, hindi sa loob ng TikTok.'],
      [
         "Works right here in Messenger: we'll email you an 8-digit code.",
         'Gumagana rito mismo sa Messenger: ie-email namin sa iyo ang 8-digit code.'
      ],
      ['Tap “Open in Chrome”', 'I-tap ang “Open in Chrome”'],
      ['by Jan 19, 2027', 'hanggang Jan 19, 2027'],
      ['Borrow $35.00, pay back', 'Hihiram ng $35.00, magbabayad ng'],
      ['Keep $42.00 and send', 'Hayaan sa $42.00 at i-send'],
      ['Uploading 3 of 7', 'Ina-upload ang 3 sa 7'],
      ['Send 4 files', 'I-send ang 4 files']
   ])('%s', (english, filipino) => {
      expect(getTranslation(map, english)).toBe(filipino);
   });
});
