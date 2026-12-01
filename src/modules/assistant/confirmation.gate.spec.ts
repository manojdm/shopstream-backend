import type { PendingOrderRecord } from './session.types';
import { ConfirmationGate } from './confirmation.gate';

const shown = '2026-12-01T10:00:00.000Z';
const later = new Date('2026-12-01T10:01:00.000Z');

function pending(overrides: Partial<PendingOrderRecord> = {}): PendingOrderRecord {
  return {
    id: 'po_1',
    customerEmail: 'ana@example.com',
    lines: [{ productId: 'PRD-004', name: 'Running Shorts — Navy', quantity: 1, unitPrice: 39.99 }],
    subtotal: 39.99,
    currency: 'USD',
    status: 'AWAITING_CONFIRMATION',
    summaryHash: 'hash',
    createdAt: shown,
    shownToUserAt: shown,
    ...overrides,
  };
}

describe('ConfirmationGate', () => {
  const gate = new ConfirmationGate();

  it('allows an explicit later confirmation', () => {
    const decision = gate.check(
      { pendingOrder: pending() },
      {
        pendingOrderId: 'po_1',
        userMessage: 'yes, place it',
        confirmedByAction: false,
        turnStartedAt: later,
      },
    );
    expect(decision).toEqual({ ok: true });
  });

  it('allows the confirm button even when the message is empty', () => {
    const decision = gate.check(
      { pendingOrder: pending() },
      { pendingOrderId: 'po_1', userMessage: '', confirmedByAction: true, turnStartedAt: later },
    );
    expect(decision).toEqual({ ok: true });
  });

  it('rejects prepare-and-place in the same turn', () => {
    const decision = gate.check(
      { pendingOrder: pending({ shownToUserAt: null }) },
      {
        pendingOrderId: 'po_1',
        userMessage: 'yes, place it',
        confirmedByAction: false,
        turnStartedAt: new Date(shown),
      },
    );
    expect(decision).toEqual({ ok: false, reason: 'CONFIRMATION_REQUIRED' });
  });

  it('rejects a confirmation that is not strictly after the summary was shown', () => {
    const decision = gate.check(
      { pendingOrder: pending() },
      {
        pendingOrderId: 'po_1',
        userMessage: 'yes',
        confirmedByAction: false,
        turnStartedAt: new Date(shown),
      },
    );
    expect(decision).toEqual({ ok: false, reason: 'CONFIRMATION_REQUIRED' });
  });

  it('rejects an affirmative that also backs out', () => {
    const decision = gate.check(
      { pendingOrder: pending() },
      { pendingOrderId: 'po_1', userMessage: 'yes but wait', confirmedByAction: false, turnStartedAt: later },
    );
    expect(decision).toEqual({ ok: false, reason: 'CONFIRMATION_REQUIRED' });
  });

  it('rejects a mismatched id, a placed draft, a missing email, and a vague yes', () => {
    const session = { pendingOrder: pending() };
    expect(
      gate.check(session, {
        pendingOrderId: 'po_other',
        userMessage: 'yes',
        confirmedByAction: false,
        turnStartedAt: later,
      }).ok,
    ).toBe(false);
    expect(
      gate.check(
        { pendingOrder: pending({ status: 'PLACED' }) },
        { pendingOrderId: 'po_1', userMessage: 'yes', confirmedByAction: true, turnStartedAt: later },
      ).ok,
    ).toBe(false);
    expect(
      gate.check(
        { pendingOrder: pending({ customerEmail: ' ' }) },
        { pendingOrderId: 'po_1', userMessage: 'yes', confirmedByAction: true, turnStartedAt: later },
      ).ok,
    ).toBe(false);
    expect(
      gate.check(session, {
        pendingOrderId: 'po_1',
        userMessage: 'yeah sure',
        confirmedByAction: false,
        turnStartedAt: later,
      }).ok,
    ).toBe(false);
  });
});
