import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { type LocaleCode, resolveLocaleCode } from '@/i18n/translations';
import { type NoDueDay, PAYDAY_DUE_BUFFER_DAYS } from '@/lib/paydayDates';

// The repayment day on the loan request, in words. Every sentence here holds a date or a holiday's name, which the page
// translator can't swap (it only knows whole texts and numbers), so each language says the whole sentence itself. Show
// them with data-i18n-skip. The texts with only a number are in coverage/byScreen/*/boardRequest.ts, as usual.

/** What a day is, for its label in the calendar. */
export interface DayMarks {
   payday: boolean;
   /** 'usual' = 2 days after payday, 'moved' = the first free day after that. */
   best: 'usual' | 'moved' | null;
   off: NoDueDay | null;
   out: boolean;
   chosen: boolean;
}

type Blocked = Pick<NoDueDay, 'day' | 'why' | 'name'>;

const TAGS: Record<LocaleCode, string> = { en: 'en-US', fil: 'fil-PH', id: 'id-ID', th: 'th-TH', vi: 'vi-VN' };

// Names the server sends (app_private.bank_holidays), with a common name in that language. Others stay as they are.
const HOLIDAYS: Record<Exclude<LocaleCode, 'en'>, Record<string, string>> = {
   // FIL: native check
   fil: {
      "New Year's Day": 'Bagong Taon',
      'Maundy Thursday': 'Huwebes Santo',
      'Good Friday': 'Biyernes Santo',
      'Black Saturday': 'Sabado de Gloria',
      'Easter Sunday': 'Linggo ng Pagkabuhay',
      'Labor Day': 'Araw ng Paggawa',
      'Independence Day': 'Araw ng Kalayaan',
      'National Heroes Day': 'Araw ng mga Bayani',
      "All Saints' Day": 'Araw ng mga Santo',
      "All Souls' Day": 'Araw ng mga Kaluluwa',
      'Bonifacio Day': 'Araw ni Bonifacio',
      'Christmas Eve': 'Bisperas ng Pasko',
      'Christmas Day': 'Pasko',
      'Rizal Day': 'Araw ni Rizal',
      "New Year's Eve": 'Bisperas ng Bagong Taon'
   },
   id: {
      "New Year's Day": 'Tahun Baru',
      'Maundy Thursday': 'Kamis Putih',
      'Good Friday': 'Jumat Agung',
      'Black Saturday': 'Sabtu Suci',
      'Easter Sunday': 'Minggu Paskah',
      'Labor Day': 'Hari Buruh',
      'Independence Day': 'Hari Kemerdekaan Filipina',
      'Ninoy Aquino Day': 'Hari Ninoy Aquino',
      'National Heroes Day': 'Hari Pahlawan Nasional',
      "All Saints' Day": 'Hari Semua Orang Kudus',
      "All Souls' Day": 'Hari Arwah',
      'Bonifacio Day': 'Hari Bonifacio',
      'Immaculate Conception': 'Hari Maria Dikandung Tanpa Noda',
      'Christmas Eve': 'Malam Natal',
      'Christmas Day': 'Hari Natal',
      'Rizal Day': 'Hari Rizal',
      "New Year's Eve": 'Malam Tahun Baru',
      'Chinese New Year': 'Tahun Baru Imlek'
   },
   th: {
      "New Year's Day": 'วันขึ้นปีใหม่',
      'Maundy Thursday': 'วันพฤหัสบดีศักดิ์สิทธิ์',
      'Good Friday': 'วันศุกร์ประเสริฐ',
      'Black Saturday': 'วันเสาร์ศักดิ์สิทธิ์',
      'Easter Sunday': 'วันอีสเตอร์',
      'Labor Day': 'วันแรงงาน',
      'Independence Day': 'วันประกาศเอกราชฟิลิปปินส์',
      'Ninoy Aquino Day': 'วัน Ninoy Aquino',
      'National Heroes Day': 'วันวีรชนแห่งชาติ',
      "All Saints' Day": 'วันนักบุญทั้งหลาย',
      "All Souls' Day": 'วันระลึกถึงผู้ล่วงลับ',
      'Bonifacio Day': 'วัน Bonifacio',
      'Immaculate Conception': 'วันแม่พระปฏิสนธินิรมล',
      'Christmas Eve': 'วันคริสต์มาสอีฟ',
      'Christmas Day': 'วันคริสต์มาส',
      'Rizal Day': 'วัน Rizal',
      "New Year's Eve": 'วันสิ้นปี',
      'Chinese New Year': 'วันตรุษจีน'
   },
   vi: {
      "New Year's Day": 'Tết Dương lịch',
      'Maundy Thursday': 'Thứ Năm Tuần Thánh',
      'Good Friday': 'Thứ Sáu Tuần Thánh',
      'Black Saturday': 'Thứ Bảy Tuần Thánh',
      'Easter Sunday': 'Lễ Phục Sinh',
      'Labor Day': 'Ngày Quốc tế Lao động',
      'Independence Day': 'Ngày Độc lập Philippines',
      'Ninoy Aquino Day': 'Ngày Ninoy Aquino',
      'National Heroes Day': 'Ngày Anh hùng Dân tộc',
      "All Saints' Day": 'Lễ Các Thánh',
      "All Souls' Day": 'Lễ Các Đẳng Linh Hồn',
      'Bonifacio Day': 'Ngày Bonifacio',
      'Immaculate Conception': 'Lễ Đức Mẹ Vô Nhiễm',
      'Christmas Eve': 'Đêm Giáng sinh',
      'Christmas Day': 'Lễ Giáng sinh',
      'Rizal Day': 'Ngày Rizal',
      "New Year's Eve": 'Đêm giao thừa Dương lịch',
      'Chinese New Year': 'Tết Nguyên đán'
   }
};

interface Phrases {
   aHoliday: string;
   birthday: string;
   field: (day: string, days: number) => string;
   /** "Jan 1 is New Year's Day, so you pay on Jan 2." */
   moved: (day: string, name: string, due: string) => string;
   movedPastBoth: (due: string) => string;
   movedPart1: (day: string, name: string, due: string) => string;
   salaryComes: (payday: string) => string;
   salaryIs: (payday: string) => string;
   use: (day: string) => string;
   range: (from: string, to: string) => string;
   pickInRange: (from: string, to: string) => string;
   nextFree: (days: number, day: string, name: string) => string;
   nobodyPays: (day: string, name: string) => string;
   markPayday: string;
   markUsual: string;
   markAfter: string;
   markCant: string;
   markChosen: string;
}

const N = PAYDAY_DUE_BUFFER_DAYS;

const PHRASES: Record<LocaleCode, Phrases> = {
   en: {
      aHoliday: 'a holiday',
      birthday: 'your birthday',
      field: (day, days) => `Repayment date: ${day}, ${days} days. Change`,
      moved: (day, name, due) => `${day} is ${name}, so you pay on ${due}.`,
      movedPastBoth: (due) => `After the holiday and your birthday, you pay on ${due}.`,
      movedPart1: (day, name, due) => `Part 1: ${day} is ${name}, so ${due}.`,
      salaryComes: (payday) => `Your salary comes on ${payday}. Right after payday is safer.`,
      salaryIs: (payday) => `Your payday is ${payday}. Right after payday is safer.`,
      use: (day) => `Use ${day}`,
      range: (from, to) => `From ${from} to ${to}`,
      pickInRange: (from, to) => `Pick a day from ${from} to ${to}.`,
      nextFree: (days, day, name) => `${days} days to pay. ${day} is ${name}, so it is the next free day.`,
      nobodyPays: (day, name) => `${day} is ${name}. Nobody pays that day.`,
      markPayday: 'payday',
      markUsual: `${N} days after payday`,
      markAfter: 'after payday',
      markCant: "can't be picked",
      markChosen: 'chosen'
   },
   // FIL: native check
   fil: {
      aHoliday: 'Holiday',
      birthday: 'Birthday mo',
      field: (day, days) => `Araw ng bayad: ${day}, ${days} araw. Palitan`,
      moved: (day, name, due) => `${name} ang ${day}, kaya sa ${due} ka magbabayad.`,
      movedPastBoth: (due) => `Pagkatapos ng holiday at ng birthday mo, sa ${due} ka magbabayad.`,
      movedPart1: (day, name, due) => `Unang hati: ${name} ang ${day}, kaya sa ${due}.`,
      salaryComes: (payday) => `Sa ${payday} ang dating ng sahod mo. Mas ligtas kapag kasunod ng sahod.`,
      salaryIs: (payday) => `Sa ${payday} ang sahod mo. Mas ligtas kapag kasunod ng sahod.`,
      use: (day) => `Gamitin ang ${day}`,
      range: (from, to) => `Mula ${from} hanggang ${to}`,
      pickInRange: (from, to) => `Pumili ng araw mula ${from} hanggang ${to}.`,
      nextFree: (days, day, name) => `${days} araw para magbayad. ${name} ang ${day}, kaya ito ang kasunod na puwedeng araw.`,
      nobodyPays: (day, name) => `${name} ang ${day}. Walang nagbabayad sa araw na iyon.`,
      markPayday: 'araw ng sahod',
      markUsual: `${N} araw pagkatapos ng sahod`,
      markAfter: 'pagkatapos ng sahod',
      markCant: 'hindi puwedeng piliin',
      markChosen: 'napili'
   },
   id: {
      aHoliday: 'hari libur',
      birthday: 'hari ulang tahunmu',
      field: (day, days) => `Tanggal bayar: ${day}, ${days} hari. Ubah`,
      moved: (day, name, due) => `${day} adalah ${name}, jadi kamu bayar pada ${due}.`,
      movedPastBoth: (due) => `Setelah hari libur dan ulang tahunmu, kamu bayar pada ${due}.`,
      movedPart1: (day, name, due) => `Bagian 1: ${day} adalah ${name}, jadi ${due}.`,
      salaryComes: (payday) => `Gajimu masuk pada ${payday}. Lebih aman tepat setelah gajian.`,
      salaryIs: (payday) => `Hari gajianmu ${payday}. Lebih aman tepat setelah gajian.`,
      use: (day) => `Pakai ${day}`,
      range: (from, to) => `Dari ${from} sampai ${to}`,
      pickInRange: (from, to) => `Pilih hari dari ${from} sampai ${to}.`,
      nextFree: (days, day, name) => `${days} hari untuk membayar. ${day} adalah ${name}, jadi ini hari berikutnya yang bisa dipilih.`,
      nobodyPays: (day, name) => `${day} adalah ${name}. Tidak ada yang membayar di hari itu.`,
      markPayday: 'hari gajian',
      markUsual: `${N} hari setelah gajian`,
      markAfter: 'setelah gajian',
      markCant: 'tidak bisa dipilih',
      markChosen: 'dipilih'
   },
   th: {
      aHoliday: 'วันหยุด',
      birthday: 'วันเกิดของคุณ',
      field: (day, days) => `วันชำระคืน: ${day} อีก ${days} วัน เปลี่ยน`,
      moved: (day, name, due) => `${day} เป็น${name} คุณจึงชำระวันที่ ${due}`,
      movedPastBoth: (due) => `หลังวันหยุดและวันเกิดของคุณ คุณชำระวันที่ ${due}`,
      movedPart1: (day, name, due) => `ครั้งที่ 1: ${day} เป็น${name} จึงเป็นวันที่ ${due}`,
      salaryComes: (payday) => `เงินเดือนของคุณเข้าวันที่ ${payday} ชำระหลังเงินเดือนออกทันทีปลอดภัยกว่า`,
      salaryIs: (payday) => `วันเงินเดือนออกของคุณคือ ${payday} ชำระหลังเงินเดือนออกทันทีปลอดภัยกว่า`,
      use: (day) => `ใช้ ${day}`,
      range: (from, to) => `ตั้งแต่ ${from} ถึง ${to}`,
      pickInRange: (from, to) => `เลือกวันตั้งแต่ ${from} ถึง ${to}`,
      nextFree: (days, day, name) => `มีเวลาชำระ ${days} วัน ${day} เป็น${name} วันที่เลือกนี้จึงเป็นวันถัดไปที่ว่าง`,
      nobodyPays: (day, name) => `${day} เป็น${name} ไม่มีใครชำระในวันนั้น`,
      markPayday: 'วันเงินเดือนออก',
      markUsual: `${N} วันหลังเงินเดือนออก`,
      markAfter: 'หลังเงินเดือนออก',
      markCant: 'เลือกไม่ได้',
      markChosen: 'เลือกแล้ว'
   },
   vi: {
      aHoliday: 'ngày lễ',
      birthday: 'sinh nhật của bạn',
      field: (day, days) => `Ngày trả nợ: ${day}, ${days} ngày. Đổi`,
      moved: (day, name, due) => `${day} là ${name}, nên bạn trả vào ${due}.`,
      movedPastBoth: (due) => `Sau ngày lễ và sinh nhật của bạn, bạn trả vào ${due}.`,
      movedPart1: (day, name, due) => `Lần 1: ${day} là ${name}, nên trả vào ${due}.`,
      salaryComes: (payday) => `Lương của bạn về vào ${payday}. Trả ngay sau ngày lương thì an toàn hơn.`,
      salaryIs: (payday) => `Ngày lương của bạn là ${payday}. Trả ngay sau ngày lương thì an toàn hơn.`,
      use: (day) => `Chọn ${day}`,
      range: (from, to) => `Từ ${from} đến ${to}`,
      pickInRange: (from, to) => `Hãy chọn một ngày từ ${from} đến ${to}.`,
      nextFree: (days, day, name) => `${days} ngày để trả. ${day} là ${name}, nên đây là ngày trống tiếp theo.`,
      nobodyPays: (day, name) => `${day} là ${name}. Không ai trả nợ vào ngày đó.`,
      markPayday: 'ngày lương',
      markUsual: `${N} ngày sau ngày lương`,
      markAfter: 'sau ngày lương',
      markCant: 'không chọn được',
      markChosen: 'đã chọn'
   }
};

const FORMATS = {
   short: { weekday: 'short', month: 'short', day: 'numeric' },
   long: { weekday: 'long', month: 'long', day: 'numeric' },
   monthDay: { month: 'short', day: 'numeric' },
   weekday: { weekday: 'short' },
   month: { month: 'long', year: 'numeric' }
} satisfies Record<string, Intl.DateTimeFormatOptions>;

const formatters = new Map<string, Intl.DateTimeFormat>();
const format = (locale: LocaleCode, kind: keyof typeof FORMATS, day: string) => {
   const key = `${locale}-${kind}`;
   let found = formatters.get(key);
   if (!found) {
      found = new Intl.DateTimeFormat(TAGS[locale], { ...FORMATS[kind], timeZone: 'UTC' });
      formatters.set(key, found);
   }
   return found.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
};

/** All days are YYYY-MM-DD. */
export function repayDayWords(locale: LocaleCode) {
   const t = PHRASES[locale];
   const nameOf = ({ why, name }: Blocked) => {
      if (why === 'birthday') return t.birthday;
      if (!name) return t.aHoliday;
      return locale === 'en' ? name : (HOLIDAYS[locale][name] ?? name);
   };
   const md = (day: string) => format(locale, 'monthDay', day);
   const short = (day: string) => format(locale, 'short', day);

   return {
      /** "Sat, Jan 2" */
      day: short,
      /** "Sat" */
      weekday: (day: string) => format(locale, 'weekday', day),
      /** "January 2027" */
      month: (day: string) => format(locale, 'month', day),
      field: (day: string, days: number) => t.field(format(locale, 'long', day), days),
      moved: (from: Blocked & { both?: boolean }, due: string) =>
         from.both ? t.movedPastBoth(md(due)) : t.moved(md(from.day), nameOf(from), md(due)),
      movedPart1: (from: Blocked, due: string) => t.movedPart1(md(from.day), nameOf(from), md(due)),
      /** Under a day that is not right after a payday: when their salary comes. */
      salary: (payday: string, picked: string) => (payday >= picked ? t.salaryComes(md(payday)) : t.salaryIs(md(payday))),
      use: (day: string) => t.use(short(day)),
      range: (from: string, to: string) => t.range(md(from), md(to)),
      pickInRange: (from: string, to: string) => t.pickInRange(md(from), md(to)),
      nextFree: (days: number, from: Blocked) => t.nextFree(days, md(from.day), nameOf(from)),
      nobodyPays: (off: Blocked) => t.nobodyPays(short(off.day), nameOf(off)),
      /** "Friday, January 1, New Year's Day, can't be picked" */
      dayLabel: (day: string, marks: DayMarks) =>
         [
            format(locale, 'long', day),
            marks.payday && t.markPayday,
            marks.best && (marks.best === 'usual' ? t.markUsual : t.markAfter),
            marks.off && nameOf(marks.off),
            (marks.off || marks.out) && t.markCant,
            marks.chosen && t.markChosen
         ]
            .filter(Boolean)
            .join(', ')
   };
}

export type RepayDayWords = ReturnType<typeof repayDayWords>;

/** For the language the app is showing; the page's own language where there is no provider (tests, previews). */
export function useRepayDayWords(): RepayDayWords {
   const localization = useOptionalLocalization();
   const page = typeof document === 'undefined' ? null : resolveLocaleCode(document.documentElement.lang);
   return repayDayWords(localization?.locale ?? page ?? 'en');
}
