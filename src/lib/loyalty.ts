export const LOYALTY_MIN_ORDER = 499
export const LOYALTY_GOAL = 8
export const LOYALTY_DISCOUNT_PERCENT = 80
export const LOYALTY_DISCOUNT_MAX = 300

/** 80% of the product subtotal, capped at 300. Mirrors redeem_loyalty_card in SQL. */
export function calcLoyaltyDiscount(subtotal: number): number {
  if (!(subtotal > 0)) return 0
  return Math.min(Math.round(subtotal * LOYALTY_DISCOUNT_PERCENT) / 100, LOYALTY_DISCOUNT_MAX)
}