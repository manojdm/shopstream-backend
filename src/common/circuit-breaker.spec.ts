import { CircuitBreaker, CircuitOpenError } from './circuit-breaker';

describe('CircuitBreaker', () => {
  let now = 0;
  let breaker = new CircuitBreaker(() => now);

  beforeEach(() => {
    now = 0;
    breaker = new CircuitBreaker(() => now);
  });

  async function fail(): Promise<void> {
    await expect(breaker.execute(() => Promise.reject(new Error('upstream')))).rejects.toThrow('upstream');
  }

  it('opens after three consecutive failures and lets one call through after the cooldown', async () => {
    await fail();
    await fail();
    expect(breaker.current()).toBe('CLOSED');
    await fail();
    expect(breaker.current()).toBe('OPEN');
    await expect(breaker.execute(() => Promise.resolve('nope'))).rejects.toBeInstanceOf(CircuitOpenError);

    now += 20_000;
    expect(breaker.current()).toBe('HALF_OPEN');
    await expect(breaker.execute(() => Promise.resolve('ok'))).resolves.toBe('ok');
    expect(breaker.current()).toBe('CLOSED');
  });

  it('returns to OPEN when the trial call fails', async () => {
    await fail();
    await fail();
    await fail();
    now += 20_000;
    await expect(breaker.execute(() => Promise.reject(new Error('still down')))).rejects.toThrow(
      'still down',
    );
    expect(breaker.current()).toBe('OPEN');
  });
});
