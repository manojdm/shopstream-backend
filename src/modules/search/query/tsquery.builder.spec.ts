import { buildTsquery } from './tsquery.builder';

describe('buildTsquery', () => {
  it('ORs tokens and prefixes the last one', () => {
    expect(buildTsquery('gift for someone who runs')).toBe('gift | for | someone | who | runs:*');
  });

  it('drops short tokens and treats operator characters as separators', () => {
    expect(buildTsquery("bob's & grill")).toBe('bob | grill:*');
    expect(buildTsquery('a')).toBe('');
    expect(buildTsquery('')).toBe('');
  });

  it('does not let a colon or pipe from the shopper become an operator', () => {
    expect(buildTsquery('usb:c | hub')).toBe('usb | hub:*');
  });
});
