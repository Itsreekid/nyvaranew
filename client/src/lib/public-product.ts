/**
 * Explicit allow-list of product fields that may leave the server publicly.
 * Anything not listed here (cost_price, embedding, internal labels, columns
 * added in the future) is dropped. Missing columns are simply omitted.
 */
export const PUBLIC_PRODUCT_FIELDS = [
  'id', 'title', 'description', 'price', 'final_price', 'stock', 'discount', 'badge', 'features',
  'specs', 'rating', 'review_count', 'image_url', 'created_at', 'category_id', 'gender', 'brand',
  'google_product_category', 'color_options', 'quantity_breaks', 'is_active', 'allow_unlimited_stock',
  'frame_shape', 'style_vibe', 'optical_fit', 'ideal_faces', 'categories',
  'confirmed_features', 'first_image_url',
] as const;

/** Extra fields returned only to authenticated admins (product management). */
export const ADMIN_PRODUCT_FIELDS = [...PUBLIC_PRODUCT_FIELDS, 'cost_price', 'custom_label_0'] as const;

export function pickFields<T extends Record<string, unknown>>(row: T, fields: readonly string[]): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const field of fields) if (Object.prototype.hasOwnProperty.call(row, field)) out[field] = row[field];
  return out as Partial<T>;
}

export const toPublicProduct = <T extends Record<string, unknown>>(row: T) => pickFields(row, PUBLIC_PRODUCT_FIELDS);
export const toAdminProduct = <T extends Record<string, unknown>>(row: T) => pickFields(row, ADMIN_PRODUCT_FIELDS);
