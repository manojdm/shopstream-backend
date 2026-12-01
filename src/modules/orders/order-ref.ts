export type OrderRef = { kind: 'id'; value: string } | { kind: 'number'; value: string };

const UUID_REF = /^[0-9a-f-]{36}$/i;
const ORDER_NUMBER_REF = /^SS-\d{6}-[0-9A-HJKMNP-TV-Z]{5}$/;

/** Accept either the public order number or the internal id. Unknown shapes stay order numbers so the lookup 404s. */
export function parseOrderRef(ref: string): OrderRef {
  if (UUID_REF.test(ref)) return { kind: 'id', value: ref };
  const orderNumber = ref.toUpperCase();
  if (ORDER_NUMBER_REF.test(orderNumber)) return { kind: 'number', value: orderNumber };
  return { kind: 'number', value: ref };
}
