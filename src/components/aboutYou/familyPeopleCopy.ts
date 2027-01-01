import type { LocaleCode } from '@/i18n/translations';
import type { FamilyWho, HelperShare } from '@/lib/familyPeople';

// The words of the "Your family" card (FamilyPeopleStep). Whole sentences in every language, never glued from English
// pieces: the two lines that say back what they picked are a function in each. NEEDS A NATIVE SPEAKER CHECK for fil / id / th / vi.

type Home = Record<FamilyWho, number>;
export type FamilyPeopleCopy = {
   title: string;
   steps: [string, string];
   who: string;
   tap: string;
   group: Record<FamilyWho, string>;
   justMe: string;
   helper: string;
   onlyMe: string;
   share: string;
   shares: Record<HelperShare, string>;
   school: string;
   schoolHint: string;
   /** Said back under the school question: how many she said are in school on "About you" (0 = none). Asked once. */
   schoolTold: (inSchool: number) => string;
   none: string;
   other: string;
   unsure: string;
   send: string;
   no: string;
   yes: string;
   whoAway: string;
   amount: Record<FamilyWho, string>;
   typed: string;
   big: (amount: string) => string;
   next: string;
   back: string;
   error: string;
   oneLess: (group: string) => string;
   tile: (group: string, n: number) => string;
   readHome: (home: Home) => string;
   /** php = the amounts they know, added up; unsure = there is one they do not know. */
   readMonth: (php: string | null, unsure: boolean) => string;
};

const total = (h: Home) => 1 + h.kids + h.partner + h.parents + h.others;
const plus = (me: string, parts: Array<string | false>) => [me, ...parts.filter(Boolean)].join(' + ');

export const FAMILY_PEOPLE_COPY: Record<LocaleCode, FamilyPeopleCopy> = {
   en: {
      title: 'Your family',
      steps: ['At home', 'Each month'],
      who: 'Who lives with you?',
      tap: 'Tap to add.',
      group: { kids: 'Kids', partner: 'Partner', parents: 'Parents', others: 'Other family' },
      justMe: 'Just me',
      helper: 'Who else pays for food and the home?',
      onlyMe: 'Only me',
      share: 'How much do they pay?',
      shares: { little: 'A little', half: 'About half', most: 'Most' },
      school: 'School costs in a month?',
      schoolHint: 'Tuition and school things.',
      schoolTold: (n) => (n === 0 ? 'You told us none are in school.' : `You told us ${n} in school. Tuition and school things.`),
      none: 'None',
      other: 'Other',
      unsure: 'Not sure',
      send: 'Do you send money to family who live somewhere else?',
      no: 'No',
      yes: 'Yes',
      whoAway: 'Who?',
      amount: {
         kids: 'Kids: how much in a month?',
         partner: 'Partner: how much in a month?',
         parents: 'Parents: how much in a month?',
         others: 'Other family: how much in a month?'
      },
      typed: 'Type the amount',
      big: (a) => `${a} every month? Change it if not.`,
      next: 'Continue',
      back: 'Back',
      error: 'Couldn’t save. Try again.',
      oneLess: (g) => `${g}: one less`,
      tile: (g, n) => `${g}: ${n}. Tap to add one.`,
      readHome: (h) =>
         total(h) === 1
            ? 'Just you at home'
            : `${plus('You', [
                 h.kids > 0 && `${h.kids} ${h.kids === 1 ? 'kid' : 'kids'}`,
                 h.partner > 0 && 'partner',
                 h.parents > 0 && `${h.parents} ${h.parents === 1 ? 'parent' : 'parents'}`,
                 h.others > 0 && `${h.others} other family`
              ])} = ${total(h)} at home`,
      readMonth: (php, unsure) =>
         php
            ? unsure
               ? `${php} + an amount you’re not sure of, each month`
               : `${php} for family each month`
            : unsure
              ? 'Not sure how much each month'
              : 'Nothing for family each month'
   },
   fil: {
      title: 'Ang pamilya mo',
      steps: ['Sa bahay', 'Kada buwan'],
      who: 'Sino ang kasama mo sa bahay?',
      tap: 'Pindutin para magdagdag.',
      group: { kids: 'Anak', partner: 'Asawa o partner', parents: 'Magulang', others: 'Ibang kapamilya' },
      justMe: 'Ako lang',
      helper: 'Sino pa ang nagbabayad sa pagkain at sa bahay?',
      onlyMe: 'Ako lang',
      share: 'Gaano kalaki ang ambag nila?',
      shares: { little: 'Kaunti', half: 'Mga kalahati', most: 'Halos lahat' },
      school: 'Magkano ang gastos sa school kada buwan?',
      schoolHint: 'Tuition at gamit sa school.',
      schoolTold: (n) => (n === 0 ? 'Sabi mo, walang nag-aaral.' : `Sabi mo, ${n} ang nag-aaral. Tuition at gamit sa school.`),
      none: 'Wala',
      other: 'Iba',
      unsure: 'Hindi sigurado',
      send: 'Nagpapadala ka ba ng pera sa pamilyang hindi mo kasama sa bahay?',
      no: 'Hindi',
      yes: 'Oo',
      whoAway: 'Kanino?',
      amount: {
         kids: 'Anak: magkano sa isang buwan?',
         partner: 'Asawa o partner: magkano sa isang buwan?',
         parents: 'Magulang: magkano sa isang buwan?',
         others: 'Ibang kapamilya: magkano sa isang buwan?'
      },
      typed: 'I-type ang halaga',
      big: (a) => `${a} kada buwan? Palitan kung hindi.`,
      next: 'Tuloy',
      back: 'Bumalik',
      error: 'Hindi na-save. Subukan ulit.',
      oneLess: (g) => `${g}: bawasan ng isa`,
      tile: (g, n) => `${g}: ${n}. Pindutin para magdagdag ng isa.`,
      readHome: (h) =>
         total(h) === 1
            ? 'Ikaw lang sa bahay'
            : `${plus('Ikaw', [
                 h.kids > 0 && `${h.kids} anak`,
                 h.partner > 0 && 'partner',
                 h.parents > 0 && `${h.parents} magulang`,
                 h.others > 0 && `${h.others} ibang kapamilya`
              ])} = ${total(h)} sa bahay`,
      readMonth: (php, unsure) =>
         php
            ? unsure
               ? `${php} + halagang hindi ka sigurado, kada buwan`
               : `${php} para sa pamilya kada buwan`
            : unsure
              ? 'Hindi sigurado kung magkano kada buwan'
              : 'Walang padala sa pamilya kada buwan'
   },
   id: {
      title: 'Keluarga kamu',
      steps: ['Di rumah', 'Setiap bulan'],
      who: 'Siapa yang tinggal bersamamu?',
      tap: 'Ketuk untuk menambah.',
      group: { kids: 'Anak', partner: 'Pasangan', parents: 'Orang tua', others: 'Keluarga lain' },
      justMe: 'Hanya saya',
      helper: 'Siapa lagi yang membayar makanan dan rumah?',
      onlyMe: 'Hanya saya',
      share: 'Berapa bagian yang mereka bayar?',
      shares: { little: 'Sedikit', half: 'Sekitar setengah', most: 'Sebagian besar' },
      school: 'Biaya sekolah sebulan?',
      schoolHint: 'Uang sekolah dan perlengkapan sekolah.',
      schoolTold: (n) =>
         n === 0 ? 'Kamu bilang tidak ada yang sekolah.' : `Kamu bilang ${n} yang sekolah. Uang sekolah dan perlengkapan sekolah.`,
      none: 'Tidak ada',
      other: 'Lainnya',
      unsure: 'Tidak yakin',
      send: 'Apakah kamu mengirim uang ke keluarga yang tinggal di tempat lain?',
      no: 'Tidak',
      yes: 'Ya',
      whoAway: 'Kepada siapa?',
      amount: {
         kids: 'Anak: berapa sebulan?',
         partner: 'Pasangan: berapa sebulan?',
         parents: 'Orang tua: berapa sebulan?',
         others: 'Keluarga lain: berapa sebulan?'
      },
      typed: 'Ketik jumlahnya',
      big: (a) => `${a} setiap bulan? Ubah kalau bukan.`,
      next: 'Lanjut',
      back: 'Kembali',
      error: 'Gagal menyimpan. Coba lagi.',
      oneLess: (g) => `${g}: kurangi satu`,
      tile: (g, n) => `${g}: ${n}. Ketuk untuk menambah satu.`,
      readHome: (h) =>
         total(h) === 1
            ? 'Hanya kamu di rumah'
            : `${plus('Kamu', [
                 h.kids > 0 && `${h.kids} anak`,
                 h.partner > 0 && 'pasangan',
                 h.parents > 0 && `${h.parents} orang tua`,
                 h.others > 0 && `${h.others} keluarga lain`
              ])} = ${total(h)} orang di rumah`,
      readMonth: (php, unsure) =>
         php
            ? unsure
               ? `${php} + jumlah yang belum pasti, setiap bulan`
               : `${php} untuk keluarga setiap bulan`
            : unsure
              ? 'Belum yakin berapa setiap bulan'
              : 'Tidak ada kiriman untuk keluarga setiap bulan'
   },
   th: {
      title: 'ครอบครัวของคุณ',
      steps: ['ที่บ้าน', 'ทุกเดือน'],
      who: 'ใครอยู่บ้านเดียวกับคุณ?',
      tap: 'แตะเพื่อเพิ่ม',
      group: { kids: 'ลูก', partner: 'คู่ครอง', parents: 'พ่อแม่', others: 'ญาติคนอื่น' },
      justMe: 'อยู่คนเดียว',
      helper: 'มีใครช่วยจ่ายค่าอาหารและค่าบ้านอีก?',
      onlyMe: 'ฉันคนเดียว',
      share: 'เขาช่วยจ่ายมากแค่ไหน?',
      shares: { little: 'นิดหน่อย', half: 'ราวครึ่งหนึ่ง', most: 'ส่วนใหญ่' },
      school: 'ค่าเรียนเดือนละเท่าไร?',
      schoolHint: 'ค่าเทอมและของใช้ไปโรงเรียน',
      schoolTold: (n) => (n === 0 ? 'คุณบอกว่าไม่มีใครเรียนอยู่' : `คุณบอกว่ามี ${n} คนเรียนอยู่ ค่าเทอมและของใช้ไปโรงเรียน`),
      none: 'ไม่มี',
      other: 'อื่น ๆ',
      unsure: 'ไม่แน่ใจ',
      send: 'คุณส่งเงินให้ครอบครัวที่อยู่ที่อื่นไหม?',
      no: 'ไม่',
      yes: 'ใช่',
      whoAway: 'ส่งให้ใคร?',
      amount: {
         kids: 'ลูก: เดือนละเท่าไร?',
         partner: 'คู่ครอง: เดือนละเท่าไร?',
         parents: 'พ่อแม่: เดือนละเท่าไร?',
         others: 'ญาติคนอื่น: เดือนละเท่าไร?'
      },
      typed: 'พิมพ์จำนวนเงิน',
      big: (a) => `${a} ทุกเดือนใช่ไหม? ถ้าไม่ใช่ แก้ได้เลย`,
      next: 'ต่อไป',
      back: 'ย้อนกลับ',
      error: 'บันทึกไม่สำเร็จ ลองอีกครั้ง',
      oneLess: (g) => `${g}: ลดหนึ่งคน`,
      tile: (g, n) => `${g}: ${n} แตะเพื่อเพิ่มหนึ่งคน`,
      readHome: (h) =>
         total(h) === 1
            ? 'คุณอยู่บ้านคนเดียว'
            : `${plus('คุณ', [
                 h.kids > 0 && `ลูก ${h.kids}`,
                 h.partner > 0 && 'คู่ครอง',
                 h.parents > 0 && `พ่อแม่ ${h.parents}`,
                 h.others > 0 && `ญาติ ${h.others}`
              ])} = ${total(h)} คนที่บ้าน`,
      readMonth: (php, unsure) =>
         php
            ? unsure
               ? `${php} + จำนวนที่ยังไม่แน่ใจ ทุกเดือน`
               : `${php} ให้ครอบครัวทุกเดือน`
            : unsure
              ? 'ยังไม่แน่ใจว่าเดือนละเท่าไร'
              : 'ไม่มีเงินให้ครอบครัวรายเดือน'
   },
   vi: {
      title: 'Gia đình của bạn',
      steps: ['Ở nhà', 'Mỗi tháng'],
      who: 'Ai sống cùng bạn?',
      tap: 'Chạm để thêm.',
      group: { kids: 'Con', partner: 'Vợ/chồng', parents: 'Cha mẹ', others: 'Người thân khác' },
      justMe: 'Chỉ mình tôi',
      helper: 'Còn ai trả tiền ăn và tiền nhà nữa?',
      onlyMe: 'Chỉ mình tôi',
      share: 'Họ trả bao nhiêu phần?',
      shares: { little: 'Một ít', half: 'Khoảng một nửa', most: 'Phần lớn' },
      school: 'Tiền học mỗi tháng?',
      schoolHint: 'Học phí và đồ dùng đi học.',
      schoolTold: (n) => (n === 0 ? 'Bạn nói không có bé nào đi học.' : `Bạn nói có ${n} bé đi học. Học phí và đồ dùng đi học.`),
      none: 'Không có',
      other: 'Khác',
      unsure: 'Không chắc',
      send: 'Bạn có gửi tiền cho gia đình sống ở nơi khác không?',
      no: 'Không',
      yes: 'Có',
      whoAway: 'Gửi cho ai?',
      amount: {
         kids: 'Con: bao nhiêu một tháng?',
         partner: 'Vợ/chồng: bao nhiêu một tháng?',
         parents: 'Cha mẹ: bao nhiêu một tháng?',
         others: 'Người thân khác: bao nhiêu một tháng?'
      },
      typed: 'Nhập số tiền',
      big: (a) => `${a} mỗi tháng? Sửa lại nếu không đúng.`,
      next: 'Tiếp tục',
      back: 'Quay lại',
      error: 'Không lưu được. Thử lại.',
      oneLess: (g) => `${g}: bớt một`,
      tile: (g, n) => `${g}: ${n}. Chạm để thêm một.`,
      readHome: (h) =>
         total(h) === 1
            ? 'Chỉ mình bạn ở nhà'
            : `${plus('Bạn', [
                 h.kids > 0 && `${h.kids} con`,
                 h.partner > 0 && 'vợ/chồng',
                 h.parents > 0 && `${h.parents} cha mẹ`,
                 h.others > 0 && `${h.others} người thân`
              ])} = ${total(h)} người ở nhà`,
      readMonth: (php, unsure) =>
         php
            ? unsure
               ? `${php} + một khoản chưa chắc, mỗi tháng`
               : `${php} cho gia đình mỗi tháng`
            : unsure
              ? 'Chưa chắc bao nhiêu mỗi tháng'
              : 'Không gửi tiền cho gia đình hằng tháng'
   }
};
