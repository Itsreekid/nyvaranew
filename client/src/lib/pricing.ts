/**
 * Authoritative CHECKOUT pricing: the amount a customer is actually charged.
 *
 * This is a behavior-preserving extraction of the formula previously inlined in
 * POST /api/orders. The storefront (ProductCard, ProductDetail, CartContext,
 * CartItem, useProducts) computes the same value client-side.
 *
 * Known discrepancy (documented, intentionally NOT changed here):
 * `products.final_price` is entered by the admin, but `discount` is stored as a
 * rounded integer percentage, and checkout charges round(price × (1 − discount/100)).
 * That can differ from final_price (e.g. price 120, final 99 → discount 18 % → 98).
 * The Meta feed and the admin product list show final_price. See
 * docs/security/S0_SECURITY_REPORT.md §Pricing.
 */
import { getQuantityBreaks } from './product-availability';

export interface PriceableProduct {
  price: number | string | null;
  discount: number | string | null;
  quantity_breaks?: unknown;
}

/** Unit price after the percentage discount, rounded to whole TND (existing rule). */
export function getDiscountedUnitPrice(product: PriceableProduct): number | string {
  const discount = product.discount as number | null;
  const hasDiscount = discount != null && discount > 0;
  // NOTE: returns the raw DB value (possibly a NUMERIC string) when there is no
  // discount, exactly like the previous inline code. Callers multiply it, which coerces it.
  return hasDiscount ? Math.round(((product.price as number) ?? 0) * (1 - (discount || 0) / 100)) : (product.price ?? 0);
}

/**
 * Unit price for an order line, given the TOTAL quantity of that product in the
 * order (quantity breaks apply to the product total across colors).
 */
export function getCheckoutUnitPrice(product: PriceableProduct, totalQtyForProduct: number): number | string {
  const breaks = getQuantityBreaks(product.quantity_breaks);
  const applicableBreak = [...breaks]
    .sort((a, b) => b.min_qty - a.min_qty)
    .find(qb => totalQtyForProduct >= qb.min_qty);
  if (applicableBreak) return applicableBreak.total_price / totalQtyForProduct;
  return getDiscountedUnitPrice(product);
}

/** Delivery fee charged at checkout. The site currently offers free delivery everywhere. */
export const CHECKOUT_DELIVERY_FEE = 0;
