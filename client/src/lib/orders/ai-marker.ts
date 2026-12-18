/**
 * Orders created from an AI assistant conversation start their private note with this
 * text (see lib/ai/orders.ts). The admin Commandes page shows an "IA" badge for them.
 * No database change needed. Client-safe (no server imports).
 */
export const AI_ORDER_NOTE_PREFIX = "Commande prise par l'assistant IA";

export const isAiOrder = (order: { private_note?: string | null }) =>
  typeof order.private_note === 'string' && order.private_note.startsWith(AI_ORDER_NOTE_PREFIX);
