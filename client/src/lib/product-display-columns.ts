import { sql } from '@/lib/db';
import { readFeatures } from '@/lib/product-display';

let ready = false;

/** True once scripts/026-product-display.sql has run. The site works the same without it. */
async function hasDisplayColumns() {
  if (!ready) {
    const [row] = await sql`
      SELECT count(*)::int AS found FROM pg_attribute
      WHERE attrelid = 'products'::regclass AND NOT attisdropped
        AND attname IN ('confirmed_features', 'first_image_url')`;
    ready = row.found === 2;
  }
  return ready;
}

/**
 * The admin's confirmed features and first photo. Call before writing the product: it throws while
 * nothing is saved yet if the columns are missing. The returned function saves the two choices;
 * fields missing from the body are left alone.
 */
export async function prepareProductDisplay(body: Record<string, unknown>): Promise<(id: string) => Promise<void>> {
  const features = readFeatures(body.confirmed_features);
  const firstImage = typeof body.first_image_url === 'string' && body.first_image_url.trim() ? body.first_image_url.trim() : null;
  if (!await hasDisplayColumns()) {
    if (features.length || firstImage) {
      throw new Error('Caractéristiques confirmées et première photo : exécutez d’abord scripts/026-product-display.sql. Rien n’a été enregistré.');
    }
    return async () => {};
  }
  return async id => {
    if ('confirmed_features' in body) await sql`UPDATE products SET confirmed_features = ${sql.array(features, 25)} WHERE id = ${id}`;
    if ('first_image_url' in body) await sql`UPDATE products SET first_image_url = ${firstImage} WHERE id = ${id}`;
  };
}
