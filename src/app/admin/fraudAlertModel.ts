import type { FraudAlert } from '@/app/admin/adminSupabase';

// Who and what a fraud alert is about, in plain words. The daily scan stores each kind of alert with
// its own details; this file reads them all the same way for the queue on Admin → Fraud alerts.

export interface AlertPerson {
   userId: string;
   name: string;
}

/** Both sides of a loan, for the alerts that only store a loan id. */
export interface AlertLoan {
   borrower: AlertPerson | null;
   lender: AlertPerson | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (value: unknown): string => (value == null ? '' : String(value));
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const asPerson = (id: unknown, name: unknown): AlertPerson | null => (isId(id) ? { userId: id, name: text(name) || id.slice(0, 8) } : null);

/** The loan ids to look up so every loan alert can name its people. */
export function alertLoanIds(alerts: FraudAlert[]): string[] {
   return [...new Set(alerts.map((a) => a.details?.loan_id).filter(isId))];
}

/** Everyone an alert is about, each once. Empty when it is not about a person. */
export function alertPeople(alert: FraudAlert, loans: ReadonlyMap<string, AlertLoan>): AlertPerson[] {
   const d = alert.details ?? {};
   const found: Array<AlertPerson | null> = [
      asPerson(d.user_id, d.username),
      asPerson(d.borrower_user_id, d.borrower_username),
      asPerson(d.lender_user_id, d.lender_username)
   ];
   // A mule score is filed under the person's own id.
   if (alert.signal_type === 'high_mule_risk') found.push(asPerson(alert.subject_key, d.username));
   if (Array.isArray(d.accounts)) {
      for (const account of d.accounts as Array<Record<string, unknown> | null>) found.push(asPerson(account?.user_id, account?.username));
   }
   const loan = isId(d.loan_id) ? loans.get(d.loan_id) : undefined;
   if (loan) {
      found.push(loan.borrower);
      // The lender only matters when the alert is about both sides of the loan.
      if (alert.signal_type.startsWith('counterparty_') || alert.signal_type === 'self_deal_wallet') found.push(loan.lender);
   }
   const people = new Map<string, AlertPerson>();
   for (const person of found) if (person && !people.has(person.userId)) people.set(person.userId, person);
   return [...people.values()];
}

/** What happened, in one line. The people are shown next to it, so they are not repeated here. */
export function describeAlert(alert: FraudAlert): string {
   const d = alert.details ?? {};
   const get = (key: string) => text(d[key]);
   const loan = get('tracking_id') || get('loan_id').slice(0, 8);
   switch (alert.signal_type) {
      case 'shared_wallet':
         return `Wallet ${get('wallet_address')} is on ${get('account_count')} accounts`;
      case 'self_deal_wallet':
         return `Loan ${loan}: same wallet on both sides`;
      case 'counterparty_shared_wallet':
         return `Loan ${loan}: borrower and lender have both used wallet ${get('wallet')}`;
      case 'counterparty_shared_ip':
         return `Loan ${loan}: borrower and lender signed in from the same connection`;
      case 'cross_role_shared_ip':
         return `A borrower and a lender signed in from the same connection (${get('shared_ip_count') || 1} shared)`;
      case 'datacenter_ip':
         return `Signed in through ${get('asn_org') || 'a data center'} ${get('hosting_logins')} times`;
      case 'impossible_travel':
         return `${get('location_a')} → ${get('location_b')} (${get('distance_km')} km in ${get('hours_apart')} hours)`;
      case 'subnet_cluster':
         return `${get('account_count')} accounts on one network${get('asn_org') ? ` (${get('asn_org')})` : ''}`;
      case 'shared_device':
         return `Loan ${loan}: phone shared with ${get('other_accounts')} other account(s)`;
      case 'application_colocation':
         return `Loan ${loan}: applied ${get('distance_m')} m from ${get('other_accounts')} other account(s)`;
      case 'shared_payout_destination':
         return `${get('borrower_count')} borrowers sent their loan to ${get('destination_label') || 'the same wallet'} ${get('terminal_destination')}${d.is_exchange_deposit ? ' (exchange deposit)' : ''}`;
      case 'fast_offramp':
         return `Loan ${loan}: sent to ${get('destination_label') || 'an exchange'} ${get('hours_to_offramp')} hours after funding`;
      case 'high_mule_risk': {
         const reasons = Array.isArray(d.reasons) ? d.reasons.map(text).join('; ') : '';
         return `Score ${get('score')} of 100${reasons ? `: ${reasons}` : ''}`;
      }
      case 'embedded_wallet_grant_stuck':
         return `${get('stuck_count')} wallets were started but never finished`;
      default:
         return JSON.stringify(d).slice(0, 120);
   }
}

/** Follows the money, the wallet, the phone or both sides of one loan. The rest only knows which internet connection was used. */
const STRONG = new Set([
   'self_deal_wallet',
   'counterparty_shared_wallet',
   'counterparty_shared_ip',
   'shared_payout_destination',
   'shared_wallet',
   'shared_device',
   'high_mule_risk',
   'fast_offramp'
]);
export const isStrongAlert = (type: string): boolean => STRONG.has(type);

/** The same kind of alert about the same people: one thing to decide, however often the scan found it. */
export interface AlertGroup {
   key: string;
   type: string;
   people: AlertPerson[];
   /** Newest first. */
   alerts: FraudAlert[];
}

/** One group per kind and set of people, the newest first. */
export function groupAlerts(alerts: FraudAlert[], loans: ReadonlyMap<string, AlertLoan>): AlertGroup[] {
   const groups = new Map<string, AlertGroup>();
   for (const alert of [...alerts].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
      const people = alertPeople(alert, loans);
      const who = people.length
         ? people
              .map((p) => p.userId)
              .sort()
              .join(',')
         : alert.id;
      const key = `${alert.signal_type}|${alert.review_status}|${who}`;
      const group = groups.get(key);
      if (group) group.alerts.push(alert);
      else groups.set(key, { key, type: alert.signal_type, people, alerts: [alert] });
   }
   return [...groups.values()];
}
