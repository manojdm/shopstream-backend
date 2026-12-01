import { GroundingValidator, safeReply } from './grounding.validator';

describe('GroundingValidator', () => {
  const validator = new GroundingValidator();
  const seen = new Set(['PRD-004']);
  const prices = new Set([3999]);

  it('accepts a reply that only names seen products at the live price', () => {
    expect(validator.validate('Running Shorts — Navy (PRD-004) is $39.99.', seen, prices)).toBe(true);
  });

  it('rejects an unknown product id', () => {
    expect(validator.validate('Take a look at PRD-999.', seen, prices)).toBe(false);
  });

  it('rejects a price that was not in the tool results', () => {
    expect(validator.validate('It is only $12.00.', seen, prices)).toBe(false);
  });

  it('accepts a reply with no ids and no prices', () => {
    expect(validator.validate('I can look that up.', seen, prices)).toBe(true);
  });

  it('builds a safe reply from tool data without inventing a price', () => {
    const reply = safeReply(
      [
        {
          id: 'PRD-004',
          sku: 'SKU',
          name: 'Running Shorts — Navy',
          shortDescription: 'Shorts',
          category: 'APPAREL',
          price: 39.99,
          priceCents: 3999,
          currency: 'USD',
          stockLevel: 10,
          status: 'ACTIVE',
          imageUrl: null,
          tags: [],
        },
      ],
      null,
    );
    expect(reply).toContain('PRD-004');
    expect(reply).not.toMatch(/\$\d/);
    expect(validator.validate(reply, seen, prices)).toBe(true);
  });
});
