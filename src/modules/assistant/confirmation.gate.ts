import type { PendingOrderRecord } from './session.types';

export interface GateSession {
  pendingOrder: Pick<PendingOrderRecord, 'id' | 'status' | 'customerEmail' | 'shownToUserAt'> | null;
}

export interface GateCall {
  pendingOrderId: string;
  userMessage: string;
  confirmedByAction: boolean;
  turnStartedAt: Date;
}

export type GateDecision = { ok: true } | { ok: false; reason: 'CONFIRMATION_REQUIRED' };

const AFFIRMATIVE = /^(yes|yep|confirm|place it|go ahead|do it|order it)\b/i;
const NEGATION = /\b(don't|dont|do not|wait|change|stop|hold on|not yet)\b/i;

export class ConfirmationGate {
  check(session: GateSession, call: GateCall): GateDecision {
    const pending = session.pendingOrder;
    if (!pending || pending.id !== call.pendingOrderId || pending.status !== 'AWAITING_CONFIRMATION') {
      return { ok: false, reason: 'CONFIRMATION_REQUIRED' };
    }
    if (!pending.customerEmail.trim()) return { ok: false, reason: 'CONFIRMATION_REQUIRED' };
    if (!pending.shownToUserAt) return { ok: false, reason: 'CONFIRMATION_REQUIRED' };
    const shownAt = new Date(pending.shownToUserAt).getTime();
    if (!(shownAt < call.turnStartedAt.getTime())) {
      return { ok: false, reason: 'CONFIRMATION_REQUIRED' };
    }
    if (!call.confirmedByAction && !isExplicitConfirmation(call.userMessage)) {
      return { ok: false, reason: 'CONFIRMATION_REQUIRED' };
    }
    return { ok: true };
  }
}

export function isExplicitConfirmation(message: string): boolean {
  const text = message.trim();
  if (!AFFIRMATIVE.test(text)) return false;
  if (NEGATION.test(text)) return false;
  return true;
}
