/**
 * The one place an order is written: website checkout, staff manual orders and
 * orders taken by the AI assistant all go through here, so they share the same
 * server-authoritative prices, color checks and stock lock.
 */
import { sql } from '@/lib/db';
import { getProductColors, getPurchasableColor, isSelectedColorUnavailable, unavailableColorMessage, validatePurchase } from '@/lib/product-availability';
import { getCheckoutUnitPrice } from '@/lib/pricing';
import type { CheckoutItemInput } from '@/lib/validation/checkout';
import type { Product } from '@/types';

type OrderProduct = Pick<Product, 'id' | 'title' | 'price' | 'discount' | 'quantity_breaks' | 'stock'
  | 'allow_unlimited_stock' | 'is_active' | 'color_options'>;

export interface OrderCustomer {
  customer_name: string; customer_email?: string | null; phone: string; city: string;
  postal_code?: string | null; country?: string | null; address?: string | null;
}

export type CreateOrderResult =
  | { ok: true; order: Record<string, unknown> }
  | { ok: false; status: number; error: string };

/**
 * Caller validates the customer fields and item shapes first (validateCheckoutCustomer /
 * validateCheckoutItems / validateStaffOrderFields). Business checks happen here under the row lock.
 * `manualTotal` is only for staff manual orders with no items.
 */
export async function createOrderRecord(input: {
  customer: OrderCustomer; items: CheckoutItemInput[]; manualTotal?: number; privateNote?: string | null;
}): Promise<CreateOrderResult> {
  const { customer, items } = input;
  return sql.begin(async transaction => {
    let finalTotal = input.manualTotal ?? 0;
    const itemPrices: { price: number }[] = [];
    const productsById = new Map<string, OrderProduct>();

    if (items.length > 0) {
      const productIds = [...new Set<string>(items.map(item => item.product_id))];
      const products = await transaction<OrderProduct[]>`
        SELECT id, title, price, discount, quantity_breaks, stock, allow_unlimited_stock, is_active, color_options
        FROM products WHERE id = ANY(${productIds}::uuid[]) ORDER BY id FOR UPDATE`;
      for (const product of products) productsById.set(product.id, product);

      const productTotals: Record<string, number> = {};
      for (const productId of productIds) {
        const product = productsById.get(productId);
        if (!product) return { ok: false as const, status: 409, error: 'Un article du panier est indisponible.' };
        const productItems = items.filter(item => item.product_id === productId);
        const colors = getProductColors(product.color_options);
        const unavailable = productItems.find(item => isSelectedColorUnavailable(colors, item.selected_color?.id as string | undefined));
        if (unavailable) {
          const name = colors.find(color => color.id === unavailable.selected_color?.id)?.name ?? (unavailable.selected_color?.name as string | undefined);
          return { ok: false as const, status: 409, error: unavailableColorMessage(name) };
        }
        const selections = productItems.map(item => ({ quantity: item.quantity, colorId: item.selected_color?.id as string | undefined }));
        productTotals[productId] = selections.reduce((total, item) => total + item.quantity, 0);
        const issue = validatePurchase(product, selections);
        if (issue) {
          return { ok: false as const, status: 409,
            error: `${product.title ?? 'Article'} — Stock insuffisant. Modifiez la quantité ou retirez cet article du panier.` };
        }
      }

      // The locked stock is consumed in the same transaction as the order. Products sold by color
      // can be ordered at stock 0, so the number stops at 0 instead of going negative.
      for (const product of products) {
        if (product.allow_unlimited_stock !== true) {
          await transaction`UPDATE products SET stock = GREATEST(stock - ${productTotals[product.id]}::int, LEAST(stock, 0)) WHERE id = ${product.id}`;
        }
      }
      for (const i of items) {
        const p = productsById.get(i.product_id);
        if (!p) throw new Error('Order product missing after validation');
        itemPrices.push({ price: getCheckoutUnitPrice(p, productTotals[i.product_id]) as number });
      }
      finalTotal = items.reduce((sum, item, idx) => sum + itemPrices[idx].price * item.quantity, 0);
    }

    const [order] = await transaction`
      INSERT INTO orders (customer_name, customer_email, phone, city, postal_code, country, address, total_price, private_note)
      VALUES (${customer.customer_name}, ${customer.customer_email ?? null}, ${customer.phone}, ${customer.city},
              ${customer.postal_code ?? null}, ${customer.country ?? 'Tunisie'}, ${customer.address ?? null}, ${finalTotal},
              ${input.privateNote ?? null})
      RETURNING *`;

    for (let idx = 0; idx < items.length; idx++) {
      const i = items[idx];
      const product = productsById.get(i.product_id);
      const color = getPurchasableColor(getProductColors(product?.color_options), i.selected_color?.id as string | undefined);
      await transaction`
        INSERT INTO order_items (order_id, product_id, quantity, selected_color_id, selected_color_name, selected_color_hex1, selected_color_hex2, quantity_break_price)
        VALUES (${order.id}, ${i.product_id}, ${i.quantity},
                ${color?.id ?? null}, ${color?.name ?? null}, ${color?.hex1 ?? null}, ${color?.hex2 ?? null},
                ${itemPrices[idx].price})`;
    }
    return { ok: true as const, order: order as Record<string, unknown> };
  });
}
