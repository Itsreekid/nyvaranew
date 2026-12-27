/** What the storefront may show about a product: prices, badges and confirmed features. */

/** Lens and frame features the shop owner confirms per product (products.confirmed_features). */
export const PRODUCT_FEATURES = ['uv400', 'polarized', 'antiGlare', 'antiScratch'] as const;
export type ProductFeature = (typeof PRODUCT_FEATURES)[number];

/** Sun-lens features that are never shown on optical frames. */
const SUN_FEATURES: readonly ProductFeature[] = ['uv400', 'polarized'];
const SUN_CLAIM = /\buv\b|\buv[\s-]?\d|ultra-?violet|polari[sz]/i;

type Described = { title?: string | null; categories?: { name?: string | null } | null };

/** The category decides; the title is only used for products without a category. */
export function isOpticalFrame(product: Described) {
  return /\bvue\b|optique/i.test(product.categories?.name ?? product.title ?? '');
}

export function readFeatures(value: unknown): ProductFeature[] {
  return Array.isArray(value) ? PRODUCT_FEATURES.filter(feature => value.includes(feature)) : [];
}

export function getShownFeatures(product: Described & { confirmed_features?: unknown }) {
  const features = readFeatures(product.confirmed_features);
  return isOpticalFrame(product) ? features.filter(feature => !SUN_FEATURES.includes(feature)) : features;
}

/** False for a text line that claims UV or polarized lenses on an optical frame. */
export function isAllowedClaim(product: Described, text: string) {
  return !isOpticalFrame(product) || !SUN_CLAIM.test(text);
}

/** Badges that suggest scarcity or luxury without proof stay hidden, even if still saved in the product. */
export function getShownBadge(badge: string | null | undefined) {
  const text = badge?.trim();
  return text && !/^(?:[ée]dition limit[ée]e|tendance luxe)$/i.test(text) ? text : null;
}

/** "51.00" → "51" */
export const formatDiscount = (discount: number | string) => String(Math.round(Number(discount)));

/** "59.000" → "59 TND", "59.9" → "59,900 TND" */
export function formatTND(price: number | string | null | undefined) {
  if (price == null) return '—';
  const amount = Number(price);
  return `${amount.toLocaleString('fr-FR', Number.isInteger(amount) ? {} : { minimumFractionDigits: 3, maximumFractionDigits: 3 })} TND`;
}
