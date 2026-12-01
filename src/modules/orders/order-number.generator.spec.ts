import { OrderNumberGenerator } from './order-number.generator';

describe('OrderNumberGenerator', () => {
  const numbers = new OrderNumberGenerator();

  it('builds a phone-friendly order number', () => {
    const number = numbers.next(new Date(Date.UTC(2026, 11, 1)));
    expect(number).toMatch(/^SS-261201-[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(number).not.toMatch(/[ILOU]/);
  });
});
