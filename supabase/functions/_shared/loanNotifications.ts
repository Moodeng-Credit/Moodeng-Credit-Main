import { facebookProfileLink } from './facebookLink.ts';
import { feeDiscountTeamNote } from './feeDiscountAmount.ts';
import { payOnlyLine } from './payOnlyInApp.ts';
import { buildRepayRewardLine, type RepayRewardPreview } from './repayReward.ts';

export type LoanNotificationType =
   | 'funded'
   | 'urgent_reminder'
   | 'final_reminder'
   | 'due_today'
   | 'weekly_digest'
   | 'overdue'
   | 'repayment_received'
   | 'repayment_team_feed'
   | 'team_due_today'
   | 'team_overdue'
   | 'request_expired'
   | 'team_funded'
   | 'team_repaid';

export type LoanNotificationLoan = {
   tracking_id: string;
   loan_amount: number;
   total_repayment_amount: number;
   repaid_amount?: number | null;
   due_date: string | null;
   funded_at: string | null;
   created_at?: string | null;
   borrower_user_id: string | null;
   lender_user_id: string | null;
   repayment_status?: string | null;
   updated_at?: string | null;
   borrower_username?: string | null;
   lender_username?: string | null;
   lender_wallet?: string | null;
   hash?: string[] | null;
   /** 'ID' = Indonesia track: team posts are marked 🇮🇩. */
   market?: string | null;
   /** 'walt_manual' = paid by hand from Binance TH straight to their Walt (BNB Chain). */
   funding_method?: string | null;
   /** Indonesia rupiah peg: the fixed rupiah owed and the rupiah repaid so far (null = not pegged). */
   repay_idr?: number | string | null;
   repaid_idr?: number | string | null;
   /** Fee discount (_shared/feeDiscountAmount.ts). The note is set on the copy a borrower / lender text is built from. */
   fee_discount_amount?: number | string | null;
   fee_discount_state?: string | null;
   fee_discount_note?: string | null;
};

export type LoanNotificationRecipient = {
   username: string | null;
   telegram_username?: string | null;
   email?: string | null;
   chat_id?: number | string | null;
   /** Push channel opt-out. Undefined is treated as opted in, matching the column default. */
   notif_push?: boolean | null;
   /** SendPulse contact id from the "Confirm Facebook" flow; set only for Messenger-verified borrowers. */
   messenger_psid?: string | null;
   /** SendPulse WhatsApp contact id from the "Confirm WhatsApp" opt-in; set only once they sent their code. */
   whatsapp_contact_id?: string | null;
   /** WhatsApp reminders opt-out (STOP). Undefined is treated as opted in, matching the column default. */
   notif_whatsapp?: boolean | null;
   /** Viber number confirmed with a code (digits, no +); reminders go out through the Viber relay. */
   viber_number?: string | null;
   /** Viber reminders opt-out. Undefined is treated as opted in, matching the column default. */
   notif_viber?: boolean | null;
   trust_points_total?: number | string | null;
   trust_points_reward?: number | string | null;
   trust_points_reward_kind?: 'potential' | 'earned';
   /** 'ID' = Indonesia track: always told on Telegram, in Bahasa (idTrack.ts). */
   market?: string | null;
   /** 'en' → English for the Indonesia-track Telegram copy; anything else → Bahasa. */
   preferred_locale?: string | null;
};

export type LoanNotificationAggregate = {
   count: number;
   totalAmount: number;
   dueLabel?: string;
   nextDueDate?: string | null;
   /** Overdue only: a later check-in (day 3 / day 7) rather than the first overdue notice. */
   followUp?: boolean;
   /** Indonesia rupiah peg: rupiah left over these loans, when every one is pegged (else null/undefined). */
   totalIdr?: number | null;
   /** Due reminders: what paying on time is worth (food voucher / streak), for the reward line. */
   reward?: RepayRewardPreview | null;
};

type DetailTone = 'default' | 'good' | 'warn';

type DetailRow = {
   label: string;
   value: string;
   icon?: string;
   tone?: DetailTone;
};

type EmailContent = {
   /** An amber box above the button ("Pay only in your own account…"). */
   notice?: string;
   subject: string;
   title: string;
   intro: string;
   amountLabel: string;
   amountValue: string;
   details: DetailRow[];
   highlightTitle: string;
   highlightCopy: string;
   highlightValue: string;
   ctaLabel: string;
   ctaHref: string;
   supportText: string;
   telegramText: string;
   text: string;
};

const toNumber = (value: number | string | null | undefined) => {
   const numberValue = Number(value ?? 0);
   return Number.isFinite(numberValue) ? numberValue : 0;
};

export const getLoanOutstandingAmount = (loan: Pick<LoanNotificationLoan, 'total_repayment_amount' | 'repaid_amount'>) =>
   Math.max(0, toNumber(loan.total_repayment_amount) - toNumber(loan.repaid_amount));

const formatCurrency = (amount: number) =>
   new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2
   }).format(toNumber(amount));

const formatUsdcAmount = (amount: number) => `${formatCurrency(amount)} USDC`;

const formatTrustPoints = (pointsTotal: number | string | null | undefined) => {
   const points = Number(pointsTotal ?? 0) / 1_000_000;
   const formattedPoints = new Intl.NumberFormat('en-US', {
      maximumFractionDigits: points % 1 === 0 ? 0 : 1
   }).format(Number.isFinite(points) ? points : 0);

   return `${formattedPoints} pts`;
};

const formatDate = (dateValue: string | null, zone: 'UTC' | 'Asia/Manila' = 'UTC') => {
   if (!dateValue) {
      return 'N/A';
   }

   const parsedDate = new Date(dateValue);
   if (Number.isNaN(parsedDate.getTime())) {
      return 'N/A';
   }

   // Date only: borrowers and lenders never see a clock time. A due date is a calendar date stored
   // as midnight UTC, so it's read in UTC; a moment (funded / paid / posted) is read on the Manila
   // calendar, where most borrowers are.
   return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: zone
   }).format(parsedDate);
};

const getEnvValue = (key: string) => {
   if (typeof Deno !== 'undefined' && 'env' in Deno) {
      return Deno.env.get(key);
   }

   if (typeof process !== 'undefined' && process.env) {
      return process.env[key];
   }

   return undefined;
};

const getConfiguredUrl = (key: string) => {
   const value = getEnvValue(key);
   return value && /^https?:\/\//.test(value) ? value : undefined;
};

const getSiteUrl = () => {
   const configuredUrl = getConfiguredUrl('VITE_SITE_URL') ?? getConfiguredUrl('MOODENG_APP_URL') ?? 'https://moodeng.app';
   return configuredUrl.replace(/\/$/, '');
};

const buildAppLink = (path: string) => `${getSiteUrl()}${path.startsWith('/') ? path : `/${path}`}`;

// Short 0x1234…abcd form for wallet addresses in notification text.
const shortenWallet = (address?: string | null) => {
   const value = (address ?? '').trim();
   if (!/^0x[0-9a-fA-F]{40}$/.test(value)) return '';
   return `${value.slice(0, 6)}…${value.slice(-4)}`;
};

// Basescan link for a confirmed on-chain transaction hash. Returns '' for anything that isn't a
// real 32-byte tx hash (e.g. a Base Account userOperation hash, which 404s on the explorer).
// "bsc:0x…" = a BNB Chain tx (Indonesia track: loans paid by hand to Walt, idManualFunding.ts).
export const buildTxExplorerLink = (hash?: string | null) => {
   const raw = (hash ?? '').trim();
   const onBsc = raw.startsWith('bsc:');
   const value = onBsc ? raw.slice(4) : raw;
   if (!/^0x[0-9a-fA-F]{64}$/.test(value)) return '';
   return onBsc ? `https://bscscan.com/tx/${value}` : `https://basescan.org/tx/${value}`;
};

const buildDashboardLink = () => buildAppLink('/dashboard');

const buildRepayLink = () => buildAppLink('/repay');

const buildSupportLink = () => buildAppLink('/support');

const buildHeroImageUrl = () => getConfiguredUrl('MOODENG_EMAIL_HIPPO_URL') ?? `${getSiteUrl()}/hippos/hippo-purple-envelope-email.png`;

const telegramUrl = 'https://t.me/jimmymoodengcredit';
const facebookUrl = 'https://www.facebook.com/profile.php?id=61589106561061';
const calendlyUrl = 'https://calendly.com/moodengcredit/30min';
// Who the "Connect" check-in is signed by. Kept human on purpose — change to whoever is doing
// borrower outreach (or override via CONNECT_SENDER_NAME).
const connectSenderName = getEnvValue('CONNECT_SENDER_NAME')?.trim() || 'George';

const escapeHtml = (value: string | number) =>
   String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const normalizeNotificationText = (text: string) =>
   text
      .replace(/\r\n/g, '\n')
      .replace(/\n[ \t]*\n+/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .trimEnd();

// Messenger can only message someone for 24 hours after their last message. Sending REWARD the day
// before reopens it (messengerRewardReply.ts answers), so the due-day Messenger reminder gets through.
const MESSENGER_PAGE_CHAT_URL = 'https://www.messenger.com/t/1148756028310286';
export const buildMessengerReopenLine = (recipient: Pick<LoanNotificationRecipient, 'messenger_psid'>): string | null =>
   recipient.messenger_psid
      ? `Want tomorrow's reminder on Messenger? Send REWARD to our Facebook Page: ${MESSENGER_PAGE_CHAT_URL}`
      : null;

const formatLoanCount = (count: number) => `${count} ${count === 1 ? 'loan' : 'loans'}`;

const getRecipientName = (recipient: LoanNotificationRecipient) => recipient.username?.trim() || 'there';

const getTelegramRecipientName = (recipient: LoanNotificationRecipient) => {
   const username = (recipient.telegram_username ?? recipient.username)?.trim().replace(/^@/, '');
   return username ? `@${username}` : getRecipientName(recipient);
};

const getRecipientTrustPointReward = (recipient: LoanNotificationRecipient) => {
   const reward = toNumber(recipient.trust_points_reward);
   if (reward <= 0) {
      return null;
   }

   return `+${formatTrustPoints(recipient.trust_points_reward)}`;
};

const buildTrustPointHighlight = (
   recipient: LoanNotificationRecipient,
   copy: {
      potential: string;
      earned?: string;
      fallback: string;
      fallbackValue?: string;
   }
) => {
   const reward = getRecipientTrustPointReward(recipient);
   const isEarnedReward = recipient.trust_points_reward_kind === 'earned';

   if (reward) {
      return {
         title: isEarnedReward ? 'Pandesal points earned' : 'Pandesal points to earn',
         copy: isEarnedReward ? (copy.earned ?? 'This action unlocked eligible milestones.') : copy.potential,
         value: reward,
         textLine: `${isEarnedReward ? 'Pandesal points earned' : 'Pandesal points to earn'}: ${reward}. ${
            isEarnedReward ? (copy.earned ?? 'This action unlocked eligible milestones.') : copy.potential
         }`
      };
   }

   return {
      title: 'Pandesal points',
      copy: copy.fallback,
      value: copy.fallbackValue ?? 'Review',
      textLine: `Pandesal points note: ${copy.fallback}`
   };
};

const toneStyles = {
   default: {
      bg: '#f5ecff',
      color: '#6010d2'
   },
   good: {
      bg: '#d9f7e5',
      color: '#148240'
   },
   warn: {
      bg: '#fff2c8',
      color: '#9a6700'
   }
};

const emailFontFamily = "-apple-system,BlinkMacSystemFont,'SF Pro','SF Pro Display','SF Pro Text','Segoe UI',Roboto,Arial,sans-serif";
const emailRegularWeight = 400;
const emailMediumWeight = 500;
const emailSemiboldWeight = 590;
const emailTightTracking = 0;
const emailBodyTracking = 0;
const emailFooterSize = 12;
const emailHelperSize = 13;
const emailLabelSize = 14;
const emailActionSize = 16;
const emailAmountSize = 14;
const emailTitleSize = 24;

const getUsdcAmountParts = (amountValue: string) => {
   const usdcSuffix = ' USDC';

   if (!amountValue.endsWith(usdcSuffix)) {
      return {
         isUsdc: false,
         numericValue: amountValue
      };
   }

   return {
      isUsdc: true,
      numericValue: amountValue.slice(0, -usdcSuffix.length)
   };
};

const renderUsdcToken = () =>
   `<span class="moodeng-usdc-icon" style="display:inline-block;width:14px;height:14px;margin-right:4px;border:1.25px solid #fdfcfd;border-radius:999px;color:#fdfcfd;font-size:8px;line-height:13px;text-align:center;vertical-align:-2px;">$</span>USDC`;

const renderDetailRows = (rows: DetailRow[]) =>
   rows
      .map((row, index) => {
         const tone = toneStyles[row.tone ?? 'default'];
         const borderTop = index === 0 ? '' : 'border-top:1px solid #e4d8f0;';

         return `<tr>
                  <td style="${borderTop}padding:8px 0;width:32px;vertical-align:middle;">
                    <span style="display:inline-block;width:24px;height:24px;border-radius:999px;background:${tone.bg};color:${tone.color};font-size:${emailFooterSize}px;line-height:24px;font-weight:${emailSemiboldWeight};text-align:center;">${row.icon ?? '&bull;'}</span>
                  </td>
                  <td style="${borderTop}padding:8px 8px 8px 0;color:#100733;font-size:${emailLabelSize}px;line-height:19px;font-weight:${emailMediumWeight};letter-spacing:${emailBodyTracking};">${escapeHtml(row.label)}</td>
                  <td style="${borderTop}padding:8px 0;color:${tone.color};font-size:${emailLabelSize}px;line-height:19px;font-weight:${emailMediumWeight};letter-spacing:${emailBodyTracking};text-align:right;white-space:nowrap;">${escapeHtml(row.value)}</td>
                </tr>`;
      })
      .join('');

const buildTelegramLink = (text: string) => `${telegramUrl}?text=${encodeURIComponent(text)}`;

const buildLoanEmailHtml = (content: EmailContent, recipient: LoanNotificationRecipient) => {
   const heroImageUrl = buildHeroImageUrl();
   const name = getRecipientName(recipient);
   const amountParts = getUsdcAmountParts(content.amountValue);
   const amountLineColspan = amountParts.isUsdc ? '' : ' colspan="2"';
   const amountTokenCell = amountParts.isUsdc
      ? `<td align="center" class="moodeng-usdc-cell" style="width:68px;padding:0 8px;border-left:1px solid rgba(28,5,61,0.16);border-radius:0 11px 11px 0;background:#2775ca;color:#fdfcfd;font-size:${emailHelperSize}px;line-height:20px;font-weight:${emailMediumWeight};letter-spacing:0;white-space:nowrap;">${renderUsdcToken()}</td>`
      : '';
   return `<div style="margin:0;padding:0;background:#f9f8fa;font-family:${emailFontFamily};color:#100733;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;">
  <style>
    @media only screen and (max-width:480px) {
      .moodeng-shell { padding:8px !important; }
      .moodeng-email { max-width:430px !important; }
      .moodeng-body { padding:16px !important; }
      .moodeng-title { font-size:${emailTitleSize}px !important; line-height:27px !important; }
      .moodeng-hero-img { width:126px !important; max-width:126px !important; }
      .moodeng-amount-value { font-size:${emailAmountSize}px !important; line-height:24px !important; }
      .moodeng-usdc-cell { width:66px !important; padding:0 8px !important; font-size:${emailHelperSize}px !important; line-height:20px !important; }
    }
  </style>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;background:#f9f8fa;">
    <tr>
      <td align="center" class="moodeng-shell" style="padding:16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="moodeng-email" style="width:100%;max-width:430px;border-collapse:separate;border-spacing:0;background:#fdfcfd;border:1px solid #e4d8f0;border-radius:14px;overflow:hidden;">
          <tr>
            <td align="center" style="padding:16px;background:#1c053d;background:linear-gradient(135deg,#1c053d 0%,#170443 52%,#100229 100%);color:#fdfcfd;">
              <div style="font-size:20px;line-height:24px;font-weight:${emailSemiboldWeight};letter-spacing:${emailTightTracking};text-align:center;">Moodeng Credit</div>
            </td>
          </tr>
          <tr>
            <td class="moodeng-body" style="padding:16px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
                <tr>
                  <td style="padding:0 10px 12px 0;vertical-align:top;">
                    <p style="margin:0 0 4px;color:#5d24e8;font-size:${emailActionSize}px;line-height:20px;font-weight:${emailMediumWeight};letter-spacing:${emailBodyTracking};">Hi ${escapeHtml(name)},</p>
                    <h1 class="moodeng-title" style="margin:0 0 6px;max-width:200px;color:#1c053d;font-size:${emailTitleSize}px;line-height:27px;font-weight:${emailSemiboldWeight};letter-spacing:${emailTightTracking};">${escapeHtml(content.title)}</h1>
                    <p style="margin:0;max-width:170px;color:#33294c;font-size:${emailLabelSize}px;line-height:20px;font-weight:${emailRegularWeight};letter-spacing:${emailBodyTracking};">${escapeHtml(content.intro)}</p>
                  </td>
                  <td align="right" style="padding:0 0 12px;vertical-align:top;width:126px;">
                    <img class="moodeng-hero-img" src="${escapeHtml(heroImageUrl)}" alt="Moodeng mascot" width="126" style="display:block;width:126px;max-width:126px;height:auto;border:0;" />
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;margin:0 0 10px;border-collapse:separate;border-spacing:0;border:1px solid #e4d8f0;border-radius:12px;overflow:hidden;background:#fdfcfd;">
                <tr>
                  <td${amountLineColspan} style="padding:10px 12px;color:#33294c;font-size:${emailLabelSize}px;line-height:24px;font-weight:${emailMediumWeight};letter-spacing:${emailBodyTracking};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(content.amountLabel)}: <span class="moodeng-amount-value" style="color:#1c053d;font-size:${emailAmountSize}px;line-height:24px;font-weight:${emailMediumWeight};letter-spacing:${emailBodyTracking};white-space:nowrap;">${escapeHtml(amountParts.numericValue)}</span></td>
                  ${amountTokenCell}
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;margin:0 0 10px;border-collapse:separate;border-spacing:0;border:1px solid #e4d8f0;border-radius:12px;background:#fdfcfd;padding:0 10px;">
                ${renderDetailRows(content.details)}
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;margin:0 0 10px;border-collapse:separate;border-spacing:0;border:1px solid #e4d8f0;border-radius:12px;background:#fbf8ff;">
                <tr>
                  <td style="padding:10px;width:36px;vertical-align:middle;">
                    <span style="display:inline-block;width:28px;height:28px;border-radius:999px;background:#6010d2;background:linear-gradient(135deg,#8f54ff 0%,#6010d2 100%);color:#fdfcfd;font-size:${emailLabelSize}px;line-height:28px;font-weight:${emailSemiboldWeight};text-align:center;">&#9734;</span>
                  </td>
                  <td style="padding:10px 8px 10px 0;vertical-align:middle;">
                    <p style="margin:0 0 2px;color:#100733;font-size:${emailLabelSize}px;line-height:17px;font-weight:${emailSemiboldWeight};letter-spacing:${emailBodyTracking};">${escapeHtml(content.highlightTitle)}</p>
                    <p style="margin:0;color:#33294c;font-size:${emailHelperSize}px;line-height:18px;font-weight:${emailRegularWeight};letter-spacing:${emailBodyTracking};">${escapeHtml(content.highlightCopy)}</p>
                  </td>
                  <td align="right" style="padding:10px;color:#6010d2;font-size:${emailActionSize}px;line-height:20px;font-weight:${emailSemiboldWeight};letter-spacing:${emailTightTracking};white-space:nowrap;">${escapeHtml(content.highlightValue)}</td>
                </tr>
              </table>

              ${
                 content.notice
                    ? `<p style="margin:0 0 10px;padding:10px 12px;border:1px solid #f1d58a;border-radius:12px;background:#fff8e1;color:#6b4a00;font-size:${emailLabelSize}px;line-height:20px;">${escapeHtml(content.notice)}</p>`
                    : ''
              }
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;margin:0 0 10px;border-collapse:collapse;">
                <tr>
                  <td align="center">
                    <a href="${escapeHtml(content.ctaHref)}" style="display:block;border-radius:16px;background:#6010d2;color:#fdfcfd;text-align:center;text-decoration:none;font-size:${emailActionSize}px;line-height:20px;font-weight:${emailSemiboldWeight};letter-spacing:${emailBodyTracking};padding:14px 20px;">${escapeHtml(content.ctaLabel)} &rarr;</a>
                  </td>
                </tr>
              </table>

            </td>
          </tr>
          <tr>
            <td style="padding:14px 16px 0;background:#f3e8ff;border-top:1px solid #e4d8f0;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;margin:0 0 10px;border-collapse:separate;border-spacing:0;border:1px solid #e4d8f0;border-radius:12px;background:#fbf8ff;">
                <tr>
                  <td style="padding:12px 0 8px 12px;width:40px;vertical-align:middle;">
                    <span style="display:inline-block;width:28px;height:28px;border-radius:999px;background:#eadcff;color:#6010d2;font-size:${emailActionSize}px;line-height:28px;font-weight:${emailSemiboldWeight};text-align:center;">?</span>
                  </td>
                  <td style="padding:12px 12px 8px 0;vertical-align:middle;">
                    <p style="margin:0 0 2px;color:#100733;font-size:${emailLabelSize}px;line-height:17px;font-weight:${emailSemiboldWeight};letter-spacing:${emailBodyTracking};">Questions?</p>
                    <p style="margin:0;color:#33294c;font-size:${emailHelperSize}px;line-height:18px;font-weight:${emailRegularWeight};letter-spacing:${emailBodyTracking};">${escapeHtml(content.supportText)}</p>
                  </td>
                </tr>
                <tr>
                  <td colspan="2" style="padding:2px 12px 12px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
                      <tr>
                        <td style="padding-right:5px;">
                          <a href="${escapeHtml(buildTelegramLink(content.telegramText))}" style="display:block;border:1px solid #6010d2;border-radius:10px;color:#6010d2;text-align:center;text-decoration:none;font-size:${emailLabelSize}px;line-height:18px;font-weight:${emailSemiboldWeight};letter-spacing:${emailBodyTracking};padding:10px 8px;">Telegram</a>
                        </td>
                        <td style="padding-left:5px;">
                          <a href="${facebookUrl}" style="display:block;border:1px solid #6010d2;border-radius:10px;color:#6010d2;text-align:center;text-decoration:none;font-size:${emailLabelSize}px;line-height:18px;font-weight:${emailSemiboldWeight};letter-spacing:${emailBodyTracking};padding:10px 8px;">Facebook</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

            </td>
          </tr>
          <tr>
            <td align="center" style="padding:2px 16px 14px;background:#f3e8ff;color:#786790;font-size:${emailFooterSize}px;line-height:16px;font-weight:${emailRegularWeight};letter-spacing:${emailBodyTracking};text-align:center;">
              <span>Thanks for choosing Moodeng Credit.</span>
              <span style="display:inline-block;padding:0 6px;color:#8336f0;font-size:13px;line-height:13px;">&hearts;</span>
              <span>We're here to help you grow.</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>`;
};

// Repayment reminders go out as a plain, letter-style email: no mascot image, gradient header, points
// promo or social buttons. Heavily designed mail is what Gmail files under Promotions (or Spam), and a
// reminder that isn't seen is useless. The branded layout stays for the good-news emails.
const REMINDER_TYPES: LoanNotificationType[] = ['urgent_reminder', 'final_reminder', 'due_today', 'overdue'];
const DECORATIVE_DETAIL_LABELS = new Set(['Account status', 'Repayment benefit']);
const CONTACTS_NOTE = 'To make sure our reminders reach your inbox, add support@moodeng.app to your contacts.';

const buildPlainReminderHtml = (content: EmailContent, recipient: LoanNotificationRecipient, cantPayLine = false) => {
   const rows = [
      `${escapeHtml(content.amountLabel)}: <strong>${escapeHtml(content.amountValue)}</strong>`,
      ...content.details.filter((row) => !DECORATIVE_DETAIL_LABELS.has(row.label)).map((row) => `${escapeHtml(row.label)}: ${escapeHtml(row.value)}`)
   ];
   const paragraph = (html: string, extra = '') => `<p style="margin:0 0 16px;${extra}">${html}</p>`;

   return `<div style="margin:0;padding:24px 16px;background:#ffffff;font-family:${emailFontFamily};font-size:15px;line-height:22px;color:#1f1d24;">
  <div style="max-width:520px;margin:0 auto;">
    ${paragraph(`Hi ${escapeHtml(getRecipientName(recipient))},`)}
    ${paragraph(`${escapeHtml(content.title)}. ${escapeHtml(content.intro)}`)}
    ${paragraph(rows.join('<br />'))}
    ${paragraph(`<a href="${escapeHtml(content.ctaHref)}" style="color:#6010d2;font-weight:600;">${escapeHtml(content.ctaLabel)}</a>`)}${
       // Switch on: one more line. Off: nothing at all, not even a new line (the email stays byte-identical).
       cantPayLine ? `\n    ${paragraph('Can’t pay on time? Tell us: <a href="https://moodeng.app/repay" style="color:#6010d2;font-weight:600;">moodeng.app/repay</a>')}` : ''
    }
    ${paragraph(escapeHtml(payOnlyLine()))}
    ${paragraph("Need more time or stuck on something? Just reply to this email and we'll help.")}
    ${paragraph('Moodeng Credit<br />support@moodeng.app')}
    ${paragraph(escapeHtml(CONTACTS_NOTE), 'margin:24px 0 0;font-size:12px;line-height:18px;color:#77738a;')}
  </div>
</div>`;
};

// Branded "Connect" check-in email — reuses the same shell as the loan emails (purple header,
// hippo hero, Telegram/Facebook footer) but is deliberately NOT about the amount owed. It reads
// like a short personal letter, with the Telegram / free-call buttons placed BELOW the note.
export const buildConnectEmail = (rawName?: string | null): { subject: string; text: string; html: string } => {
   const name = (rawName ?? '').trim() || 'there';
   const heroImageUrl = buildHeroImageUrl();
   const sender = connectSenderName;
   const subject = 'A quick note from Moodeng \u{1F49A}';

   const p1 = `It's ${sender} from Moodeng — just wanted to check in. This isn't about chasing the loan, promise. I know the repayment steps can be fiddly and life gets busy.`;
   const p2 =
      `If anything's making it hard right now — the crypto part, the timing, or money's just tight this week — ` +
      `I'd much rather help you sort it out than have you worrying about it. You can reply straight to this email, ` +
      `message me on Telegram, or grab a quick call whenever suits you.`;
   const p3 =
      `And whenever you're back on your feet, there are a couple of easy ways to earn with us too — $10 for ` +
      `referring a friend who borrows and repays, and $10–15 for a short video about how it went. But honestly, ` +
      `right now I just want to make sure you're okay.`;

   const text = normalizeNotificationText(`Hi ${name},

${p1}

${p2}

${p3}

Message me on Telegram: ${telegramUrl}
Book a free call: ${calendlyUrl}

Talk soon,
${sender} · Moodeng Credit`);

   const para = (body: string) =>
      `<p style="margin:0 0 14px;color:#33294c;font-size:${emailLabelSize}px;line-height:22px;font-weight:${emailRegularWeight};letter-spacing:${emailBodyTracking};">${body}</p>`;

   const html = `<div style="margin:0;padding:0;background:#f9f8fa;font-family:${emailFontFamily};color:#100733;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;">
  <style>
    @media only screen and (max-width:480px) {
      .moodeng-shell { padding:8px !important; }
      .moodeng-email { max-width:430px !important; }
      .moodeng-body { padding:20px !important; }
      .moodeng-hero-img { width:104px !important; max-width:104px !important; }
    }
  </style>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;background:#f9f8fa;">
    <tr>
      <td align="center" class="moodeng-shell" style="padding:16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="moodeng-email" style="width:100%;max-width:430px;border-collapse:separate;border-spacing:0;background:#fdfcfd;border:1px solid #e4d8f0;border-radius:14px;overflow:hidden;">
          <tr>
            <td align="center" style="padding:16px;background:#1c053d;background:linear-gradient(135deg,#1c053d 0%,#170443 52%,#100229 100%);color:#fdfcfd;">
              <div style="font-size:20px;line-height:24px;font-weight:${emailSemiboldWeight};letter-spacing:${emailTightTracking};text-align:center;">Moodeng Credit</div>
            </td>
          </tr>
          <tr>
            <td class="moodeng-body" style="padding:22px 22px 20px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
                <tr>
                  <td style="padding:0 10px 8px 0;vertical-align:middle;">
                    <p style="margin:0;color:#1c053d;font-size:18px;line-height:24px;font-weight:${emailSemiboldWeight};letter-spacing:${emailTightTracking};">Hi ${escapeHtml(name)},</p>
                  </td>
                  <td align="right" style="padding:0 0 8px;vertical-align:top;width:104px;">
                    <img class="moodeng-hero-img" src="${escapeHtml(heroImageUrl)}" alt="Moodeng mascot" width="104" style="display:block;width:104px;max-width:104px;height:auto;border:0;" />
                  </td>
                </tr>
              </table>

              ${para(p1)}
              ${para(p2)}
              ${para(p3)}

              <p style="margin:0 0 18px;color:#33294c;font-size:${emailLabelSize}px;line-height:22px;font-weight:${emailRegularWeight};letter-spacing:${emailBodyTracking};">Talk soon,<br /><span style="color:#1c053d;font-weight:${emailSemiboldWeight};">${escapeHtml(sender)} · Moodeng Credit</span></p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;margin:0;border-collapse:collapse;">
                <tr>
                  <td style="padding-right:5px;width:50%;">
                    <a href="${escapeHtml(telegramUrl)}" style="display:block;border-radius:14px;background:#6010d2;color:#fdfcfd;text-align:center;text-decoration:none;font-size:${emailActionSize}px;line-height:20px;font-weight:${emailSemiboldWeight};letter-spacing:${emailBodyTracking};padding:13px 10px;white-space:nowrap;">Chat on Telegram</a>
                  </td>
                  <td style="padding-left:5px;width:50%;">
                    <a href="${escapeHtml(calendlyUrl)}" style="display:block;border:1px solid #6010d2;border-radius:14px;background:#fdfcfd;color:#6010d2;text-align:center;text-decoration:none;font-size:${emailActionSize}px;line-height:20px;font-weight:${emailSemiboldWeight};letter-spacing:${emailBodyTracking};padding:12px 10px;white-space:nowrap;">Book a free call</a>
                  </td>
                </tr>
              </table>

            </td>
          </tr>
          <tr>
            <td align="center" style="padding:14px 16px 16px;background:#f3e8ff;border-top:1px solid #e4d8f0;color:#786790;font-size:${emailFooterSize}px;line-height:16px;font-weight:${emailRegularWeight};letter-spacing:${emailBodyTracking};text-align:center;">
              <span>You can also find us on </span><a href="${facebookUrl}" style="color:#6010d2;text-decoration:none;font-weight:${emailSemiboldWeight};">Facebook</a><span> any time.</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>`;

   return { subject, text, html };
};

const buildFundedContent = (loan: LoanNotificationLoan, recipient: LoanNotificationRecipient): EmailContent => {
   const formattedLoanAmount = formatUsdcAmount(loan.loan_amount);
   const formattedTotalRepayment = formatUsdcAmount(loan.total_repayment_amount);
   const formattedDueDate = formatDate(loan.due_date);
   const formattedFundedDate = formatDate(loan.funded_at, 'Asia/Manila');
   const trustPointHighlight = buildTrustPointHighlight(recipient, {
      potential: 'Repay this loan on time to unlock eligible milestones.',
      fallback: 'Repay on time to build your borrower record.',
      fallbackValue: 'On time'
   });
   const lenderName = loan.lender_username ?? 'a lender';
   const dashboardLink = buildDashboardLink();
   const text = normalizeNotificationText(`Hi ${getRecipientName(recipient)},
Your loan ${loan.tracking_id} has been funded.
Amount funded: ${formattedLoanAmount}
Funded on: ${formattedFundedDate}
Total to repay: ${formattedTotalRepayment}
Repayment due: ${formattedDueDate}
${trustPointHighlight.textLine}
Lender: ${lenderName}
View your loan: ${dashboardLink}
${payOnlyLine()}
For help, contact support@moodeng.app`);

   return {
      subject: 'Your loan has been funded',
      title: 'Your loan has been funded',
      intro: 'Your accepted loan is funded and ready in Moodeng.',
      amountLabel: 'Amount funded',
      amountValue: formattedLoanAmount,
      details: [
         { label: 'Loan count', value: '1' },
         { label: 'Loan status', value: 'Funded', icon: '&#10003;', tone: 'good' },
         { label: 'Total to repay', value: formattedTotalRepayment },
         { label: 'Repayment due', value: formattedDueDate },
         { label: 'Funded on', value: formattedFundedDate }
      ],
      highlightTitle: trustPointHighlight.title,
      highlightCopy: trustPointHighlight.copy,
      highlightValue: trustPointHighlight.value,
      ctaLabel: 'View funded loan',
      ctaHref: dashboardLink,
      notice: payOnlyLine(),
      supportText: 'Message us if you have questions about this funded loan.',
      telegramText: `Hi Moodeng Credit, I have a question about my funded loan ${loan.tracking_id}.`,
      text
   };
};

const buildUrgentReminderContent = (recipient: LoanNotificationRecipient, aggregate?: LoanNotificationAggregate): EmailContent => {
   const count = aggregate?.count ?? 0;
   const dueLabel = aggregate?.dueLabel ?? '3 days';
   const nextDueDate = formatDate(aggregate?.nextDueDate ?? null);
   const totalToRepay = formatUsdcAmount(aggregate?.totalAmount ?? 0);
   const trustPointHighlight = buildTrustPointHighlight(recipient, {
      potential: 'Repay on time to unlock eligible milestones.',
      fallback: 'Repay on time to protect your borrower record.',
      fallbackValue: 'On time'
   });
   const repayLink = buildRepayLink();
   const text = normalizeNotificationText(`Hi ${getRecipientName(recipient)},
You have ${formatLoanCount(count)} coming due in ${dueLabel}.
Due date: ${nextDueDate}
Total to repay: ${totalToRepay}
${buildRepayRewardLine(aggregate?.reward, 'urgent_reminder') ?? ''}
${trustPointHighlight.textLine}
Open Moodeng to repay before the due date: ${repayLink}
For help, contact support@moodeng.app`);

   return {
      subject: 'Your loan is coming due',
      title: count === 1 ? 'Your loan is coming due' : 'Your loans are coming due',
      intro: buildRepayRewardLine(aggregate?.reward, 'urgent_reminder') ?? 'This is a quick reminder.',
      amountLabel: 'Total to repay',
      amountValue: totalToRepay,
      details: [
         { label: 'Loans due', value: String(count) },
         { label: 'Due date', value: nextDueDate },
         { label: 'Due in', value: dueLabel },
         { label: 'Repayment benefit', value: 'Good Standing', icon: '&#10003;', tone: 'good' }
      ],
      highlightTitle: trustPointHighlight.title,
      highlightCopy: trustPointHighlight.copy,
      highlightValue: trustPointHighlight.value,
      ctaLabel: 'Repay in Moodeng',
      ctaHref: repayLink,
      supportText: 'Start a chat if you need help with repayment.',
      telegramText: `Hi Moodeng Credit, I need help with ${formatLoanCount(count)} due in ${dueLabel}. My total to repay is ${totalToRepay}.`,
      text
   };
};

const buildFinalReminderContent = (recipient: LoanNotificationRecipient, aggregate?: LoanNotificationAggregate): EmailContent => {
   const count = aggregate?.count ?? 0;
   const dueLabel = aggregate?.dueLabel ?? '24 hours';
   const nextDueDate = formatDate(aggregate?.nextDueDate ?? null);
   const totalDue = formatUsdcAmount(aggregate?.totalAmount ?? 0);
   const trustPointHighlight = buildTrustPointHighlight(recipient, {
      potential: 'Repay on time to unlock eligible milestones.',
      fallback: 'Repay on time to protect your borrower record.',
      fallbackValue: 'On time'
   });
   const repayLink = buildRepayLink();
   const text = normalizeNotificationText(`Hi ${getRecipientName(recipient)},
You have ${formatLoanCount(count)} due within ${dueLabel}.
Due date: ${nextDueDate}
Total due: ${totalDue}
${buildRepayRewardLine(aggregate?.reward, 'final_reminder') ?? ''}
${trustPointHighlight.textLine}
Please repay soon to keep the loan current: ${repayLink}
${buildMessengerReopenLine(recipient) ?? ''}
For help, contact support@moodeng.app`);

   return {
      subject: 'Your repayment is due soon',
      title: count === 1 ? 'Your loan is due soon' : 'Your loans are due soon',
      intro: buildRepayRewardLine(aggregate?.reward, 'final_reminder') ?? 'Please repay soon to keep your account in good standing.',
      amountLabel: 'Total due',
      amountValue: totalDue,
      details: [
         { label: 'Loans due', value: String(count) },
         { label: 'Due date', value: nextDueDate },
         { label: 'Due within', value: dueLabel, icon: '!', tone: 'warn' },
         { label: 'Account status', value: 'Needs action', icon: '!', tone: 'warn' }
      ],
      highlightTitle: trustPointHighlight.title,
      highlightCopy: trustPointHighlight.copy,
      highlightValue: trustPointHighlight.value,
      ctaLabel: 'Repay now',
      ctaHref: repayLink,
      supportText: buildMessengerReopenLine(recipient) ?? 'Start a chat if you need help making this repayment.',
      telegramText: `Hi Moodeng Credit, I need help with ${formatLoanCount(count)} due within ${dueLabel}. My total due is ${totalDue}.`,
      text
   };
};

const buildDueTodayContent = (recipient: LoanNotificationRecipient, aggregate?: LoanNotificationAggregate): EmailContent => {
   const count = aggregate?.count ?? 0;
   const nextDueDate = formatDate(aggregate?.nextDueDate ?? null);
   const totalDue = formatUsdcAmount(aggregate?.totalAmount ?? 0);
   const trustPointHighlight = buildTrustPointHighlight(recipient, {
      potential: 'Repay today to unlock eligible milestones.',
      fallback: 'Repay today to keep your borrower record in good standing.',
      fallbackValue: 'On time'
   });
   const repayLink = buildRepayLink();
   const text = normalizeNotificationText(`Hi ${getRecipientName(recipient)},
${formatLoanCount(count)} ${count === 1 ? 'is' : 'are'} due today.
Due date: ${nextDueDate}
Total due: ${totalDue}
${buildRepayRewardLine(aggregate?.reward, 'due_today') ?? ''}
${trustPointHighlight.textLine}
Repay any time today to stay in good standing: ${repayLink}
For help, contact support@moodeng.app`);

   return {
      subject: count === 1 ? 'Your repayment is due today' : 'Your repayments are due today',
      title: count === 1 ? 'Your loan is due today' : 'Your loans are due today',
      intro: [buildRepayRewardLine(aggregate?.reward, 'due_today'), 'You have the full day to repay.'].filter(Boolean).join(' ') || 'A friendly heads-up — you have the full day to repay.',
      amountLabel: 'Total due',
      amountValue: totalDue,
      details: [
         { label: 'Loans due', value: String(count) },
         { label: 'Due date', value: nextDueDate },
         { label: 'Due', value: 'Today', icon: '&#10003;', tone: 'good' }
      ],
      highlightTitle: trustPointHighlight.title,
      highlightCopy: trustPointHighlight.copy,
      highlightValue: trustPointHighlight.value,
      ctaLabel: 'Repay in Moodeng',
      ctaHref: repayLink,
      supportText: 'Start a chat if you need help repaying today.',
      telegramText: `Hi Moodeng Credit, I need help repaying ${formatLoanCount(count)} due today. My total due is ${totalDue}.`,
      text
   };
};

const buildOverdueContent = (recipient: LoanNotificationRecipient, aggregate?: LoanNotificationAggregate): EmailContent => {
   const count = aggregate?.count ?? 0;
   const overdueBy = aggregate?.dueLabel ?? 'overdue';
   const dueDate = formatDate(aggregate?.nextDueDate ?? null);
   const overdueAmount = formatUsdcAmount(aggregate?.totalAmount ?? 0);
   const trustPointHighlight = buildTrustPointHighlight(recipient, {
      potential: 'Repay now to unlock any eligible repayment milestones.',
      fallback: 'Bring this loan current to protect your borrower record.',
      fallbackValue: 'Review'
   });
   const repayLink = buildRepayLink();
   const text = normalizeNotificationText(`Hi ${getRecipientName(recipient)},
You have ${formatLoanCount(count)} overdue.
Due date: ${dueDate}
Overdue by: ${overdueBy}
Overdue amount: ${overdueAmount}
${trustPointHighlight.textLine}
Please repay now to bring the loan current: ${repayLink}
For help, contact support@moodeng.app`);

   const followUp = aggregate?.followUp === true;

   return {
      subject: followUp ? 'Checking in: your loan is still overdue' : 'Your loan is overdue',
      title: count === 1 ? 'Your loan is overdue' : 'Your loans are overdue',
      intro: followUp
         ? "Just checking in. If something came up, reply to this email and we'll work it out together."
         : 'Please repay as soon as you can to bring this loan current.',
      amountLabel: 'Overdue amount',
      amountValue: overdueAmount,
      details: [
         { label: count === 1 ? 'Loan overdue' : 'Loans overdue', value: String(count), icon: '!', tone: 'warn' },
         { label: 'Due date', value: dueDate, icon: '!', tone: 'warn' },
         { label: 'Overdue by', value: overdueBy, icon: '!', tone: 'warn' },
         { label: 'Account status', value: 'Needs action', icon: '!', tone: 'warn' }
      ],
      highlightTitle: trustPointHighlight.title,
      highlightCopy: trustPointHighlight.copy,
      highlightValue: trustPointHighlight.value,
      ctaLabel: 'Repay now',
      ctaHref: repayLink,
      supportText: 'Message us if you need help with this overdue loan.',
      telegramText: `Hi Moodeng Credit, I need help with ${formatLoanCount(count)} overdue. My overdue amount is ${overdueAmount}.`,
      text
   };
};

// Affiliate program (migration 20261115120000_affiliate_cash_per_friend): every repaid message mentions it.
const AFFILIATE_LINE = 'You can now earn $5 for each friend who borrows and repays → moodeng.app/refer';

const buildRepaymentReceivedContent = (loan: LoanNotificationLoan, recipient: LoanNotificationRecipient): EmailContent => {
   const amountRepaid = formatUsdcAmount(loan.repaid_amount ?? loan.total_repayment_amount);
   const formattedDueDate = formatDate(loan.due_date);
   const formattedPaidDate = formatDate(loan.updated_at ?? null, 'Asia/Manila');
   const trustPointHighlight = buildTrustPointHighlight(
      {
         ...recipient,
         trust_points_reward_kind: 'earned'
      },
      {
         potential: 'This repayment unlocked eligible milestones.',
         earned: 'This repayment unlocked eligible milestones.',
         fallback: 'Open Moodeng to review your borrower reputation.',
         fallbackValue: 'Review'
      }
   );
   const dashboardLink = buildDashboardLink();
   const text = normalizeNotificationText(`Hi ${getRecipientName(recipient)},
Your repayment for loan ${loan.tracking_id} was received.
Amount repaid: ${amountRepaid}
${loan.fee_discount_note ?? ''}
Paid on: ${formattedPaidDate}
Original due date: ${formattedDueDate}
${trustPointHighlight.textLine}
${AFFILIATE_LINE}
View your loan details: ${dashboardLink}
For help, contact support@moodeng.app`);

   return {
      subject: 'Your repayment was received',
      title: 'Your repayment was received',
      intro: loan.fee_discount_note ? `Thanks for repaying your Moodeng loan. ${loan.fee_discount_note}.` : 'Thanks for repaying your Moodeng loan.',
      amountLabel: 'Amount repaid',
      amountValue: amountRepaid,
      details: [
         { label: 'Loan count', value: '1' },
         { label: 'Loan status', value: 'Paid', icon: '&#10003;', tone: 'good' },
         { label: 'Paid on', value: formattedPaidDate, icon: '&#10003;', tone: 'good' },
         { label: 'Original due date', value: formattedDueDate },
         { label: 'Earn $5 per friend', value: 'moodeng.app/refer' }
      ],
      highlightTitle: trustPointHighlight.title,
      highlightCopy: trustPointHighlight.copy,
      highlightValue: trustPointHighlight.value,
      ctaLabel: 'View loan details',
      ctaHref: dashboardLink,
      supportText: 'Message us if this payment looks wrong.',
      telegramText: `Hi Moodeng Credit, I have a question about a loan repayment marked as received for loan ${loan.tracking_id}.`,
      text
   };
};

const buildRequestExpiredContent = (loan: LoanNotificationLoan, recipient: LoanNotificationRecipient): EmailContent => {
   const requestedAmount = formatUsdcAmount(loan.loan_amount);
   const postedDate = formatDate(loan.created_at ?? null, 'Asia/Manila');
   const supportLink = buildSupportLink();
   const text = normalizeNotificationText(`Hi ${getRecipientName(recipient)},
Your loan request ${loan.tracking_id} expired before it was funded.
Requested amount: ${requestedAmount}
Posted on: ${postedDate}
Status: Expired
Contact support if you need help connecting with a lender or deciding whether to post again: ${supportLink}
For help, contact support@moodeng.app`);

   return {
      subject: 'Your loan request expired',
      title: 'Your loan request expired',
      intro: 'Your request was not funded before it expired.',
      amountLabel: 'Requested amount',
      amountValue: requestedAmount,
      details: [
         { label: 'Loan request', value: loan.tracking_id },
         { label: 'Request status', value: 'Expired', icon: '!', tone: 'warn' },
         { label: 'Posted on', value: postedDate },
         { label: 'Next step', value: 'Contact support', icon: '!', tone: 'warn' }
      ],
      highlightTitle: 'Support can help',
      highlightCopy: 'We can help you decide whether to post again or get connected with a lender.',
      highlightValue: 'Help',
      ctaLabel: 'Contact support',
      ctaHref: supportLink,
      supportText: 'Message us if you need help reaching a lender or deciding whether to post a new request.',
      telegramText: `Hi Moodeng Credit, my loan request ${loan.tracking_id} expired and I need help connecting with a lender or deciding what to do next.`,
      text
   };
};

const buildWeeklyDigestContent = (recipient: LoanNotificationRecipient, aggregate?: LoanNotificationAggregate): EmailContent => {
   const count = aggregate?.count ?? 0;
   const nextDueDate = formatDate(aggregate?.nextDueDate ?? null);
   const totalOutstanding = formatUsdcAmount(aggregate?.totalAmount ?? 0);
   const trustPointHighlight = buildTrustPointHighlight(recipient, {
      potential: 'Repay eligible loans on time to unlock milestones.',
      fallback: 'Open Moodeng to review available milestones.',
      fallbackValue: 'Review'
   });
   const dashboardLink = buildDashboardLink();
   const text = normalizeNotificationText(`Hi ${getRecipientName(recipient)},
Here is your weekly Moodeng Credit digest.
Active loans: ${count}
Next due date: ${nextDueDate}
Total outstanding: ${totalOutstanding}
${trustPointHighlight.textLine}
Open Moodeng to review your loans: ${dashboardLink}
For help, contact support@moodeng.app`);

   return {
      subject: 'Your weekly Moodeng Credit digest',
      title: 'Your weekly loan digest',
      intro: 'Here is a quick look at your active Moodeng loans.',
      amountLabel: 'Total outstanding',
      amountValue: totalOutstanding,
      details: [
         { label: 'Active loans', value: String(count) },
         { label: 'Next due date', value: nextDueDate },
         { label: 'Repayment status', value: 'Open' },
         { label: 'Next step', value: 'Review loans' }
      ],
      highlightTitle: trustPointHighlight.title,
      highlightCopy: trustPointHighlight.copy,
      highlightValue: trustPointHighlight.value,
      ctaLabel: 'Open Moodeng',
      ctaHref: dashboardLink,
      supportText: 'Message us if any loan number looks wrong.',
      telegramText: `Hi Moodeng Credit, I have a question about my weekly digest. It shows ${count} active loans and ${totalOutstanding} outstanding.`,
      text
   };
};

export const buildLoanNotificationEmail = (
   type: LoanNotificationType,
   loan: LoanNotificationLoan | null,
   recipient: LoanNotificationRecipient,
   aggregate?: LoanNotificationAggregate,
   /** Switch reminder_answers on for them: the reminders close with "Can't pay on time? Tell us: moodeng.app/repay". */
   { cantPayLine = false }: { cantPayLine?: boolean } = {}
) => {
   let content: EmailContent;

   if (type === 'funded') {
      if (!loan) {
         throw new Error('Loan details are required for funded notifications.');
      }

      content = buildFundedContent(loan, recipient);
   } else if (type === 'urgent_reminder') {
      content = buildUrgentReminderContent(recipient, aggregate);
   } else if (type === 'final_reminder') {
      content = buildFinalReminderContent(recipient, aggregate);
   } else if (type === 'due_today') {
      content = buildDueTodayContent(recipient, aggregate);
   } else if (type === 'overdue') {
      content = buildOverdueContent(recipient, aggregate);
   } else if (type === 'repayment_received') {
      if (!loan) {
         throw new Error('Loan details are required for repayment received notifications.');
      }

      content = buildRepaymentReceivedContent(loan, recipient);
   } else if (type === 'request_expired') {
      if (!loan) {
         throw new Error('Loan details are required for request expired notifications.');
      }

      content = buildRequestExpiredContent(loan, recipient);
   } else {
      content = buildWeeklyDigestContent(recipient, aggregate);
   }

   if (REMINDER_TYPES.includes(type)) {
      return {
         subject: content.subject,
         text: `${content.text}\n${payOnlyLine()}\n${cantPayLine ? 'Can’t pay on time? Tell us: moodeng.app/repay\n' : ''}Need more time? Just reply to this email.\n${CONTACTS_NOTE}`,
         html: buildPlainReminderHtml(content, recipient, cantPayLine)
      };
   }

   return {
      subject: content.subject,
      text: content.text,
      html: buildLoanEmailHtml(content, recipient)
   };
};

export const buildLoanNotificationTelegram = (
   type: LoanNotificationType,
   loan: LoanNotificationLoan | null,
   recipient: LoanNotificationRecipient,
   aggregate?: LoanNotificationAggregate
) => {
   const name = getTelegramRecipientName(recipient);

   if (type === 'funded') {
      if (!loan) {
         throw new Error('Loan details are required for funded notifications.');
      }

      const actionUrl = buildRepayLink();
      const text = normalizeNotificationText(`Loan funded
Hi ${name}, your request for ${formatUsdcAmount(loan.loan_amount)} (${loan.tracking_id}) was funded by ${
         loan.lender_username ?? 'a lender'
      } on ${formatDate(loan.funded_at, 'Asia/Manila')}.
Repay ${formatUsdcAmount(loan.total_repayment_amount)} by ${formatDate(loan.due_date)} to stay in good standing.
${payOnlyLine()}
${actionUrl}`);

      return { actionUrl, text };
   }

   if (type === 'urgent_reminder') {
      const actionUrl = buildRepayLink();
      const dueLabel = aggregate?.dueLabel ?? '3 days';
      const text = normalizeNotificationText(`Amount coming due
Hi ${name}, you have ${formatLoanCount(aggregate?.count ?? 0)} due in ${dueLabel}.
Amount due: ${formatUsdcAmount(aggregate?.totalAmount ?? 0)}
${buildRepayRewardLine(aggregate?.reward, type) ?? 'Repay on time to stay in good standing.'}
${payOnlyLine()}
${actionUrl}`);

      return { actionUrl, text };
   }

   if (type === 'final_reminder') {
      const actionUrl = buildRepayLink();
      const text = normalizeNotificationText(`Amount coming due
Hi ${name}, you have ${formatLoanCount(aggregate?.count ?? 0)} due tomorrow.
Amount due: ${formatUsdcAmount(aggregate?.totalAmount ?? 0)}
${buildRepayRewardLine(aggregate?.reward, type) ?? 'Please make sure your wallet has the stablecoins ready so your Moodeng history stays on track.'}
${payOnlyLine()}
${actionUrl}`);

      return { actionUrl, text };
   }

   if (type === 'due_today') {
      const actionUrl = buildRepayLink();
      const text = normalizeNotificationText(`Amount due today
Hi ${name}, you have ${formatLoanCount(aggregate?.count ?? 0)} due today.
Amount due: ${formatUsdcAmount(aggregate?.totalAmount ?? 0)}
You have the full day to repay — settle any time today to stay in good standing.
${buildRepayRewardLine(aggregate?.reward, type) ?? ''}
${payOnlyLine()}
${actionUrl}`);

      return { actionUrl, text };
   }

   if (type === 'overdue') {
      const actionUrl = buildRepayLink();
      const text = normalizeNotificationText(`Amount overdue
Hi ${name}, you have ${formatLoanCount(aggregate?.count ?? 0)} overdue.
Amount overdue: ${formatUsdcAmount(aggregate?.totalAmount ?? 0)}
Please repay now so your Moodeng history can get back on track.
${payOnlyLine()}
${actionUrl}`);

      return { actionUrl, text };
   }

   if (type === 'repayment_received') {
      if (!loan) {
         throw new Error('Loan details are required for repayment received notifications.');
      }

      const actionUrl = buildDashboardLink();
      const text = normalizeNotificationText(`Repayment received
Hi ${name}, your repayment for ${loan.tracking_id} was received.
Amount repaid: ${formatUsdcAmount(loan.repaid_amount ?? loan.total_repayment_amount)}
${AFFILIATE_LINE}
${actionUrl}`);

      return { actionUrl, text };
   }

   if (type === 'request_expired') {
      if (!loan) {
         throw new Error('Loan details are required for request expired notifications.');
      }

      const actionUrl = buildSupportLink();
      const text = normalizeNotificationText(`Loan request expired
Hi ${name}, your request for ${formatUsdcAmount(loan.loan_amount)} (${loan.tracking_id}) expired before it was funded.
Contact support if you need help connecting with a lender or deciding whether to post again.
${actionUrl}`);

      return { actionUrl, text };
   }

   const actionUrl = buildDashboardLink();
   const text = normalizeNotificationText(`Weekly Moodeng update
Hi ${name}, here is your weekly loan update.
Active loans: ${aggregate?.count ?? 0}
Total outstanding: ${formatUsdcAmount(aggregate?.totalAmount ?? 0)}
Keep repayments on time to build your Moodeng history.
${actionUrl}`);

   return { actionUrl, text };
};

export const buildLenderRepaymentTelegram = (
   loan: LoanNotificationLoan,
   lender: LoanNotificationRecipient,
   borrower: Pick<LoanNotificationRecipient, 'username' | 'telegram_username'>
) => {
   const name = getTelegramRecipientName(lender);
   const borrowerName = borrower.username?.trim() || borrower.telegram_username?.trim().replace(/^@/, '') || 'A borrower';
   const actionUrl = buildDashboardLink();
   const amountRepaid = formatUsdcAmount(loan.repaid_amount ?? loan.total_repayment_amount);

   // Where the money actually landed: repayments always return to the wallet that FUNDED this loan
   // (loans.lender_wallet), which may differ from whatever wallet the lender has connected now. Spelling
   // this out — plus a verifiable tx link — heads off "I never received it" tickets when the lender is
   // looking at a different wallet. Prefer the last recorded hash (the repayment); fall back to any.
   const destinationLine = shortenWallet(loan.lender_wallet)
      ? `Sent to your funding wallet ${shortenWallet(loan.lender_wallet)} — the wallet you used for this loan.`
      : '';
   const hashes = Array.isArray(loan.hash) ? loan.hash : [];
   const explorerLink =
      hashes
         .map((h) => buildTxExplorerLink(h))
         .filter(Boolean)
         .at(-1) ?? '';
   const verifyLine = explorerLink ? `Verify on-chain: ${explorerLink}` : '';

   const text = normalizeNotificationText(`Repayment received
Hi ${name}, ${borrowerName} repaid ${amountRepaid} for ${loan.tracking_id}.
${loan.fee_discount_note ?? ''}
${destinationLine}
${verifyLine}
Thanks for supporting the Moodeng community.
${actionUrl}`);

   return { actionUrl, text };
};

// Email twin of buildLenderRepaymentTelegram. Lenders without a linked Telegram chat (and whose push
// device is asleep or unregistered) otherwise hear nothing when a borrower pays them back.
export const buildLenderRepaymentEmail = (
   loan: LoanNotificationLoan,
   lender: LoanNotificationRecipient,
   borrower: Pick<LoanNotificationRecipient, 'username' | 'telegram_username'>
) => {
   const borrowerName = borrower.username?.trim() || borrower.telegram_username?.trim().replace(/^@/, '') || 'A borrower';
   const amountRepaid = formatUsdcAmount(loan.repaid_amount ?? loan.total_repayment_amount);
   const formattedPaidDate = formatDate(loan.updated_at ?? null, 'Asia/Manila');
   const dashboardLink = buildDashboardLink();
   const fundingWallet = shortenWallet(loan.lender_wallet);
   const hashes = Array.isArray(loan.hash) ? loan.hash : [];
   const explorerLink =
      hashes
         .map((h) => buildTxExplorerLink(h))
         .filter(Boolean)
         .at(-1) ?? '';

   const details: DetailRow[] = [
      { label: 'Loan', value: loan.tracking_id },
      { label: 'Borrower', value: borrowerName },
      { label: 'Loan status', value: 'Repaid', icon: '&#10003;', tone: 'good' },
      { label: 'Paid on', value: formattedPaidDate }
   ];
   if (fundingWallet) {
      details.push({ label: 'Sent to', value: fundingWallet });
   }

   const text = normalizeNotificationText(`Hi ${getRecipientName(lender)},
${borrowerName} repaid ${amountRepaid} for loan ${loan.tracking_id}.
${loan.fee_discount_note ?? ''}
Paid on: ${formattedPaidDate}
${fundingWallet ? `Sent to your funding wallet ${fundingWallet} — the wallet you used for this loan.` : ''}
${explorerLink ? `Verify on-chain: ${explorerLink}` : ''}
View your dashboard: ${dashboardLink}
For help, contact support@moodeng.app`);

   const content: EmailContent = {
      subject: `${borrowerName} repaid your loan`,
      title: 'You got repaid',
      intro: `${borrowerName} repaid loan ${loan.tracking_id} in full. ${loan.fee_discount_note ? `${loan.fee_discount_note} ` : ''}Thanks for supporting the Moodeng community.`,
      amountLabel: 'Amount repaid',
      amountValue: amountRepaid,
      details,
      highlightTitle: 'Funds returned',
      highlightCopy: fundingWallet
         ? 'Repayments go back to the wallet that funded the loan, which may differ from the one connected now.'
         : 'Repayments go back to the wallet that funded the loan.',
      highlightValue: 'Paid',
      ctaLabel: 'Open dashboard',
      ctaHref: dashboardLink,
      supportText: 'Message us if you cannot find this repayment in your wallet.',
      telegramText: `Hi Moodeng Credit, I have a question about a repayment I received for loan ${loan.tracking_id}.`,
      text
   };

   return {
      subject: content.subject,
      text: content.text,
      html: buildLoanEmailHtml(content, lender)
   };
};

// Team-group repayment feed: the operator group (George + Emma) already receives a post for every new
// loan request via loan-request-lender-suggestions. This is the matching post for when a loan is fully
// repaid, so the team sees the full request → funded → repaid arc in one channel. Includes the funding
// wallet + a verifiable explorer link, mirroring what borrowers/lenders now see.
export const buildRepaymentTeamFeedMessage = (
   loan: LoanNotificationLoan,
   borrower: (Pick<LoanNotificationRecipient, 'username' | 'telegram_username'> & {
      facebook_name?: string | null;
      facebook_profile_url?: string | null;
   }) | null,
   lender: Pick<LoanNotificationRecipient, 'username' | 'telegram_username'> | null
) => {
   const handleName = (u?: { username?: string | null; telegram_username?: string | null } | null) => {
      const tg = u?.telegram_username?.trim().replace(/^@/, '');
      if (tg) return `@${tg}`;
      return u?.username?.trim() || 'someone';
   };
   const amountRepaid = formatUsdcAmount(loan.repaid_amount ?? loan.total_repayment_amount);
   const walletLine = shortenWallet(loan.lender_wallet) ? `Returned to funding wallet ${shortenWallet(loan.lender_wallet)}.` : '';
   const hashes = Array.isArray(loan.hash) ? loan.hash : [];
   const explorerLink =
      hashes
         .map((h) => buildTxExplorerLink(h))
         .filter(Boolean)
         .at(-1) ?? '';
   const verifyLine = explorerLink ? `Verify on-chain: ${explorerLink}` : '';
   const actionUrl = buildDashboardLink();
   // Facebook name so the team can find them on Messenger and check in after they repay.
   const fbName = borrower?.facebook_name?.trim();
   const fbUrl = facebookProfileLink(borrower?.facebook_profile_url);
   const facebookLine = fbName || fbUrl ? `Facebook: ${[fbName, fbUrl].filter(Boolean).join(' — ')}` : '';

   const text = normalizeNotificationText(`✅ ${loan.market === 'ID' ? '🇮🇩 ' : ''}Loan repaid
${handleName(borrower)} repaid ${amountRepaid}${feeDiscountTeamNote(loan)} for ${loan.tracking_id}.
${facebookLine}
Lender: ${handleName(lender)}
${walletLine}
${verifyLine}`);

   return { actionUrl, text };
};

export const getReminderWindows = (referenceDate: Date, urgentHours: number, finalHours: number) => {
   const finalEnd = new Date(referenceDate);
   finalEnd.setUTCHours(finalEnd.getUTCHours() + finalHours);

   const urgentStart = new Date(referenceDate);
   urgentStart.setUTCHours(urgentStart.getUTCHours() + finalHours);

   const urgentEnd = new Date(referenceDate);
   urgentEnd.setUTCHours(urgentEnd.getUTCHours() + urgentHours);

   return {
      final: { start: referenceDate, end: finalEnd },
      urgent: { start: urgentStart, end: urgentEnd }
   };
};
