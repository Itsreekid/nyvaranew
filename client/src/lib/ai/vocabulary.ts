/**
 * Learned vocabulary (ai_vocabulary, migration 021).
 *
 * How the assistant learns words:
 *  1. A customer uses a word the assistant does not know ("9addechlek", "nadharet", a nickname).
 *  2. The word is saved as a SUGGESTION, with the (redacted) message and, in hybrid mode,
 *     how the AI understood it ("probably means: price"). Nothing changes yet.
 *  3. An admin approves it in AI Sales Center → Vocabulaire, choosing what it means
 *     (an intent, a color, a category, a governorate or a product nickname).
 *  4. From then on local intelligence understands it, at $0, without the AI.
 * Only approved terms change behavior, so a customer can never teach it something wrong.
 */
import { sql } from '@/lib/db';
import { CHECKOUT_GOVERNORATES } from '../governorates';
import type { AiProduct } from './catalog-model';
import type { Plan } from './conversation';
import {
  CATEGORY_CONCEPTS, COLOR_KEYS, INTENT_KEYS, normalizeText, setLearnedVocabulary, squashedTokens, unknownWords,
  type LearnedTerm, type Signals, type VocabularyKind,
} from './nlu';
import { redactText } from './privacy';
import type { Understanding } from './prompt';

export const VOCABULARY_KINDS: (VocabularyKind | 'unclassified')[] = ['intent', 'color', 'category', 'governorate', 'product', 'unclassified'];

const TTL = () => Number(process.env.AI_CATALOG_TTL_MS ?? 10_000);
let cache: { at: number; count: number } | null = null;

/** Load approved terms into the language understanding (cached a few seconds). */
export async function loadVocabulary(force = false): Promise<number> {
  if (!force && cache && Date.now() - cache.at < TTL()) return cache.count;
  try {
    const rows = await sql<LearnedTerm[]>`SELECT term, kind, value FROM ai_vocabulary WHERE status = 'approved' AND value IS NOT NULL`;
    setLearnedVocabulary(rows);
    cache = { at: Date.now(), count: rows.length };
    return rows.length;
  } catch {
    cache = { at: Date.now(), count: 0 }; // table missing (migration 021 not applied): built-in lexicon only
    return 0;
  }
}
export const invalidateVocabulary = () => { cache = null; };

/** Is `value` a valid meaning for `kind`? (product ids are checked against the database by the caller.) */
export function validMeaning(kind: string, value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false;
  switch (kind) {
    case 'intent': return (INTENT_KEYS as string[]).includes(value);
    case 'color': return COLOR_KEYS.includes(value);
    case 'category': return value in CATEGORY_CONCEPTS;
    case 'governorate': return (CHECKOUT_GOVERNORATES as readonly string[]).includes(value);
    case 'product': return /^[0-9a-f-]{36}$/i.test(value);
    default: return false;
  }
}

interface Suggestion { term: string; kind: VocabularyKind | 'unclassified'; value: string | null; hint: unknown }

/**
 * Words worth learning from this turn (pure). A precise suggestion is made only when
 * there is exactly one unknown word and exactly one new meaning the AI found;
 * otherwise the words are 'unclassified' and the admin decides what they mean.
 */
export function suggestionsFromTurn(input: {
  text: string; catalog: AiProduct[]; localSignals: Signals; plan: Plan; understanding: Understanding | null; accepted: boolean;
}): Suggestion[] {
  const { text, catalog, localSignals, plan, understanding, accepted } = input;
  if (!text.trim() || text.length > 400) return [];
  const catalogWords = new Set(catalog.flatMap(p => [...squashedTokens(p.title), ...p.colors.flatMap(c => squashedTokens(c.name))]));
  const unknown = unknownWords(text, catalogWords);
  if (!unknown.length) return [];

  if (understanding && accepted) {
    const local = new Set<string>(localSignals.intents);
    const newIntents = (understanding.intents ?? []).filter(i => !local.has(i) && !['greeting', 'thanks'].includes(i) && (INTENT_KEYS as string[]).includes(i));
    const newColors = (understanding.colors ?? []).flatMap(c => COLOR_KEYS.filter(k => normalizeText(c).includes(k))).filter(c => !localSignals.colors.includes(c));
    const newCategory = understanding.category && !localSignals.categoryHints.includes(understanding.category) ? understanding.category : null;
    const meanings: { kind: VocabularyKind; value: string }[] = [
      ...newIntents.map(v => ({ kind: 'intent' as const, value: v })), ...newColors.map(v => ({ kind: 'color' as const, value: v })),
      ...(newCategory ? [{ kind: 'category' as const, value: newCategory }] : []),
    ];
    // Product nickname: the AI resolved a product the customer named with unknown words.
    if (!meanings.length && unknown.length === 1 && plan.target && (understanding.product_names ?? []).length === 1) {
      return [{ term: unknown[0], kind: 'product', value: plan.target.id, hint: { product: plan.target.title, ai: understanding } }];
    }
    if (unknown.length === 1 && meanings.length === 1) return [{ term: unknown[0], ...meanings[0], hint: { ai: understanding } }];
    return unknown.map(term => ({ term, kind: 'unclassified', value: null, hint: { ai: understanding } }));
  }
  // Local mode: only when the message was not understood at all.
  if (plan.intent === 'unknown' || plan.intent === 'not_found') {
    return unknown.map(term => ({ term, kind: 'unclassified', value: null, hint: { localIntent: plan.intent } }));
  }
  return [];
}

/** Save suggestions (existing ones just count one more sighting; approved/rejected ones are left alone). */
export async function recordSuggestions(list: Suggestion[], text: string, source: 'ai' | 'local'): Promise<void> {
  if (!list.length) return;
  const example = redactText(text).slice(0, 300);
  try {
    for (const s of list) {
      const normalized = normalizeText(s.term);
      if (!normalized || normalized.length < 2 || s.term.length > 80) continue;
      await sql`
        INSERT INTO ai_vocabulary (term, normalized, kind, value, status, source, example, hint)
        VALUES (${s.term.slice(0, 80)}, ${normalized}, ${s.kind}, ${s.value}, 'suggested', ${source}, ${example}, ${sql.json((s.hint ?? null) as never)})
        ON CONFLICT (normalized) DO UPDATE SET hits = ai_vocabulary.hits + 1, updated_at = now(),
          kind = CASE WHEN ai_vocabulary.status = 'suggested' AND ai_vocabulary.kind = 'unclassified' THEN EXCLUDED.kind ELSE ai_vocabulary.kind END,
          value = CASE WHEN ai_vocabulary.status = 'suggested' AND ai_vocabulary.kind = 'unclassified' THEN EXCLUDED.value ELSE ai_vocabulary.value END`;
    }
  } catch { /* migration 021 not applied: learning disabled, conversation unaffected */ }
}

// ── Admin operations ─────────────────────────────────────────────────────────
export async function listVocabulary(status?: string) {
  return sql`
    SELECT v.id, v.term, v.kind, v.value, v.status, v.source, v.example, v.hint, v.hits, v.created_at, v.updated_at,
      CASE WHEN v.kind = 'product' THEN (SELECT p.title FROM products p WHERE p.id::text = v.value) END AS product_title
    FROM ai_vocabulary v
    WHERE ${status ? sql`v.status = ${status}` : sql`true`}
    ORDER BY (v.status = 'suggested') DESC, v.hits DESC, v.updated_at DESC LIMIT 500`;
}

export type VocabError = { error: string; status: number };

async function checkMeaning(kind: string, value: unknown): Promise<VocabError | null> {
  if (!validMeaning(kind, value)) return { error: 'Signification invalide pour ce type.', status: 400 };
  if (kind === 'product') {
    const [p] = await sql`SELECT id FROM products WHERE id = ${value as string}::uuid`;
    if (!p) return { error: 'Produit introuvable.', status: 400 };
  }
  return null;
}

export async function addTerm(input: { term: unknown; kind: unknown; value: unknown }, adminUserId: string | null) {
  const term = typeof input.term === 'string' ? input.term.trim() : '';
  if (term.length < 2 || term.length > 80) return { error: 'Mot invalide (2 à 80 caractères).', status: 400 } as VocabError;
  const kind = String(input.kind);
  const bad = await checkMeaning(kind, input.value);
  if (bad) return bad;
  const normalized = normalizeText(term);
  if (!normalized) return { error: 'Mot invalide.', status: 400 } as VocabError;
  const [row] = await sql`
    INSERT INTO ai_vocabulary (term, normalized, kind, value, status, source, created_by)
    VALUES (${term}, ${normalized}, ${kind}, ${input.value as string}, 'approved', 'admin', ${adminUserId})
    ON CONFLICT (normalized) DO UPDATE SET kind = EXCLUDED.kind, value = EXCLUDED.value, status = 'approved', updated_at = now()
    RETURNING id, term, kind, value, status`;
  invalidateVocabulary();
  return row;
}

export async function updateTerm(id: string, patch: { status?: unknown; kind?: unknown; value?: unknown }) {
  const [current] = await sql<{ kind: string; value: string | null }[]>`SELECT kind, value FROM ai_vocabulary WHERE id = ${id}::uuid`;
  if (!current) return { error: 'Mot introuvable.', status: 404 } as VocabError;
  const status = patch.status === undefined ? undefined : String(patch.status);
  if (status && !['approved', 'suggested', 'rejected'].includes(status)) return { error: 'Statut invalide.', status: 400 } as VocabError;
  const kind = patch.kind === undefined ? current.kind : String(patch.kind);
  const value = patch.value === undefined ? current.value : (patch.value as string | null);
  if (!VOCABULARY_KINDS.includes(kind as VocabularyKind)) return { error: 'Type invalide.', status: 400 } as VocabError;
  if (status === 'approved' || (patch.kind !== undefined && kind !== 'unclassified')) {
    const bad = await checkMeaning(kind, value);
    if (bad) return bad;
  }
  const [row] = await sql`
    UPDATE ai_vocabulary SET kind = ${kind}, value = ${value}, status = COALESCE(${status ?? null}, status), updated_at = now()
    WHERE id = ${id}::uuid RETURNING id, term, kind, value, status`;
  invalidateVocabulary();
  return row;
}

export async function deleteTerm(id: string) {
  await sql`DELETE FROM ai_vocabulary WHERE id = ${id}::uuid`;
  invalidateVocabulary();
}
