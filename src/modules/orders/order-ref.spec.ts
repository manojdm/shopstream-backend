import { parseOrderRef } from './order-ref';

describe('parseOrderRef', () => {
  it('keeps a uuid as an id', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    expect(parseOrderRef(id)).toEqual({ kind: 'id', value: id });
  });

  it('normalizes a matching order number to uppercase', () => {
    expect(parseOrderRef('ss-261201-23456')).toEqual({ kind: 'number', value: 'SS-261201-23456' });
  });

  it('leaves an unrecognized reference as a raw order number', () => {
    expect(parseOrderRef('not-an-order')).toEqual({ kind: 'number', value: 'not-an-order' });
  });
});
