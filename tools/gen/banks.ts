/**
 * Issuer "house styles". Each renders a money event the way that issuer's alerts look. Group A styles are
 * used for training the model; group B styles (other banks, other wording) are held out.
 */
import { type AmtStyle, type R, fmtAmt, fmtDate, fmtTime } from './util';

export type Group = 'A' | 'B';
export type Channel = 'upi' | 'card' | 'imps' | 'neft' | 'atm' | 'nach' | 'autopay' | 'wallet' | 'debitcard';
export type EventKind =
  | 'spend' | 'p2p_out' | 'p2p_in' | 'salary' | 'refund' | 'atm' | 'card_payment_card' | 'card_payment_bank'
  | 'own_transfer' | 'wallet_topup' | 'emi' | 'autopay' | 'interest' | 'cashback';

export interface Account {
  key: string | null; // null => alerts from this issuer cannot be tied to an account (unknown bank / debit card)
  issuer: string;
  kind: 'bank' | 'credit_card' | 'wallet';
  /** digits exactly as the issuer prints them */
  shown: string;
  headers: string[];
  group: Group;
  style: string;
  bal: number; // paise; for cards: available limit
  limit?: number;
  /** a debit card: only card spends and ATM withdrawals, never salary or transfers */
  debitCard?: boolean;
}

export interface Ev {
  kind: EventKind;
  dir: 'debit' | 'credit';
  amt: number;
  at: number;
  acct: Account;
  ref: string;
  /** balance (bank/wallet) or available limit (card) after the event */
  bal: number;
  cpName: string;
  cpVpa: string;
  /** for card payments: the other account */
  other?: Account;
  narr?: string;
}

type Style = (e: Ev, r: R) => string | null;

const A = (e: Ev, s: AmtStyle) => fmtAmt(e.amt, s);
const B = (e: Ev, s: AmtStyle) => fmtAmt(e.bal, s);
const up = (s: string) => s.toUpperCase();

export const STYLES: Record<string, Style> = {
  // ------------------------------------------------------------------ group A
  hdfc: (e, r) => {
    const d = fmtDate(e.at, 'dd/mm/yy');
    switch (e.kind) {
      case 'spend': case 'p2p_out': case 'autopay':
        return r.chance(0.6)
          ? `Sent ${A(e, 'Rs.')}\nFrom HDFC Bank A/C *${e.acct.shown}\nTo ${up(e.cpName)}\nOn ${d}\nRef ${e.ref}\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808`
          : `Money Sent! ${A(e, 'INR ')} from HDFC Bank A/c **${e.acct.shown} to VPA ${e.cpVpa} on ${fmtDate(e.at, 'dd-mm-yy')}. UPI Ref No ${e.ref}. Not you? Call 18002586161`;
      case 'p2p_in': case 'refund':
        return `Money Received - ${A(e, 'INR ')} in HDFC Bank A/c xx${e.acct.shown} on ${fmtDate(e.at, 'dd-mm-yy')} by VPA ${e.cpVpa} (UPI Ref No ${e.ref}). Avl bal: ${B(e, 'INR ')}`;
      case 'salary':
        return `Update! ${A(e, 'INR ')} deposited in HDFC Bank A/c XX${e.acct.shown} on ${up(fmtDate(e.at, 'dd-Mon-yy'))} for NEFT Cr-CITI0000${r.digits(3)}-${e.cpName}-SALARY ${up(fmtDate(e.at, 'Mon dd').slice(0, 3))}. Avl bal ${B(e, 'INR ')}. Cheque deposits in A/C are subject to clearing`;
      case 'atm':
        return `${A(e, 'Rs.')} withdrawn from HDFC Bank A/c XX${e.acct.shown} at ATM S1AN${r.digits(4)} on ${d}. Avl bal: ${B(e, 'Rs.')}. Not you? Call 18002586161`;
      case 'card_payment_bank':
        return `${A(e, 'INR ')} debited from HDFC Bank A/c XX${e.acct.shown} on ${d} towards ${e.other!.issuer === 'hdfc' ? 'HDFC Bank' : 'your'} Credit Card XX${e.other!.shown} bill payment. Ref ${e.ref}.`;
      case 'own_transfer':
        return `${A(e, 'Rs.')} transferred from HDFC Bank A/c XX${e.acct.shown} to self a/c XX${r.digits(4)} via IMPS on ${d}. Ref ${e.ref}. Avl bal ${B(e, 'Rs.')}`;
      case 'emi':
        return `EMI of ${A(e, 'Rs ')} for loan a/c XX${r.digits(4)} debited from HDFC Bank A/c XX${e.acct.shown} on ${d}. Avl bal ${B(e, 'Rs ')}`;
      case 'interest':
        return `${A(e, 'INR ')} credited to HDFC Bank A/c XX${e.acct.shown} on ${d} towards savings interest. Avl bal ${B(e, 'INR ')}`;
      default: return null;
    }
  },
  hdfccc: (e) => {
    if (e.kind === 'spend') return `Spent ${A(e, 'Rs.')} On HDFC Bank Card ${e.acct.shown} At ${up(e.cpName)} On ${fmtDate(e.at, 'yyyy-mm-dd')}:${fmtTime(e.at, '24s')}\nNot You? To Block+Reissue Call 18002323232/SMS BLOCK CC ${e.acct.shown} to 7308080808`;
    if (e.kind === 'card_payment_card') return `Payment of ${A(e, 'Rs.')} has been credited to your HDFC Bank Credit Card XX${e.acct.shown} on ${fmtDate(e.at, 'dd-mm-yyyy')}. Thank you.`;
    if (e.kind === 'refund') return `Refund of ${A(e, 'Rs.')} from ${up(e.cpName)} credited to HDFC Bank Credit Card XX${e.acct.shown} on ${fmtDate(e.at, 'dd-mm-yy')}.`;
    return null;
  },
  hdfcdebit: (e) => (e.kind === 'spend' ? `${A(e, 'Rs.')} debited from HDFC Bank Debit Card xx${e.acct.shown} at ${up(e.cpName)} on ${fmtDate(e.at, 'yyyy-mm-dd')}. Not you? Call 18002586161` : null),
  sbi: (e, r) => {
    const d = fmtDate(e.at, 'ddMonyy');
    switch (e.kind) {
      case 'spend': case 'p2p_out': case 'autopay':
        return r.chance(0.7)
          ? `Dear UPI user A/C X${e.acct.shown} debited by ${A(e, 'bare')} on date ${d} trf to ${up(e.cpName)} Refno ${e.ref}. If not u? call 1800111109. -SBI`
          : `Your A/C XXXXX${e.acct.shown} Debited ${A(e, 'INR ')} on ${fmtDate(e.at, 'dd/mm/yy')} -Transferred to ${up(e.cpName)}. Avl Balance ${B(e, 'INR ')}-SBI`;
      case 'p2p_in': case 'refund':
        return `Dear SBI UPI User, ur A/cX${e.acct.shown} credited by ${A(e, 'Rs')} on ${d} by  (Ref no ${e.ref})`;
      case 'salary':
        return `Your A/C XXXXX${e.acct.shown} Credited ${A(e, 'INR ')} on ${fmtDate(e.at, 'dd/mm/yy')} -Deposit by NEFT ${e.cpName} SALARY. Avl Balance ${B(e, 'INR ')}-SBI`;
      case 'atm':
        return `Dear Customer, your A/c XX${e.acct.shown} is debited with ${A(e, 'Rs.')} on ${d} towards ATM WDL at S1NB${r.digits(6)}. Avl Bal ${B(e, 'Rs.')} -SBI`;
      case 'emi':
        return `Your A/C XXXXX${e.acct.shown} Debited ${A(e, 'INR ')} on ${fmtDate(e.at, 'dd/mm/yy')} -NACH DR ${e.cpName} EMI. Avl Balance ${B(e, 'INR ')}-SBI`;
      case 'interest':
        return `Your A/C XXXXX${e.acct.shown} Credited ${A(e, 'INR ')} on ${fmtDate(e.at, 'dd/mm/yy')} -Interest paid. Avl Balance ${B(e, 'INR ')}-SBI`;
      default: return null;
    }
  },
  icici: (e) => {
    const d = fmtDate(e.at, 'dd-Mon-yy');
    switch (e.kind) {
      case 'spend': case 'p2p_out':
        return `ICICI Bank Acct XX${e.acct.shown} debited for ${A(e, 'Rs ')} on ${d}; ${up(e.cpName)} credited. UPI:${e.ref}. Call 18002662 for dispute. SMS BLOCK ${e.acct.shown} to 9215676766.`;
      case 'autopay':
        return `Your ICICI Bank Acct XX${e.acct.shown} has been debited with ${A(e, 'INR ')} on ${d} for ${up(e.cpName)} via UPI AutoPay. RRN ${e.ref}.`;
      case 'p2p_in': case 'refund':
        return `Dear Customer, Acct XX${e.acct.shown} is credited with ${A(e, 'Rs ')} on ${d} from ${up(e.cpName)}. UPI:${e.ref}-ICICI Bank.`;
      case 'card_payment_bank':
        return `ICICI Bank Acct XX${e.acct.shown} debited for ${A(e, 'Rs ')} on ${d} towards Credit Card XX${e.other!.shown} payment. Ref ${e.ref}.`;
      case 'atm':
        return `ICICI Bank Acct XX${e.acct.shown} debited with ${A(e, 'INR ')} on ${d} for ATM cash withdrawal. Avl Bal ${B(e, 'INR ')}.`;
      default: return null;
    }
  },
  icicicc: (e) => {
    if (e.kind === 'spend') return `${A(e, 'INR ')} spent using ICICI Bank Card XX${e.acct.shown} on ${fmtDate(e.at, 'dd-Mon-yy')} on ${up(e.cpName)}. Avl Limit: ${B(e, 'INR ')}. If not you, call 1800 2662/SMS BLOCK ${e.acct.shown} to 9215676766`;
    if (e.kind === 'card_payment_card') return `Dear Customer, payment of ${A(e, 'INR ')} has been received on your ICICI Bank Credit Card Account XX${e.acct.shown} on ${fmtDate(e.at, 'dd-Mon-yy')}. Thank you.`;
    return null;
  },
  axis: (e, r) => {
    const stamp = `${fmtDate(e.at, 'dd-mm-yy')}, ${fmtTime(e.at, '24s')}`;
    switch (e.kind) {
      case 'spend': case 'autopay':
        return `${A(e, 'INR ')} debited\nA/c no. XX${e.acct.shown}\n${stamp}\nUPI/P2M/${e.ref}/${up(e.cpName)}\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank`;
      case 'p2p_out':
        return `${A(e, 'INR ')} debited\nA/c no. XX${e.acct.shown}\n${stamp}\nUPI/P2A/${e.ref}/${up(e.cpName)}\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank`;
      case 'p2p_in': case 'refund':
        return `${A(e, 'INR ')} credited\nA/c no. XX${e.acct.shown}\n${stamp} IST\nUPI/P2A/${e.ref}/${up(e.cpName)}\n- Axis Bank`;
      case 'salary':
        return `${A(e, 'INR ')} credited to A/c no. XX${e.acct.shown} on ${stamp} IST. Info- NEFT/AXOIC${r.digits(8)}/${e.cpName}/SALARY. Avl Bal-${B(e, 'INR ')} - Axis Bank`;
      default: return null;
    }
  },
  axiscc: (e) => {
    if (e.kind === 'spend') return `Transaction alert: ${A(e, 'INR ')} spent on Axis Bank Credit Card XX${e.acct.shown} at ${up(e.cpName)} on ${fmtDate(e.at, 'dd-mm-yy')} ${fmtTime(e.at, '24')}. Avl Lmt: ${B(e, 'INR ')}`;
    if (e.kind === 'card_payment_card') return `Payment of ${A(e, 'INR ')} received towards your Axis Bank Credit Card XX${e.acct.shown} on ${fmtDate(e.at, 'dd-mm-yy')}. Avl Lmt: ${B(e, 'INR ')}`;
    return null;
  },
  kotak: (e) => {
    const d = fmtDate(e.at, 'dd-mm-yy');
    switch (e.kind) {
      case 'spend': case 'p2p_out': case 'autopay':
        return `Sent ${A(e, 'Rs.')} from Kotak Bank AC X${e.acct.shown} to ${e.cpVpa} on ${d}.UPI Ref ${e.ref}. Not you, https://kotak.com/KBANKT/Fraud`;
      case 'p2p_in': case 'refund':
        return `Received ${A(e, 'Rs.')} in your Kotak Bank AC X${e.acct.shown} from ${e.cpVpa} on ${d}.UPI Ref:${e.ref}.`;
      case 'interest':
        return `Your Kotak Bank a/c X${e.acct.shown} is credited with ${A(e, 'Rs.')} towards interest on ${d}. Avl bal ${B(e, 'Rs.')}`;
      default: return null;
    }
  },
  sbicard: (e) => {
    if (e.kind === 'spend') return `${A(e, 'Rs.')} spent on your SBI Credit Card ending ${e.acct.shown} at ${up(e.cpName)} on ${fmtDate(e.at, 'dd/mm/yy')}. Trxn. not done by you? Report at https://sbicard.com/Dispute`;
    if (e.kind === 'card_payment_card') return `We have received payment of ${A(e, 'Rs.')} for your SBI Credit Card ending with ${e.acct.shown} on ${fmtDate(e.at, 'dd/mm/yy')}. Available limit ${B(e, 'Rs.')}.`;
    return null;
  },
  amex: (e) => {
    if (e.kind === 'spend') return `Alert: You've spent ${A(e, 'INR ')} on your AMEX card ** ${e.acct.shown} at ${up(e.cpName)} on ${fmtDate(e.at, 'dd Month yyyy')} at ${fmtTime(e.at, '12')} IST. Call 18004190691 if this was not made by you.`;
    if (e.kind === 'card_payment_card') return `Thank you for your payment of ${A(e, 'INR ')} towards your American Express Card ending ${e.acct.shown}. It has been credited on ${fmtDate(e.at, 'dd Month yyyy')}.`;
    return null;
  },
  paytm: (e) => {
    if (e.kind === 'spend') return `Paid ${A(e, 'Rs.')} to ${e.cpName} from Paytm Wallet. Updated Balance: Paytm Wallet- ${B(e, 'Rs ')}. Txn ID ${e.ref}`;
    if (e.kind === 'wallet_topup') return `${A(e, 'Rs.')} added to your Paytm Wallet. Updated balance: ${B(e, 'Rs ')}. Order ID ${e.ref}`;
    if (e.kind === 'cashback') return `Cashback of ${A(e, 'Rs.')} credited to your Paytm Wallet for your ${e.cpName} payment. Updated Balance: ${B(e, 'Rs ')}`;
    return null;
  },
  amazonpay: (e) => {
    if (e.kind === 'spend') return `${A(e, 'Rs ')} paid from your Amazon Pay balance to ${e.cpName}. Balance: ${B(e, 'Rs ')}`;
    if (e.kind === 'wallet_topup') return `You have added ${A(e, 'Rs ')} to your Amazon Pay balance. Balance: ${B(e, 'Rs ')}`;
    return null;
  },
  cosmos: (e) => (e.kind === 'spend' || e.kind === 'p2p_out'
    ? `Your a/c no. XXXXXXXX${e.acct.shown} is debited for ${A(e, 'Rs.')} on ${fmtDate(e.at, 'dd-mm-yyyy')} towards UPI/${e.ref}/${up(e.cpName)}. Cosmos Co-op Bank`
    : null),

  // ------------------------------------------------------------------ group B
  pnb: (e) => {
    const d = fmtDate(e.at, 'dd-mm-yyyy');
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out' || e.kind === 'autopay')) return `Your A/c XX${e.acct.shown} debited ${A(e, 'INR ')} on ${d} thru UPI ref no.${e.ref} to ${up(e.cpName)}. Avl Bal ${B(e, 'INR ')} -PNB`;
    if (e.kind === 'p2p_in' || e.kind === 'refund' || e.kind === 'salary') return `Your A/c XX${e.acct.shown} credited ${A(e, 'INR ')} on ${d} by ${e.kind === 'salary' ? `NEFT-${e.cpName}-SALARY` : `UPI ref no.${e.ref} from ${up(e.cpName)}`}. Avl Bal ${B(e, 'INR ')} -PNB`;
    if (e.kind === 'atm') return `Rs.${(e.amt / 100).toFixed(2)} withdrawn from A/c XX${e.acct.shown} at PNB ATM on ${d}. Avl Bal ${B(e, 'INR ')} -PNB`;
    return null;
  },
  bob: (e) => {
    const stamp = `(${fmtDate(e.at, 'yyyy-mm-dd').replace(/-/g, ':')} ${fmtTime(e.at, '24s')})`;
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out' || e.kind === 'autopay')) return `${A(e, 'Rs.')} Dr. from A/C XXXXXX${e.acct.shown} and Cr. to ${e.cpVpa}. Ref:${e.ref}. AvlBal:${B(e, 'Rs')}${stamp}. Not you? Call 18005700-BOB`;
    if (e.kind === 'p2p_in' || e.kind === 'refund') return `${A(e, 'Rs.')} Cr. to A/C XXXXXX${e.acct.shown} from ${e.cpVpa}. Ref:${e.ref}. AvlBal:${B(e, 'Rs')}${stamp} -BOB`;
    return null;
  },
  canara: (e) => {
    const d = fmtDate(e.at, 'dd/mm/yyyy');
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out' || e.kind === 'autopay')) return `An amount of ${A(e, 'INR ')} has been DEBITED to your account XXX${e.acct.shown} on ${d} towards UPI/${e.ref}/DR/${up(e.cpName)}. Total Avail.bal ${B(e, 'INR ')} - Canara Bank`;
    if (e.kind === 'p2p_in' || e.kind === 'refund') return `An amount of ${A(e, 'INR ')} has been CREDITED to your account XXX${e.acct.shown} on ${d} towards UPI/${e.ref}/CR/${up(e.cpName)}. Total Avail.bal ${B(e, 'INR ')} - Canara Bank`;
    return null;
  },
  union: (e) => {
    const d = `${fmtDate(e.at, 'dd-mm-yyyy')} ${fmtTime(e.at, '24s')}`;
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out')) return `A/c *${e.acct.shown} Debited for ${A(e, 'Rs:')} on ${d} by Mob Bk ref no ${e.ref} Avl Bal ${B(e, 'Rs:')}.If not you, Call 1800222243 -Union Bank of India`;
    if (e.kind === 'p2p_in' || e.kind === 'salary') return `A/c *${e.acct.shown} Credited for ${A(e, 'Rs:')} on ${d} by ${e.kind === 'salary' ? `NEFT ${e.cpName} SALARY` : `UPI ref no ${e.ref}`} Avl Bal ${B(e, 'Rs:')} -Union Bank of India`;
    return null;
  },
  idfc: (e) => {
    const d = fmtDate(e.at, 'dd/mm/yyyy');
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out' || e.kind === 'autopay')) return `Your A/C XXXXXXX${e.acct.shown} has been debited with ${A(e, 'INR ')} on ${d} for NEFT/IMPS/UPI transaction to ${e.cpName}. New Bal: ${B(e, 'INR ')}. Not you? Call 18004194332. Team IDFC FIRST Bank`;
    if (e.kind === 'p2p_in' || e.kind === 'salary' || e.kind === 'refund') return `Your A/C XXXXXXX${e.acct.shown} has been credited with ${A(e, 'INR ')} on ${d} from ${e.kind === 'salary' ? `${e.cpName} SALARY` : e.cpName}. New Bal: ${B(e, 'INR ')}. Team IDFC FIRST Bank`;
    return null;
  },
  indusind: (e) => {
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out')) return `IndusInd Bank: ${A(e, 'INR ')} debited from A/c XXXX${e.acct.shown} towards ${up(e.cpName)} on ${up(fmtDate(e.at, 'dd-Mon-yy'))}. IMPS Ref ${e.ref}. Bal ${B(e, 'INR ')}`;
    return null;
  },
  induscc: (e) => {
    if (e.kind === 'spend') return `Your IndusInd Credit Card XX${e.acct.shown} has been used for ${A(e, 'INR ')} at ${up(e.cpName)} on ${fmtDate(e.at, 'dd/mm/yy')}. Available Limit: ${B(e, 'INR ')}`;
    if (e.kind === 'card_payment_card') return `Thank you! Payment of ${A(e, 'INR ')} is received for your IndusInd Credit Card XX${e.acct.shown}. Available Limit: ${B(e, 'INR ')}`;
    return null;
  },
  yes: (e) => {
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out' || e.kind === 'autopay')) return `${A(e, 'INR ')} debited from YES BANK A/c XXXX${e.acct.shown} on ${up(fmtDate(e.at, 'dd-Mon-yy'))} to VPA ${e.cpVpa} (UPI Ref No ${e.ref}). Avl Bal ${B(e, 'INR ')}`;
    if (e.kind === 'p2p_in') return `${A(e, 'INR ')} credited to YES BANK A/c XXXX${e.acct.shown} on ${up(fmtDate(e.at, 'dd-Mon-yy'))} from VPA ${e.cpVpa} (UPI Ref No ${e.ref}). Avl Bal ${B(e, 'INR ')}`;
    return null;
  },
  rblcc: (e) => {
    if (e.kind === 'spend') return `${A(e, 'Rs0')} spent on your RBL Bank credit card ending ${e.acct.shown} at ${up(e.cpName)} on ${fmtDate(e.at, 'dd-mm-yyyy')}. Avl limit ${B(e, 'Rs0')}.`;
    if (e.kind === 'card_payment_card') return `RBL Bank: We have received your payment of ${A(e, 'Rs0')} towards credit card ending ${e.acct.shown}. Avl limit ${B(e, 'Rs0')}.`;
    return null;
  },
  federal: (e) => {
    const d = fmtDate(e.at, 'ddMONyyyy');
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out' || e.kind === 'emi')) return `${A(e, 'Rs ')} debited from your A/c XX${e.acct.shown} to ${up(e.cpName)} via IMPS on ${d}. Ref ${e.ref}. Bal ${B(e, 'Rs ')} -Federal Bank`;
    if (e.kind === 'p2p_in' || e.kind === 'salary') return `${A(e, 'Rs ')} credited to your A/c XX${e.acct.shown} from ${up(e.cpName)}${e.kind === 'salary' ? ' SALARY' : ''} via NEFT on ${d}. Bal ${B(e, 'Rs ')} -Federal Bank`;
    return null;
  },
  idbi: (e) => {
    const d = up(fmtDate(e.at, 'ddMonyy'));
    if (e.kind === 'salary') return `Your IDBI Bank A/C XX${e.acct.shown} credited ${A(e, 'INR ')} on ${d} towards SALARY ${e.cpName}. Bal ${B(e, 'INR ')}`;
    if (e.kind === 'interest') return `Your IDBI Bank A/C XX${e.acct.shown} credited ${A(e, 'INR ')} on ${d} towards INTEREST. Bal ${B(e, 'INR ')}`;
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out')) return `Your IDBI Bank A/C XX${e.acct.shown} debited ${A(e, 'INR ')} on ${d} towards ${up(e.cpName)}. Bal ${B(e, 'INR ')}`;
    if (e.kind === 'atm') return `Your IDBI Bank A/C XX${e.acct.shown} debited ${A(e, 'INR ')} on ${d} towards ATM WDL. Bal ${B(e, 'INR ')}`;
    return null;
  },
  au: (e) => {
    const d = fmtDate(e.at, 'dd-mm-yyyy');
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out' || e.kind === 'emi')) return `Dear Customer, your AU Bank a/c XX${e.acct.shown} is debited with ${A(e, 'Rs ')} on ${d} towards ${up(e.cpName)}. Avl Bal: ${B(e, 'Rs ')}`;
    if (e.kind === 'refund') return `Dear Customer, your AU Bank a/c XX${e.acct.shown} is credited with ${A(e, 'Rs ')} on ${d} by REFUND FROM ${up(e.cpName)}. Avl Bal: ${B(e, 'Rs ')}`;
    if (e.kind === 'p2p_in') return `Dear Customer, your AU Bank a/c XX${e.acct.shown} is credited with ${A(e, 'Rs ')} on ${d} by ${up(e.cpName)}. Avl Bal: ${B(e, 'Rs ')}`;
    return null;
  },
  mobikwik: (e) => {
    if (e.kind === 'spend') return `${A(e, 'Rs.')} paid to ${e.cpName} from your MobiKwik wallet. Wallet balance ${B(e, 'Rs.')}. Txn ID ${e.ref}`;
    if (e.kind === 'cashback') return `${A(e, 'Rs.')} cashback credited to your MobiKwik wallet for paying ${e.cpName}. Wallet balance ${B(e, 'Rs.')}`;
    return null;
  },
  sbib: (e) => {
    const d = fmtDate(e.at, 'dd-mm-yy');
    if (e.dir === 'debit' && (e.kind === 'spend' || e.kind === 'p2p_out')) return `Your SBI A/c XX${e.acct.shown} is debited by ${A(e, 'Rs ')} on ${d} for UPI to ${up(e.cpName)}. Ref ${e.ref}. Avl bal ${B(e, 'Rs ')} -State Bank of India`;
    if (e.kind === 'p2p_in') return `Your SBI A/c XX${e.acct.shown} is credited by ${A(e, 'Rs ')} on ${d} from ${up(e.cpName)}. Ref ${e.ref}. Avl bal ${B(e, 'Rs ')} -State Bank of India`;
    return null;
  },
  sbidebit: (e) => (e.kind === 'spend' ? `Your SBI Debit Card XX${e.acct.shown} was used for ${A(e, 'Rs.')} at ${up(e.cpName)} on ${fmtDate(e.at, 'dd-mm-yy')}. If not done by you, call 1800111109 -SBI` : null),
  saraswat: (e) => (e.kind === 'spend' || e.kind === 'p2p_out'
    ? `Dear Customer, ${A(e, 'Rs ')} debited from your A/c XX${e.acct.shown} on ${fmtDate(e.at, 'dd-mm-yy')} to ${up(e.cpName)}. Ref ${e.ref}. -Saraswat Bank`
    : null),
};

/** PhonePe notification for a UPI payment from a bank account (duplicate of the bank's own alert). */
export function phonepeCopy(e: Ev, bankName: string): string {
  return `Paid ${fmtAmt(e.amt, '₹')} to ${e.cpName} from ${bankName} a/c XX${e.acct.shown.slice(-4)}. UPI Ref: ${e.ref} - PhonePe`;
}
