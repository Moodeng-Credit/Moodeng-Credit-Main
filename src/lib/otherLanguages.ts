// Indonesian, Thai and Vietnamese: most screens are written in English and Filipino, and the page translator swaps the
// English for these three, one whole piece of text at a time. It cannot match a sentence built around a name or a date,
// so those sentences have their own words in these languages, next to the English ones. Pure.
export type OtherLanguage = 'id' | 'th' | 'vi';

/** The page's language when it is one of the three, else null (English and Filipino have their own words). */
export const otherLanguage = (locale: string | null | undefined): OtherLanguage | null =>
   locale === 'id' || locale === 'th' || locale === 'vi' ? locale : null;

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The same short months as the page's own translations ("From 23 Oct to today, or the last two months’ full statements").
const MONTHS: Record<OtherLanguage, string[]> = {
   id: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
   th: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'],
   vi: ['Một', 'Hai', 'Ba', 'Tư', 'Năm', 'Sáu', 'Bảy', 'Tám', 'Chín', 'Mười', 'Mười Một', 'Mười Hai'].map((m) => `tháng ${m}`)
};

/** "23 Okt", "23 ต.ค.", "23 tháng Mười" from 2026-10-23. */
export const dayMonthIn = (day: string, lang: OtherLanguage): string =>
   `${Number(day.slice(8, 10))} ${MONTHS[lang][Number(day.slice(5, 7)) - 1] ?? ''}`.trim();

/** The same from the server's "23 Oct" (unknown month: as it came). */
export const dayMonthWords = (text: string, lang: OtherLanguage): string => {
   const [day, month] = text.split(' ');
   const at = MONTHS_EN.indexOf(month);
   return at < 0 ? text : `${day} ${MONTHS[lang][at]}`;
};

/** "Dec 23" where there is little room (a card, a pill): "23 Des", "23 ธ.ค.", "23 thg 12" (unknown month: as it came). */
export const shortDayIn = (monthDay: string, lang: OtherLanguage): string => {
   const [month, day] = monthDay.split(' ');
   const at = MONTHS_EN.indexOf(month);
   if (at < 0) return monthDay;
   return `${day} ${lang === 'vi' ? `thg ${at + 1}` : MONTHS[lang][at]}`;
};
