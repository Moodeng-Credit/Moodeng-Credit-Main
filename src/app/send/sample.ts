import type { SendPagePreview } from '@/app/send/page';
import type { SendStage } from '@/lib/sendLink';

// Sample data for /send-preview/<name> (design check only, never writes). Add ?l=fil for the guide in Taglish.
const open = (
   stage?: SendStage,
   paper: string | null = null,
   reason?: string,
   sentAt = new Date().toISOString()
): SendPagePreview['link'] => ({
   stage: 'open',
   folder: 'sample',
   paper,
   last: stage ? { stage, files: 2, sent_at: sentAt, ...(reason ? { reason } : {}) } : null
});

export const SEND_PAGE_SAMPLES: Record<string, SendPagePreview> = {
   empty: { link: open() },
   // "What to send", under the button: no paper known (a Messenger bot link) = the pair picture; a known paper = its guide.
   chooser: { link: open() },
   history: { link: open(undefined, 'papers_history') },
   payslips: { link: open(undefined, 'papers_payslips') },
   lands: { link: open(undefined, 'papers_pay_lands') },
   bill: { link: open(undefined, 'papers_bill') },
   picked: { link: open(), picked: ['payslip-nov-30.pdf', 'gcash-history.pdf'] },
   blocked: { link: open(), blocked: true },
   checking: { link: open('checking') },
   // Still being read after two and a half minutes: they may leave.
   slow: { link: open('checking', null, undefined, '2026-12-16T03:00:00Z') },
   got: { link: open('got') },
   unclear: { link: open('unclear') },
   // A clear photo of the wrong thing: the real reason.
   wrong: { link: open('unclear', null, 'not_financial') },
   // The link was made for one paper: that paper's own card.
   'wrong-history': { link: open('unclear', 'papers_history', 'not_financial') },
   'wrong-payslips': { link: open('unclear', 'papers_payslips', 'not_financial') },
   'short-history': { link: open('unclear', 'papers_history', 'short_history') },
   'cut-history': { link: open('unclear', 'papers_history', 'cut_off') },
   'unread-payslips': { link: open('unclear', 'papers_payslips', 'unreadable') },
   locked: { link: open('locked') },
   expired: { link: { stage: 'expired', folder: null, paper: null, last: null } },
   missing: { link: null }
};
