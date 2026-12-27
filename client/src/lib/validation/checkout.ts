/**
 * Server-side validation of the public checkout payload. The rules mirror the
 * checks CheckoutForm.tsx already performs in the browser, so legitimate
 * orders are unaffected while direct API calls can no longer skip them.
 */
import { CHECKOUT_GOVERNORATES } from '../governorates';

export const CHECKOUT_PHONE_PATTERN = /^(?:\+216)?\d{8}$/;
const MAX_ITEMS = 100;
const MAX_QUANTITY = 10_000;

export interface CheckoutItemInput {
  product_id: string;
  quantity: number;
  selected_color?: { id?: unknown; name?: unknown } | null;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export function isValidCheckoutPhone(value: unknown): boolean {
  return typeof value === 'string' && CHECKOUT_PHONE_PATTERN.test(value.replace(/\s+/g, ''));
}

/** Phone field while typing: digits only, at most 8. Pasted "+216 27 131 431" becomes "27131431". */
export function normalizePhoneInput(value: string): string {
  let digits = value.replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660)).replace(/\D/g, '');
  if (digits.length > 8) digits = digits.replace(/^(?:00)?216/, '');
  return digits.slice(0, 8);
}

/** One name field: the last name is always filled, as when the form had two fields. */
export function splitFullName(value: string): { firstName: string; lastName: string } {
  const [first = '', ...rest] = value.trim().split(/\s+/);
  return rest.length ? { firstName: first, lastName: rest.join(' ') } : { firstName: '', lastName: first };
}

/** Returns an error message for the first invalid field, or null. */
export function validateCheckoutCustomer(payload: Record<string, unknown>): string | null {
  const name = text(payload.customer_name);
  const address = text(payload.address);
  if (!name || name.length > 120) return 'Nom invalide.';
  if (!address || address.length > 500) return 'Adresse invalide.';
  if (!(CHECKOUT_GOVERNORATES as readonly string[]).includes(text(payload.city))) return 'Gouvernorat invalide.';
  if (!isValidCheckoutPhone(payload.phone)) {
    return 'Numéro de téléphone invalide (ex: 27131431 ou +21627131431).';
  }
  if (payload.customer_email != null && (typeof payload.customer_email !== 'string' || payload.customer_email.length > 254)) {
    return 'Email invalide.';
  }
  if (payload.postal_code != null && (typeof payload.postal_code !== 'string' || payload.postal_code.length > 20)) {
    return 'Code postal invalide.';
  }
  if (payload.country != null && payload.country !== 'Tunisie') return 'Pays non desservi.';
  return null;
}

/** Shape check for order items (business checks happen under the row lock). */
export function validateCheckoutItems(items: unknown, allowEmpty: boolean): items is CheckoutItemInput[] {
  if (!Array.isArray(items) || items.length > MAX_ITEMS || (!items.length && !allowEmpty)) return false;
  return items.every(item => item && typeof item === 'object'
    && typeof item.product_id === 'string'
    && /^[0-9a-f-]{36}$/i.test(item.product_id)
    && Number.isSafeInteger(item.quantity) && item.quantity >= 1 && item.quantity <= MAX_QUANTITY
    && (item.selected_color == null || typeof item.selected_color === 'object'));
}

/** Length caps for staff-entered (manual) orders, which skip customer-format rules. */
export function validateStaffOrderFields(payload: Record<string, unknown>): string | null {
  const limits: Record<string, number> = {
    customer_name: 200, customer_email: 254, phone: 40, city: 100, postal_code: 20, country: 60, address: 1000,
  };
  for (const [field, max] of Object.entries(limits)) {
    const value = payload[field];
    if (value != null && (typeof value !== 'string' || value.length > max)) return `Champ invalide : ${field}.`;
  }
  return null;
}
