import { centsToAmount, dollarsToCents } from './money';

describe('money', () => {
  it('turns cents into the display amount', () => {
    expect(centsToAmount(7999)).toBe(79.99);
    expect(centsToAmount(2400)).toBe(24);
    expect(centsToAmount(0)).toBe(0);
  });

  it('rounds dollar inputs to cents', () => {
    expect(dollarsToCents(10.1)).toBe(1010);
    expect(dollarsToCents(0)).toBe(0);
    expect(dollarsToCents(79.99)).toBe(7999);
  });
});
