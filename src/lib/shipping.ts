/**
 * Delivery charge rules, shared by the shop page, cart, checkout and the
 * server-side order calculation so they can never disagree.
 */
export const FREE_SHIPPING_THRESHOLD = 499
export const SHIPPING_FEE = 40

/** Delivery charge for a product subtotal (before wallet/loyalty discounts). */
export function calcShipping(subtotal: number): number {
  if (subtotal <= 0) return 0
  return subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE
}
