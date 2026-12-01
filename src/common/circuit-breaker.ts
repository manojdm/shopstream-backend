export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

/** The one call allowed through while HALF_OPEN failed, or the breaker is still in its cooldown. */
export class CircuitOpenError extends Error {
  constructor() {
    super('circuit open');
    this.name = 'CircuitOpenError';
  }
}

const FAILURES_TO_OPEN = 3;
const OPEN_COOLDOWN_MS = 20_000;

/**
 * CLOSED opens after three consecutive failures. OPEN fails fast for 20s, then HALF_OPEN admits one call.
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private state: CircuitState = 'CLOSED';
  private halfOpenInFlight = false;

  constructor(private readonly now: () => number = Date.now) {}

  current(): CircuitState {
    this.refresh();
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    this.refresh();
    if (this.state === 'OPEN' || (this.state === 'HALF_OPEN' && this.halfOpenInFlight)) {
      throw new CircuitOpenError();
    }
    if (this.state === 'HALF_OPEN') this.halfOpenInFlight = true;
    try {
      const result = await fn();
      this.succeed();
      return result;
    } catch (error) {
      this.fail();
      throw error;
    }
  }

  private refresh(): void {
    if (this.state === 'OPEN' && this.now() - this.openedAt >= OPEN_COOLDOWN_MS) {
      this.state = 'HALF_OPEN';
      this.halfOpenInFlight = false;
    }
  }

  private succeed(): void {
    this.failures = 0;
    this.halfOpenInFlight = false;
    this.state = 'CLOSED';
  }

  private fail(): void {
    this.halfOpenInFlight = false;
    this.failures += 1;
    if (this.state === 'HALF_OPEN' || this.failures >= FAILURES_TO_OPEN) {
      this.state = 'OPEN';
      this.openedAt = this.now();
    }
  }
}
