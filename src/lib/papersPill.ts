// The progress pill over the papers step (George, 2026-12-31: "cute bars that fill up as they edge closer to the end"): one bar a
// paper, each as full as what we really hold, and the next thing in one line. It reads the same rows and the same helpers as the
// cards (heldDays, shortHistoryDays, `want`), so the two can never disagree. Pure. Drawn by @/components/papersGuide/PapersPill.
import { otherLanguage, type OtherLanguage } from '@/lib/otherLanguages';
import { heldDays, heldMonth, paperApp } from '@/lib/paperFaults';
import { type Paper, type PaperId, paperOnlySaid, papersCanSend, type PapersLanguage, SAW_APPS } from '@/lib/papersStep';

/** done = ours · with_us = sent, not counted yet · part = some of it is here · stub = it came, nothing of it counts · empty = nothing. */
export type PillKind = 'done' | 'with_us' | 'part' | 'stub' | 'empty';
export type PillSegment = { id: PaperId; kind: PillKind; /** 0 to 1. */ fill: number };
export type PapersPill = {
   segments: PillSegment[];
   words: string;
   /** For a screen reader. */
   label: string;
   /** Where a tap goes. */
   jump: { to: 'paper'; id: PaperId } | { to: 'send' };
   /** Nothing stands between them and "Send". */
   ready: boolean;
};

/** It landed, so there is something to see; it is not enough, so it is short. */
const STUB = 0.12;
const withUs = (p: Paper, sending: ReadonlySet<PaperId>): boolean =>
   sending.has(p.id) ||
   p.state === 'reading' ||
   p.state === 'waiting_team' ||
   p.checking === true ||
   (p.state === 'missing' && Boolean(p.received));

function segment(p: Paper, sending: ReadonlySet<PaperId>, now: Date): PillSegment {
   const is = (kind: PillKind, fill: number): PillSegment => ({ id: p.id, kind, fill });
   if (withUs(p, sending)) return is('with_us', 1);
   if (p.state === 'done') return is('done', 1);
   if (p.id === 'papers_history') {
      const days = heldDays(heldMonth(p) ?? p, now);
      // Every day is there and it still is not done: never drawn as full.
      if (days && days.held > 0) return is('part', Math.min(0.95, Math.max(STUB, days.held / days.asked)));
   }
   const have = p.id === 'papers_payslips' ? (p.want ?? []).filter((w) => w.have).length : 0;
   if (have && p.want) return is('part', Math.min(0.95, have / p.want.length));
   return p.state === 'not_enough' ? is('stub', STUB) : is('empty', 0);
}

/** How many questions about it wait for their answer (the ones they may leave do not count). */
const owed = (p: Paper, sending: ReadonlySet<PaperId>): number =>
   sending.has(p.id) || p.checking === true ? 0 : (p.ask?.open.filter((q) => !q.optional).length ?? 0) + (p.whose && !p.whose.who ? 1 : 0);
/** It is in, and we still ask something about it: the paper is one part of its bar, each question another, so each answer fills it. */
function withQuestions(s: PillSegment, p: Paper, sending: ReadonlySet<PaperId>): PillSegment {
   const open = owed(p, sending);
   if (!open || (s.kind !== 'done' && s.kind !== 'with_us')) return s;
   const answered = p.ask ? Math.max(0, p.ask.total - p.ask.open.length) : 0;
   return { id: s.id, kind: 'part', fill: (1 + answered) / (1 + answered + open) };
}

/** "6 more days of GCash", "your other payslip": the next thing, as short as the card's own ask. */
function nextWords(p: Paper, fil: boolean, now: Date): string {
   if (p.code === 'locked_pdf') return fil ? 'buksan ang PDF mo' : 'open your PDF'; // FIL: native check
   if (p.code === 'garbled_print') return fil ? 'i-message kami' : 'message us'; // FIL: native check
   switch (p.id) {
      case 'papers_history': {
         const row = heldMonth(p) ?? p;
         const days = heldDays(row, now);
         if (days?.more) {
            const app = paperApp(row);
            const of = app ? SAW_APPS[app] : 'history';
            return fil ? `${days.more} araw pa ng ${of}` : `${days.more} more ${days.more === 1 ? 'day' : 'days'} of ${of}`; // FIL: native check
         }
         return fil ? 'history mo' : 'your history'; // FIL: native check
      }
      case 'papers_payslips':
         if (p.label === 'Proof of what you earn') return fil ? 'kita mo' : 'your earnings'; // FIL: native check
         if (p.code === 'half_month' || p.want?.some((w) => w.have)) return fil ? 'isa pang payslip' : 'your other payslip'; // FIL: native check
         return fil ? 'payslips mo' : 'your payslips'; // FIL: native check
      case 'papers_pay_lands':
         return fil ? 'history ng sahod mo' : 'your pay history'; // FIL: native check
      case 'papers_bill':
         return p.kind === 'medical' ? (fil ? 'papel ng ospital' : 'the medical paper') : fil ? 'ang bill' : 'the bill'; // FIL: native check
      case 'papers_electric':
         return fil ? 'electric bill mo' : 'your electric bill'; // FIL: native check
      default:
         return fil ? 'GScore mo' : 'your GScore'; // FIL: native check
   }
}

type Words = {
   in: (n: number, of: number) => string;
   next: ((what: string) => string) | null;
   question: ((n: number) => string) | null;
   allIn: string;
   allSent: string;
   /** Nothing stands in the way, but one of them was never sent: they told us (paid in cash, no electric bill), or it is not needed. */
   allSet: string;
   reading: (n: number) => string;
   team: (n: number) => string;
};
const WORDS: Record<PapersLanguage | OtherLanguage, Words> = {
   en: {
      in: (n, of) => `${n} of ${of} in`,
      next: (what) => `Next: ${what}`,
      question: (n) => (n === 1 ? 'one question' : `${n} questions`),
      allIn: 'All in. Send your request',
      allSent: 'All sent. Send your request',
      allSet: 'All set. Send your request',
      reading: (n) => `We are reading ${n} ${n === 1 ? 'paper' : 'papers'}`,
      team: (n) => `Our team is checking ${n} ${n === 1 ? 'paper' : 'papers'}`
   },
   // FIL: native check
   fil: {
      in: (n, of) => `${n} sa ${of} na`,
      next: (what) => `Sunod: ${what}`,
      question: (n) => (n === 1 ? 'isang tanong' : `${n} tanong`),
      allIn: 'Kumpleto na. I-send ang request',
      allSent: 'Na-send na lahat. I-send ang request',
      allSet: 'Ayos na lahat. I-send ang request',
      reading: (n) => `Binabasa namin ang ${n} papel`,
      team: (n) => `Tinitingnan ng team ang ${n} papel`
   },
   // The next thing is said by its row, which these pages translate.
   id: {
      in: (n, of) => `${n} dari ${of} masuk`,
      next: null,
      question: null,
      allIn: 'Lengkap. Kirim pengajuanmu',
      allSent: 'Semua terkirim. Kirim pengajuanmu',
      allSet: 'Semua siap. Kirim pengajuanmu',
      reading: (n) => `Kami sedang membaca ${n} dokumen`,
      team: (n) => `Tim kami mengecek ${n} dokumen`
   },
   th: {
      in: (n, of) => `ได้แล้ว ${n} จาก ${of}`,
      next: null,
      question: null,
      allIn: 'ครบแล้ว ส่งคำขอได้เลย',
      allSent: 'ส่งครบแล้ว ส่งคำขอได้เลย',
      allSet: 'พร้อมแล้ว ส่งคำขอได้เลย',
      reading: (n) => `เรากำลังอ่านเอกสาร ${n} ฉบับ`,
      team: (n) => `ทีมของเรากำลังตรวจ ${n} ฉบับ`
   },
   vi: {
      in: (n, of) => `Đã có ${n}/${of}`,
      next: null,
      question: null,
      allIn: 'Đủ rồi. Gửi yêu cầu của bạn',
      allSent: 'Đã gửi hết. Gửi yêu cầu của bạn',
      allSet: 'Xong cả rồi. Gửi yêu cầu của bạn',
      reading: (n) => `Chúng tôi đang đọc ${n} giấy tờ`,
      team: (n) => `Đội ngũ đang kiểm tra ${n} giấy tờ`
   }
};

/**
 * Everything the pill shows, or null: no papers on the list, no pill. sending = on their way from this phone right now. told = rows that
 * count without the paper they ask for: "I can't get this", or not needed any more. Pure.
 */
export function papersPill(
   papers: readonly Paper[],
   {
      lang,
      locale = null,
      park,
      sending = new Set(),
      told = new Set(),
      now = new Date()
   }: {
      lang: PapersLanguage;
      locale?: string | null;
      park: boolean;
      sending?: ReadonlySet<PaperId>;
      told?: ReadonlySet<PaperId>;
      now?: Date;
   }
): PapersPill | null {
   if (!papers.length) return null;
   const w = WORDS[(lang === 'fil' ? null : otherLanguage(locale)) ?? lang];
   const fil = lang === 'fil';
   const held = papers.map((p) => segment(p, sending, now));
   const segments = papers.map((p, i) => withQuestions(held[i], p, sending));
   const done = held.filter((s) => s.kind === 'done').length;
   const at = (i: number) => ({ to: 'paper' as const, id: papers[i].id });
   const count = w.in(done, papers.length);
   const make = (words: string, jump: PapersPill['jump'], ready = false): PapersPill => ({
      segments,
      words,
      // The bars said in words: how many are in, then the line.
      label: words.startsWith(count) ? words : `${count}. ${words}`,
      jump,
      ready
   });
   const then = (what: string) => (w.next ? `${count}. ${w.next(what)}` : count);

   const send = held.findIndex((s) => s.kind !== 'done' && s.kind !== 'with_us');
   if (send >= 0) return make(then(nextWords(papers[send], fil, now)), at(send));
   // Everything came. A question about one of them is still theirs to answer.
   const asks = papers.findIndex((p) => owed(p, sending) > 0);
   if (asks >= 0) return make(w.question ? then(w.question(papers.reduce((n, p) => n + owed(p, sending), 0))) : count, at(asks));
   if (!sending.size && papersCanSend({ on: true, park, papers: [...papers] }))
      return make(
         papers.some((p) => told.has(p.id) || paperOnlySaid(p)) ? w.allSet : done === papers.length ? w.allIn : w.allSent,
         { to: 'send' },
         true
      );
   const ours = segments.findIndex((s) => s.kind === 'with_us');
   const team = papers.filter((p) => p.state === 'waiting_team').length;
   const reading = segments.filter((s) => s.kind === 'with_us').length - team;
   return make(reading > 0 ? w.reading(reading) : w.team(team), at(ours));
}
