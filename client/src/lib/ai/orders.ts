/**
 * Orders taken by the assistant: saved as a draft for the team to validate
 * ("draft" mode, default) or created at once ("create" mode). Either way the real
 * order is written by lib/orders/create.ts with the website checkout rules.
 */
import { sql } from '@/lib/db';
import { createOrderRecord } from '@/lib/orders/create';
import { AI_ORDER_NOTE_PREFIX } from '@/lib/orders/ai-marker';
import { checkRateLimits, RULES } from '@/lib/rate-limit';
import { validateCheckoutCustomer } from '@/lib/validation/checkout';
import { quoteFor, type AiProduct } from './catalog-model';
import type { OrderState } from './order-flow';
import type { AiSettings } from './settings';

export type SubmitResult = { ok: true; ref: string; kind: 'draft' | 'order'; draftId: string; orderId: string | null } | { ok: false; error: string };

const ref = (id: string) => id.replace(/-/g, '').slice(0, 6).toUpperCase();

export async function submitAiOrder(input: {
  order: OrderState; product: AiProduct; settings: AiSettings; conversationId: string | null; source: 'lab' | 'eval' | 'channel';
}): Promise<SubmitResult> {
  const { order, product, settings } = input;
  const customer = { customer_name: order.name ?? '', phone: order.phone ?? '', city: order.governorate ?? '', address: order.address ?? '', country: 'Tunisie' };
  const invalid = validateCheckoutCustomer(customer);
  if (invalid) return { ok: false, error: invalid };
  const quantity = order.quantity ?? 1;
  const color = order.colorId ? product.colors.find(c => c.id === order.colorId) ?? null : null;

  // Same per-phone protection as the website checkout.
  const blocked = await checkRateLimits([[RULES.checkoutPhone10m(), customer.phone.slice(-8)]]);
  if (blocked) return { ok: false, error: 'trop de commandes avec ce numéro, réessayez dans quelques minutes.' };

  const q = quoteFor(product, quantity);
  const draftItems = [{ product_id: product.id, title: product.title, color_id: color?.id ?? null, color_name: color?.name ?? null, quantity, unit_price: q.unitPrice, total: q.total }];
  const [draft] = await sql<{ id: string }[]>`
    INSERT INTO ai_order_drafts (conversation_id, source, items, customer_name, phone, city, address, total_price, status)
    VALUES (${input.conversationId}, ${input.source}, ${sql.json(draftItems as never)}, ${customer.customer_name}, ${customer.phone},
            ${customer.city}, ${customer.address}, ${q.total}, 'pending')
    RETURNING id`;

  if (settings.orders.mode !== 'create') return { ok: true, ref: ref(draft.id), kind: 'draft', draftId: draft.id, orderId: null };

  const created = await createDraftOrder(draft.id, null);
  if (!created.ok) return { ok: false, error: created.error };
  return { ok: true, ref: ref(created.orderId), kind: 'order', draftId: draft.id, orderId: created.orderId };
}

/** Turn a pending draft into a real order (admin click, or "create" mode). */
export async function createDraftOrder(draftId: string, adminUserId: string | null): Promise<{ ok: true; orderId: string } | { ok: false; error: string; status: number }> {
  const [d] = await sql<{ id: string; status: string; items: { product_id: string; color_id: string | null; color_name: string | null; quantity: number }[];
    customer_name: string; phone: string; city: string; address: string; conversation_id: string | null }[]>`
    SELECT id, status, items, customer_name, phone, city, address, conversation_id FROM ai_order_drafts WHERE id = ${draftId}::uuid`;
  if (!d) return { ok: false, error: 'Brouillon introuvable.', status: 404 };
  if (d.status !== 'pending' && d.status !== 'failed') return { ok: false, error: 'Ce brouillon a déjà été traité.', status: 409 };
  // Claim it first so two clicks cannot create two orders.
  const claimed = await sql`UPDATE ai_order_drafts SET status = 'created', decided_by = ${adminUserId}, decided_at = now()
    WHERE id = ${draftId}::uuid AND status IN ('pending', 'failed') RETURNING id`;
  if (!claimed.length) return { ok: false, error: 'Ce brouillon a déjà été traité.', status: 409 };

  const result = await createOrderRecord({
    customer: { customer_name: d.customer_name, phone: d.phone, city: d.city, address: d.address, country: 'Tunisie' },
    items: d.items.map(i => ({ product_id: i.product_id, quantity: i.quantity, selected_color: i.color_id ? { id: i.color_id, name: i.color_name } : null })),
    privateNote: `${AI_ORDER_NOTE_PREFIX} (réf. ${ref(d.id)}${d.conversation_id ? `, conversation ${d.conversation_id.slice(0, 8)}` : ''}).`,
  });
  if (!result.ok) {
    await sql`UPDATE ai_order_drafts SET status = 'failed', error = ${result.error} WHERE id = ${draftId}::uuid`;
    return { ok: false, error: result.error, status: result.status };
  }
  const orderId = String(result.order.id);
  await sql`UPDATE ai_order_drafts SET order_id = ${orderId}::uuid, error = NULL WHERE id = ${draftId}::uuid`;
  return { ok: true, orderId };
}

export async function rejectDraft(draftId: string, adminUserId: string | null) {
  const rows = await sql`UPDATE ai_order_drafts SET status = 'rejected', decided_by = ${adminUserId}, decided_at = now()
    WHERE id = ${draftId}::uuid AND status IN ('pending', 'failed') RETURNING id`;
  return rows.length > 0;
}

export async function listDrafts(status?: string) {
  return sql`
    SELECT d.id, d.source, d.conversation_id, d.items, d.customer_name, d.phone, d.city, d.address, d.total_price, d.status,
           d.order_id, d.error, d.created_at, d.decided_at
    FROM ai_order_drafts d
    WHERE ${status ? sql`d.status = ${status}` : sql`true`}
    ORDER BY (d.status = 'pending') DESC, d.created_at DESC LIMIT 200`;
}
