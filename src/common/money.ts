/** Integer cents are authoritative. This is only for the API's display number. */
export function centsToAmount(cents: number): number {
  return cents / 100;
}

/** Query prices arrive as dollars. Round so 10.1 does not become 1009 cents. */
export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}
