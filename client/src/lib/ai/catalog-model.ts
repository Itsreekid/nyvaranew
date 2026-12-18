/**
 * Pure product model used by the AI engine. It is built from DB rows with the
 * EXISTING commerce rules (product-availability.ts and pricing.ts), so the
 * assistant sees exactly what checkout would charge and allow.
 */
import {
  getColorPhoto, getProductColors, getPurchasableColor, getQuantityBreaks, isProductOutOfStock,
} from '../product-availability';
import { getCheckoutUnitPrice, getDiscountedUnitPrice } from '../pricing';
import { canonicalColors, normalizeText } from './nlu';

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://nyvara.net').replace(/\/+$/, '');

export interface AiColor {
  id: string;
  name: string;
  hex: string | null;
  /** Purchasable now = product purchasable AND color not flagged unavailable. */
  available: boolean;
  image: string | null;
  canon: string[];
}

export interface AiProduct {
  id: string;
  title: string;
  description: string;
  features: string[];
  specs: Record<string, string>;
  category: string | null;
  categoryId: string | null;
  gender: string | null;
  frameShape: string | null;
  styleVibe: string | null;
  /** Face shapes this frame suits (round | oval | square | heart), from the product morphology analysis. */
  idealFaces: string[];
  /** Checkout unit price for quantity 1 (round(price Ã— (1 âˆ’ discount %))). */
  price: number;
  /** Original price when a discount applies, otherwise null. */
  originalPrice: number | null;
  discountPercent: number | null;
  /** Raw DB price before discount (input of the checkout formula, never shown as a sale price). */
  basePrice: number;
  quantityBreaks: { min_qty: number; total_price: number; label?: string }[];
  stock: number | null;        // product-level only (never per color)
  unlimitedStock: boolean;
  active: boolean;
  purchasable: boolean;
  colors: AiColor[];
  images: string[];            // main + color + gallery, de-duplicated
  mainImage: string | null;
  url: string;
  createdAt: string | null;
}

export interface ProductRow {
  id: string; title: string | null; description: string | null; features: string | null;
  specs: unknown; price: number | string | null; discount: number | string | null;
  quantity_breaks: unknown; stock: number | null; allow_unlimited_stock: boolean | null; is_active: boolean | null;
  color_options: unknown; image_url: string | null; gender: string | null; category_id: string | null;
  category_name?: string | null; frame_shape?: string | null; style_vibe?: string | null; ideal_faces?: unknown; created_at?: string | Date | null;
  gallery?: string[] | null;
}

/** ideal_faces may be a text[] or a JSON string; values normalized to round | oval | square | heart. */
function readFaces(value: unknown): string[] {
  let v = value;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = (v as string).replace(/[{}]/g, '').split(','); } }
  if (!Array.isArray(v)) return [];
  const map: Record<string, string> = { rond: 'round', round: 'round', ovale: 'oval', oval: 'oval', carre: 'square', 'carré': 'square', square: 'square', coeur: 'heart', 'cœur': 'heart', heart: 'heart' };
  return [...new Set(v.map(x => map[String(x).trim().toLowerCase()]).filter(Boolean))];
}

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

function readSpecs(value: unknown): Record<string, string> {
  let v = value;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return {}; } }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>)
    .filter(([k, val]) => k.trim() && val !== null && val !== undefined && String(val).trim())
    .map(([k, val]) => [k.trim(), String(val).trim()]));
}

export function productUrl(productId: string, colorId?: string | null): string {
  const url = new URL('/shop/' + encodeURIComponent(productId), SITE_URL);
  if (colorId) url.searchParams.set('color', colorId);
  return url.href;
}

export function toAiProduct(row: ProductRow): AiProduct {
  const rawColors = getProductColors(row.color_options);
  const purchasable = !isProductOutOfStock(
    { stock: row.stock, is_active: row.is_active ?? true, allow_unlimited_stock: row.allow_unlimited_stock ?? false }, rawColors);
  const unit = Number(getDiscountedUnitPrice({ price: row.price, discount: row.discount }));
  const price = Number.isFinite(unit) ? unit : 0;
  const discount = num(row.discount);
  const original = num(row.price);
  const colors: AiColor[] = rawColors.map(c => ({
    id: c.id,
    name: c.name,
    hex: c.hex1 ?? null,
    available: purchasable && !!getPurchasableColor(rawColors, c.id),
    image: getColorPhoto(c, row.image_url) ?? null,
    canon: canonicalColors(c.name),
  }));
  const images = [...new Set([row.image_url, ...rawColors.flatMap(c => [c.image_url, c.image_url2]), ...(row.gallery ?? [])]
    .filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u)))];
  return {
    id: row.id,
    title: (row.title ?? '').trim() || 'Produit',
    description: (row.description ?? '').trim(),
    features: (row.features ?? '').split('\n').map(s => s.trim()).filter(Boolean),
    specs: readSpecs(row.specs),
    category: row.category_name ?? null,
    categoryId: row.category_id ?? null,
    gender: row.gender ?? null,
    frameShape: row.frame_shape ?? null,
    styleVibe: row.style_vibe ?? null,
    idealFaces: readFaces(row.ideal_faces),
    price,
    originalPrice: discount && discount > 0 && original && original > price ? original : null,
    discountPercent: discount && discount > 0 ? discount : null,
    basePrice: original ?? price,
    quantityBreaks: getQuantityBreaks(row.quantity_breaks).filter(b => b && b.min_qty > 1 && b.total_price > 0),
    stock: row.stock,
    unlimitedStock: !!row.allow_unlimited_stock,
    active: row.is_active !== false,
    purchasable,
    colors,
    images,
    mainImage: images[0] ?? null,
    url: productUrl(row.id, colors.find(c => c.available)?.id ?? null),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

/** Server quote with the checkout formula (quantity breaks apply to the product total). */
export function quoteFor(product: AiProduct, quantity: number) {
  const unit = Number(getCheckoutUnitPrice({ price: product.basePrice, discount: product.discountPercent, quantity_breaks: product.quantityBreaks }, quantity));
  const total = Math.round(unit * quantity * 1000) / 1000;
  const breakApplied = product.quantityBreaks.some(b => quantity >= b.min_qty);
  return { quantity, unitPrice: Math.round(unit * 1000) / 1000, total, breakApplied };
}

/** Colors of a product that match the requested canonical colors (exact single-color names first). */
export function matchColors(product: AiProduct, requested: string[]): AiColor[] {
  if (!requested.length) return [];
  const hits = product.colors.filter(c => requested.some(r => c.canon.includes(r)));
  return hits.sort((a, b) => a.canon.length - b.canon.length || Number(b.available) - Number(a.available));
}

export const formatPrice = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
};

export function categoryConceptMatches(product: AiProduct, conceptRoots: string[]): boolean {
  const name = normalizeText(`${product.category ?? ''} ${product.title}`);
  return conceptRoots.some(root => name.includes(root));
}
