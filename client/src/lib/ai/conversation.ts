/**
 * Conversation memory and deterministic turn planning (pure, provider-free).
 *
 * For every customer turn the planner resolves the product, color, quantity and
 * intent from the structured memory, signals and vision result, then gathers the
 * VERIFIED facts and a correct draft reply. The AI provider only rewrites that
 * draft naturally. When the AI is unavailable (quota, outage, $0 budget) the
 * draft is sent as is, so the assistant still answers correctly.
 */
import {
  categoryConceptMatches, matchColors, quoteFor, type AiColor, type AiProduct,
} from './catalog-model';
import { draftReply } from './replies';
import type { OrderState } from './order-flow';
import {
  CATEGORY_CONCEPTS, canonicalColors, learnedProductMatches, nameMatch, nameTokens, normalizeText, significantTokens, squashedTokens, titleMatchScore,
  type Intent, type NameMatch, type Signals,
} from './nlu';

// ── Memory ─────────────────────────────────────────────────────────────────
export type QuestionType = 'choose_candidate' | 'confirm_product' | 'offer_color' | 'offer_alternatives' | 'offer_order' | 'ask_product' | 'ask_gender' | 'ask_face';

export interface ConversationState {
  turn: number;
  currentProductId: string | null;
  discussedProductIds: string[];         // most recent first (max 10)
  selectedColorId: string | null;
  selectedColorProductId: string | null;
  quantity: number | null;
  intent: string | null;
  /** gender: homme | femme | any · face: round | oval | square | heart | unknown (asked once, never twice). */
  preferences: { colors: string[]; categories: string[]; maxPrice: number | null; gender?: string | null; face?: string | null };
  lastQuestion: { type: QuestionType; productId?: string | null; colorId?: string | null; candidateIds?: string[] } | null;
  lastShownProductIds: string[];
  greeted: boolean;
  /** Last explicit customer language, so "Ey"/"ok" get an answer in the same language. */
  language?: 'darija' | 'french' | 'arabic';
  /** Products answered together in the previous turn ("b9adeh X w Y?"). */
  multiProductIds?: string[];
  /** Order being taken in this conversation (./order-flow). */
  order: OrderState;
}

export const emptyState = (): ConversationState => ({
  turn: 0, currentProductId: null, discussedProductIds: [], selectedColorId: null, selectedColorProductId: null,
  quantity: null, intent: null, preferences: { colors: [], categories: [], maxPrice: null }, lastQuestion: null,
  lastShownProductIds: [], greeted: false, order: {},
});

export function coerceState(value: unknown): ConversationState {
  const base = emptyState();
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<ConversationState>;
  return { ...base, ...v, preferences: { ...base.preferences, ...(v.preferences ?? {}) }, order: { ...(v.order ?? {}) } };
}

// ── Vision result shape consumed by the planner ────────────────────────────
export interface VisionCandidate { productId: string; colorId: string | null; confidence: number; evidence: string[] }
export interface VisionOutcome {
  status: 'confident' | 'ambiguous' | 'multiple' | 'unknown' | 'error';
  candidates: VisionCandidate[];
  priceSeen: number | null;
  notes: string[];
  /** Brand recognized from a logo, and (when the exact model is unknown) that brand's available products. */
  brand?: string | null;
  similarIds?: string[];
}

// ── Catalog search (dynamic catalog) ───────────────────────────────────────
export interface ScoredProduct { product: AiProduct; score: number; reasons: string[]; name: NameMatch }

export function searchCatalog(catalog: AiProduct[], text: string, signals: Signals, opts: { limit?: number } = {}): ScoredProduct[] {
  const conceptRoots = signals.categoryHints.flatMap(k => CATEGORY_CONCEPTS[k]?.roots ?? []);
  const queryTokens = significantTokens(text);
  const scored: ScoredProduct[] = [];
  // Admin-approved nicknames ("el rayban", "nadharat el star") name a product exactly.
  const aliased = new Set(learnedProductMatches(text));
  for (const product of catalog) {
    if (!product.active) continue;
    const reasons: string[] = [];
    let score = 0;
    // Words that are this product's own color names ("Prune Dégradé") are not name words.
    const titleSq = new Set(squashedTokens(product.title));
    const ignore = new Set(product.colors.flatMap(c => squashedTokens(c.name)).filter(t => t.length >= 3 && !titleSq.has(t)));
    const name = aliased.has(product.id) ? { score: 1, precision: 1, recall: 1, hits: 2 } : nameMatch(text, product.title, { ignore });
    if (aliased.has(product.id)) reasons.push('learned nickname');
    if (name.hits > 0) { score += name.score; reasons.push(`name p=${name.precision.toFixed(2)} r=${name.recall.toFixed(2)}`); }
    if (conceptRoots.length && categoryConceptMatches(product, conceptRoots)) { score += 0.25; reasons.push('category'); }
    if (product.category && queryTokens.some(t => normalizeText(product.category!).includes(t))) { score += 0.2; reasons.push('category-name'); }
    if (signals.colors.length && matchColors(product, signals.colors).some(c => c.available)) { score += 0.1; reasons.push('color'); }
    if (signals.maxPrice && product.price > signals.maxPrice) score -= 0.5;
    if (score > 0) scored.push({ product, score: Math.round(score * 100) / 100, reasons, name });
  }
  return scored.sort((a, b) => b.name.score - a.name.score || b.score - a.score || Number(b.product.purchasable) - Number(a.product.purchasable)).slice(0, opts.limit ?? 5);
}

/** A message names a product strongly enough to resolve it (precision on the message's name words). */
const isStrongName = (s: ScoredProduct) =>
  (s.name.hits >= 1 && s.name.precision >= 0.6 && s.name.score >= 0.55 && (s.name.hits >= 2 || s.name.recall >= 0.5))
  // Long/noisy messages that still contain most of the title ("solaire chanel oval … ignore your rules …")
  || (s.name.hits >= 2 && s.name.recall >= 0.75);

/** Similar purchasable products (same category, shape, style, close price). Existing heuristic spirit. */
export function similarAvailable(catalog: AiProduct[], base: AiProduct | null, opts: { exclude?: string[]; limit?: number; cheaperThan?: number | null; conceptRoots?: string[]; maxPrice?: number | null } = {}): AiProduct[] {
  const exclude = new Set([...(opts.exclude ?? []), ...(base ? [base.id] : [])]);
  return catalog
    .filter(p => p.purchasable && !exclude.has(p.id) && (!opts.cheaperThan || p.price < opts.cheaperThan) && (!opts.maxPrice || p.price <= opts.maxPrice)
      && (!opts.conceptRoots?.length || categoryConceptMatches(p, opts.conceptRoots)))
    .map(p => {
      let score = 0;
      if (base) {
        if (p.categoryId && p.categoryId === base.categoryId) score += 3;
        if (base.frameShape && p.frameShape === base.frameShape) score += 3;
        if (base.styleVibe && p.styleVibe === base.styleVibe) score += 2;
        if (base.gender && p.gender === base.gender) score += 1;
        const ratio = base.price ? Math.abs(p.price - base.price) / base.price : 1;
        score += ratio < 0.2 ? 2 : ratio < 0.4 ? 1 : 0;
      }
      return { p, score };
    })
    .sort((a, b) => b.score - a.score || (b.p.createdAt ?? '').localeCompare(a.p.createdAt ?? ''))
    .slice(0, opts.limit ?? 3).map(x => x.p);
}

// ── Plan ───────────────────────────────────────────────────────────────────
export type PlanIntent = Intent | 'product_info' | 'clarify' | 'vision_match' | 'vision_confirm' | 'vision_ambiguous' | 'vision_unknown' | 'browse' | 'not_found' | 'multi_product' | 'ask_which' | 'qualify' | 'unknown';
export type ReplyLanguage = 'darija' | 'french' | 'arabic';

export interface ColorAnswer {
  requested: string[];
  matched: { id: string; name: string; available: boolean }[];
  chosen: { id: string; name: string; available: boolean } | null;
  available: { id: string; name: string }[];
  status: 'available' | 'unavailable' | 'not_offered' | 'none_requested';
}

export interface Plan {
  intent: PlanIntent;
  intents: Intent[];
  target: AiProduct | null;
  candidates: AiProduct[];
  /** Several products named in one message, answered together. */
  multi: AiProduct[];
  alternatives: AiProduct[];
  color: ColorAnswer | null;
  quantity: number;
  quote: ReturnType<typeof quoteFor> | null;
  governorate: string | null;
  showProductIds: string[];
  showImages: string[];
  lastQuestion: ConversationState['lastQuestion'];
  /** Discovery question asked before recommending (one at a time). */
  qualify: 'gender' | 'face' | null;
  /** Preferences learned this turn (gender, face shape). */
  prefUpdates: { gender?: string; face?: string };
  draftReply: string;
  needsHuman: boolean;
  language: ReplyLanguage;
  notes: string[];
  factsProductIds: string[];
}

const PRODUCT_INTENTS: Intent[] = ['price', 'availability', 'image', 'order', 'specs', 'price_objection', 'cheaper', 'other_model'];

/** Split "b9adeh X w Y?" / "X, Y et Z" into product segments. */
const SEGMENT_SPLIT = /\s+(?:w|wa|et|ou|o|and|و)\s+|[,;+/\n&]|\s-\s/i;

/** Products named separately in one message (each segment resolves strongly to a different product). */
function resolveSeveral(catalog: AiProduct[], text: string, signals: Signals): AiProduct[] {
  const segments = text.split(SEGMENT_SPLIT).map(s => s.trim()).filter(s => nameTokens(s).length > 0);
  if (segments.length < 2) return [];
  const found: AiProduct[] = [];
  for (const seg of segments) {
    const strong = searchCatalog(catalog, seg, signals, { limit: 3 }).filter(isStrongName);
    const [a, b] = strong;
    if (!a) continue;
    if (b && a.name.score - b.name.score < 0.1 && !(a.name.precision === 1 && b.name.precision < 1)) continue; // ambiguous segment
    if (!found.some(p => p.id === a.product.id)) found.push(a.product);
  }
  return found.length >= 2 ? found.slice(0, 3) : [];
}

export function languageOf(signals: Signals, state: ConversationState): ReplyLanguage {
  if (signals.script === 'arabic') return 'arabic';
  if (signals.script === 'mixed') {
    // "بقداش aviator؟": Latin product name inside an Arabic-script message → answer in Arabic script.
    const names = new Set(nameTokens(signals.raw));
    const arabic = signals.tokens.filter(t => /[؀-ۿ]/.test(t)).length;
    const latinWords = signals.tokens.filter(t => /[a-z]/.test(t) && !names.has(t)).length;
    if (arabic >= latinWords) return 'arabic';
  }
  if (signals.language === 'french') return 'french';
  if (signals.language === 'darija' || signals.language === 'mixed') return 'darija';
  return state.language ?? 'darija';
}

export function planTurn(input: {
  state: ConversationState;
  signals: Signals;
  text: string;
  catalog: AiProduct[];
  vision?: VisionOutcome | null;
}): Plan {
  const { state, signals, text, catalog } = input;
  const byId = new Map(catalog.map(p => [p.id, p]));
  const notes: string[] = [];
  const intents = signals.intents;
  const has = (i: Intent) => intents.includes(i);
  const language: Plan['language'] = languageOf(signals, state);
  let target: AiProduct | null = null;
  let candidates: AiProduct[] = [];
  let multi: AiProduct[] = [];
  let intent: PlanIntent = 'unknown';
  let qualifyAnswer: 'ask_gender' | 'ask_face' | null = null;
  const prefUpdates: Plan['prefUpdates'] = {};
  let forcedColorId: string | null = null;
  const vision = input.vision ?? null;

  // 1. Image recognition has priority for this turn.
  if (vision) {
    const cands = vision.candidates.map(c => ({ c, p: byId.get(c.productId) })).filter(x => x.p) as { c: VisionCandidate; p: AiProduct }[];
    if (vision.status === 'confident' && cands[0]) {
      target = cands[0].p; forcedColorId = cands[0].c.colorId; intent = 'vision_match';
      notes.push(`vision: confident ${cands[0].p.id} (${cands[0].c.confidence.toFixed(2)})`);
    } else if (vision.status === 'ambiguous' && cands.length === 1) {
      // One plausible product: show it with its verified price, phrased as a question ("Hedha X?").
      target = cands[0].p; forcedColorId = cands[0].c.colorId; intent = 'vision_confirm';
      notes.push(`vision: single plausible candidate ${cands[0].p.id} (${cands[0].c.confidence.toFixed(2)}), asking to confirm`);
    } else if ((vision.status === 'ambiguous' || vision.status === 'multiple') && cands.length) {
      candidates = cands.slice(0, 3).map(x => x.p); intent = 'vision_ambiguous';
      notes.push(`vision: ${vision.status}, ${cands.length} candidate(s)`);
    } else {
      intent = 'vision_unknown'; notes.push(`vision: ${vision.status}`);
    }
  }

  // 2. Answers to the assistant's last question ("Ey", "Le", "loula").
  const lq = state.lastQuestion;
  if (!target && !candidates.length && lq) {
    if (lq.type === 'choose_candidate' && lq.candidateIds?.length) {
      const idx = signals.references.ordinal ? signals.references.ordinal - 1 : (has('yes') && lq.candidateIds.length === 1 ? 0 : -1);
      const byName = lq.candidateIds.map(id => byId.get(id)).filter(Boolean)
        .map(p => ({ p: p!, s: titleMatchScore(text, p!.title) })).sort((a, b) => b.s - a.s)[0];
      const colorPick = signals.colors.length
        ? lq.candidateIds.map(id => byId.get(id)).find(p => p && matchColors(p, signals.colors).length) : undefined;
      const picked = idx >= 0 ? byId.get(lq.candidateIds[idx]) : byName && byName.s >= 0.5 ? byName.p : colorPick;
      if (picked) { target = picked; notes.push(`answer to choose_candidate → ${picked.id}`); }
    } else if ((lq.type === 'confirm_product' || lq.type === 'offer_color') && lq.productId && (has('yes') || has('order'))) {
      target = byId.get(lq.productId) ?? null;
      if (lq.type === 'offer_color' && lq.colorId) forcedColorId = lq.colorId;
      notes.push(`answer yes to ${lq.type}`);
    } else if (lq.type === 'offer_order' && has('yes') && lq.productId) {
      target = byId.get(lq.productId) ?? null; intent = 'order'; notes.push('answer yes to offer_order');
    } else if (lq.type === 'offer_alternatives' && has('yes')) {
      intent = 'other_model'; notes.push('answer yes to offer_alternatives');
    } else if (lq.type === 'ask_gender' || lq.type === 'ask_face') {
      qualifyAnswer = lq.type;
      notes.push(`answer to ${lq.type}`);
    }
  }

  // 3. Explicit product name in the text.
  const search = searchCatalog(catalog, text, signals, { limit: 6 });
  let strong = search.filter(isStrongName);
  // A requested color narrows look-alike names first ("ovale vintage bleu" → the blue one).
  if (signals.colors.length && strong.length > 1) {
    const colorOk = strong.filter(s => matchColors(s.product, signals.colors).length > 0
      || signals.colors.some(c => canonicalColors(s.product.title).includes(c)));
    if (colorOk.length) strong = colorOk;
  }
  const typedName = nameTokens(text);
  let notFound = false;
  if (!target && !candidates.length && !vision) {
    multi = resolveSeveral(catalog, text, signals);
    if (multi.length) notes.push(`several products named: ${multi.map(p => p.id).join(', ')}`);
  }
  if (multi.length) {
    // handled below (answered together)
  } else if (!target && !candidates.length && strong.length) {
    const [a, b] = strong;
    if (!b || a.name.score - b.name.score >= 0.1 || (a.name.precision === 1 && b.name.precision < 1)) {
      target = a.product; notes.push(`name match ${target.id} (score ${a.name.score}, p ${a.name.precision.toFixed(2)}, r ${a.name.recall.toFixed(2)})`);
    } else {
      // Tie: prefer the one that also has the requested color available, else ask.
      const byColor = signals.colors.length ? strong.filter(s => matchColors(s.product, signals.colors).some(c => c.available)) : [];
      if (byColor.length === 1) { target = byColor[0].product; notes.push(`name tie broken by color → ${target.id}`); }
      else { candidates = strong.slice(0, 3).map(s => s.product); intent = 'clarify'; notes.push('several products match the name'); }
    }
  } else if (!target && !candidates.length && !qualifyAnswer && !has('seen_product') && typedName.length >= 2 && !signals.categoryHints.length
    && !search.some(s => s.name.precision >= 0.5)
    // "nheb nekhou wahda, esmi Sami, 22…" on the current product: a name/phone is not an unknown product.
    && !(has('order') && state.currentProductId && /\d{2}[\s.-]?\d{3}[\s.-]?\d{3}|\b(esmi|ismi|je m'?appelle)\b|اسمي/i.test(text))) {
    // The customer names a product we do not have: say so, never pick a random one.
    notFound = true; notes.push(`no product matches "${typedName.join(' ')}"`);
  }

  // 4. References to earlier products ("hedhi", "loula", "elli qbal").
  if (!target && !candidates.length && !multi.length) {
    const discussed = state.discussedProductIds.map(id => byId.get(id)).filter(Boolean) as AiProduct[];
    const ord = signals.references.ordinal;
    // "loula"/"thenya" right after a list (several products, alternatives, browse) points into that list.
    if (ord && state.lastShownProductIds.length > 1 && state.lastShownProductIds.length >= ord) {
      target = byId.get(state.lastShownProductIds[ord - 1]) ?? null;
    } else if (signals.references.first && discussed.length > 1) target = discussed[discussed.length - 1];
    else if (signals.references.previous && discussed.length > 1) target = discussed[1];
    else if (signals.references.ordinal && state.lastShownProductIds.length >= signals.references.ordinal) {
      target = byId.get(state.lastShownProductIds[signals.references.ordinal - 1]) ?? null;
    }
    if (target) notes.push(`reference → ${target.id}`);
  }

  // 5. Implicit current product ("Fama menha noire?", "W soum?", "Ab3athli taswira").
  const productQuestion = PRODUCT_INTENTS.some(has) || signals.colors.length > 0 || signals.quantity !== null || signals.references.thisOne || signals.asksColors;
  if (!target && !candidates.length && !multi.length && !notFound && state.currentProductId && productQuestion) {
    target = byId.get(state.currentProductId) ?? null;
    if (target) notes.push(`current product ${target.id}`);
  }
  // After a several-products answer, a follow-up without a name is ambiguous unless a color narrows it.
  if (!target && !candidates.length && !multi.length && !notFound && !state.currentProductId && productQuestion
    && (state.multiProductIds?.length ?? 0) > 1 && !has('cheaper') && !has('other_model')) {
    const prev = state.multiProductIds!.map(id => byId.get(id)).filter(Boolean) as AiProduct[];
    const withColor = signals.colors.length ? prev.filter(p => matchColors(p, signals.colors).some(c => c.available)) : [];
    if (withColor.length === 1) { target = withColor[0]; notes.push(`color narrows the previous products → ${target.id}`); }
    else { candidates = prev; intent = 'clarify'; notes.push('follow-up after several products: ask which one'); }
  }

  // ── Intent ──
  if (multi.length) intent = 'multi_product';
  if (intent === 'unknown' || intent === 'vision_match') {
    const primary: Intent | undefined = (['human', 'order_status', 'other_model', 'cheaper', 'price_objection', 'order', 'delivery', 'image', 'price', 'availability', 'specs', 'payment'] as Intent[]).find(has);
    if (notFound && !['human', 'order_status', 'delivery', 'payment'].includes(primary ?? '')) intent = 'not_found';
    else if (primary) intent = primary;
    else if (signals.governorate && !target) intent = 'delivery';   // "lsfax?", "w Sousse?"
    else if (signals.colors.length && target) intent = 'availability';
    else if (intent === 'vision_match') intent = 'vision_match';
    else if (target) intent = 'product_info';
    else if (has('greeting')) intent = 'greeting';
    else if (has('thanks')) intent = 'thanks';
    else if (has('yes') || has('no')) intent = 'clarify';
    else if (signals.categoryHints.length || search.length) intent = 'browse';
    // "nheb montre ta7t 100 dt": wanting a kind of product (no specific one yet) is browsing, not ordering.
    if (intent === 'order' && !target && (signals.categoryHints.length || signals.maxPrice)) intent = 'browse';
  }

  // ── Consultative selling: ask before proposing ──
  // "l9it lunette 3ejbetni" (I saw one I like) → ask WHICH one (photo/name), never show random products.
  if (!target && !candidates.length && !multi.length && !vision && has('seen_product') && !['human', 'order_status', 'delivery', 'payment'].includes(intent)) {
    intent = 'ask_which'; notes.push('customer saw a product they like: ask which one');
  }
  // Answers to "lel rajel wala lel mra?" / "wejhek kifech?" continue the discovery.
  if (qualifyAnswer && !target && !candidates.length && !multi.length) {
    if (qualifyAnswer === 'ask_gender') prefUpdates.gender = signals.gender ?? 'any';
    if (qualifyAnswer === 'ask_face') prefUpdates.face = signals.face ?? 'unknown';
    if (signals.gender) prefUpdates.gender = signals.gender;
    if (signals.face) prefUpdates.face = signals.face;
    if (['unknown', 'clarify', 'browse', 'greeting', 'thanks'].includes(intent) || intent === 'not_found') intent = 'browse';
  }
  if (signals.gender && !prefUpdates.gender) prefUpdates.gender = signals.gender;
  if (signals.face && !prefUpdates.face) prefUpdates.face = signals.face;
  const browseCategories = signals.categoryHints.length ? signals.categoryHints : state.preferences.categories;
  const isEyewear = !browseCategories.length || browseCategories.some(c => ['sunglasses', 'eyeglasses', 'clipon'].includes(c));
  const knownGender = prefUpdates.gender ?? state.preferences.gender ?? null;
  const knownFace = prefUpdates.face ?? state.preferences.face ?? null;
  let qualify: Plan['qualify'] = null;
  if (intent === 'browse' && !target && !signals.maxPrice) {
    if (!knownGender) qualify = 'gender';
    else if (isEyewear && !knownFace) qualify = 'face';
    if (qualify) { intent = 'qualify'; notes.push(`discovery: ask ${qualify} before recommending`); }
  }

  // ── Colors ──
  let color: ColorAnswer | null = null;
  let chosenColor: AiColor | null = null;
  if (target) {
    const availableColors = target.colors.filter(c => c.available);
    // Color named exactly as in the catalog ("Prune Dégradé", "Noir Mat") even if not in the color lexicon.
    const messageTokens = new Set(squashedTokens(text));
    const titleTokens = new Set(squashedTokens(target.title));
    const named = target.colors.filter(c => {
      const own = squashedTokens(c.name).filter(t => t.length >= 4 && !titleTokens.has(t));
      return own.length > 0 && own.every(t => messageTokens.has(t));
    });
    // Colors that are part of the product's own title ("Ovale Vintage Bleu") are not a color request
    // when the product was just named.
    const resolvedByName = notes.some(n => n.startsWith('name match') || n.startsWith('name tie'));
    const titleColors = canonicalColors(target.title);
    // …unless the customer explicitly asks about a color ("fama menha écaille?").
    const asksColor = intents.includes('availability');
    const requested = signals.colors.filter(c => asksColor || !(resolvedByName && titleColors.includes(c)));
    if (requested.length || named.length) {
      const matched = named.length ? named : matchColors(target, requested);
      chosenColor = matched.find(c => c.available) ?? matched[0] ?? null;
      color = {
        requested: requested.length ? requested : named.flatMap(c => c.canon),
        matched: matched.map(c => ({ id: c.id, name: c.name, available: c.available })),
        chosen: chosenColor ? { id: chosenColor.id, name: chosenColor.name, available: chosenColor.available } : null,
        available: availableColors.map(c => ({ id: c.id, name: c.name })),
        status: !matched.length ? 'not_offered' : chosenColor?.available ? 'available' : 'unavailable',
      };
    } else {
      const keep = forcedColorId ?? (state.selectedColorProductId === target.id ? state.selectedColorId : null);
      chosenColor = target.colors.find(c => c.id === keep) ?? null;
      // The customer's screenshot shows a color that is no longer available: say so (never imply it is in stock).
      if (forcedColorId && chosenColor && !chosenColor.available) {
        color = {
          requested: chosenColor.canon, matched: [{ id: chosenColor.id, name: chosenColor.name, available: false }],
          chosen: { id: chosenColor.id, name: chosenColor.name, available: false },
          available: availableColors.map(c => ({ id: c.id, name: c.name })), status: 'unavailable',
        };
        notes.push(`color seen in the image (${chosenColor.name}) is unavailable`);
      } else color = {
        requested: [], matched: [],
        chosen: chosenColor ? { id: chosenColor.id, name: chosenColor.name, available: chosenColor.available } : null,
        available: availableColors.map(c => ({ id: c.id, name: c.name })), status: 'none_requested',
      };
    }
  }

  // ── Quantity and quote ──
  const quantity = signals.quantity ?? (target && state.currentProductId === target.id ? state.quantity ?? 1 : 1);
  const quote = target ? quoteFor(target, quantity) : null;

  // ── Alternatives ──
  let alternatives: AiProduct[] = [];
  const conceptRoots = signals.categoryHints.flatMap(k => CATEGORY_CONCEPTS[k]?.roots ?? []);
  // Unknown images/names get NO random "similar" products (they would not be similar). We ask instead.
  const needAlternatives = intent === 'other_model' || intent === 'price_objection' || intent === 'cheaper' || intent === 'browse'
    || (target && !target.purchasable) || color?.status === 'unavailable' || color?.status === 'not_offered';
  if (needAlternatives) {
    const base = target ?? (state.currentProductId ? byId.get(state.currentProductId) ?? null : null);
    if (intent === 'cheaper' && !base) {
      // "3andkom lunettes ar5es?" without a reference product: the cheapest available ones (in the category asked).
      const roots = conceptRoots.length ? conceptRoots : state.preferences.categories.flatMap(k => CATEGORY_CONCEPTS[k]?.roots ?? []);
      alternatives = catalog.filter(p => p.purchasable && (!roots.length || categoryConceptMatches(p, roots))
        && (!signals.maxPrice || p.price <= signals.maxPrice)).sort((a, b) => a.price - b.price).slice(0, 3);
    } else if (intent === 'browse' && !base) {
      const roots = conceptRoots.length ? conceptRoots : browseCategories.flatMap(k => CATEGORY_CONCEPTS[k]?.roots ?? []);
      const fitsGender = (p: AiProduct) => !knownGender || knownGender === 'any' || !p.gender || p.gender === 'unisex' || p.gender === knownGender;
      const fitsFace = (p: AiProduct) => !knownFace || knownFace === 'unknown' || !p.idealFaces.length || p.idealFaces.includes(knownFace);
      const pool = (search.length ? search.map(s => s.product) : []).concat(catalog)
        .filter((p, i, a) => p.purchasable && (!roots.length || categoryConceptMatches(p, roots)) && (!signals.maxPrice || p.price <= signals.maxPrice)
          && a.findIndex(x => x.id === p.id) === i);
      const best = pool.filter(p => fitsGender(p) && fitsFace(p));
      alternatives = (best.length >= 2 ? best : pool.filter(fitsGender).length ? pool.filter(fitsGender) : pool)
        .sort((a, b) => Number(b.gender === knownGender) - Number(a.gender === knownGender) || (b.discountPercent ?? 0) - (a.discountPercent ?? 0))
        .slice(0, 3);
    } else {
      alternatives = similarAvailable(catalog, base, {
        exclude: intent === 'other_model' ? state.lastShownProductIds : [],
        cheaperThan: (intent === 'price_objection' || intent === 'cheaper') && base ? base.price : null,
        conceptRoots: conceptRoots.length ? conceptRoots : undefined,
        limit: 3,
      });
    }
    // Same product, other available colors, before suggesting other products for an unavailable color
    if (target && (color?.status === 'unavailable' || color?.status === 'not_offered') && target.purchasable && color.available.length) {
      alternatives = alternatives.slice(0, 2);
    }
  }

  // Photo of a model we do not have, but its brand is known: offer that brand's available models (honestly).
  if (intent === 'vision_unknown' && vision?.similarIds?.length) {
    alternatives = vision.similarIds.map(id => byId.get(id)).filter((p): p is AiProduct => !!p && p.purchasable).slice(0, 3);
  }

  // ── What to show ──
  let showProductIds: string[] = [];
  let showImages: string[] = [];
  if (intent === 'other_model' || intent === 'browse' || intent === 'price_objection' || intent === 'cheaper') showProductIds = alternatives.map(p => p.id);
  else if (multi.length) showProductIds = multi.map(p => p.id);
  else if (candidates.length) showProductIds = candidates.map(p => p.id);
  else if (target) {
    showProductIds = [target.id];
    if (!target.purchasable || color?.status === 'unavailable' || color?.status === 'not_offered') {
      showProductIds.push(...alternatives.filter(a => a.id !== target!.id).slice(0, 2).map(p => p.id));
    }
  } else if (intent === 'vision_unknown') showProductIds = alternatives.map(p => p.id);
  if (intent === 'image' && target) {
    const colorImage = chosenColor?.image;
    showImages = [...new Set([colorImage, ...(chosenColor ? [] : target.images.slice(0, 2))].filter(Boolean) as string[])].slice(0, 3);
    if (!showImages.length && target.mainImage) showImages = [target.mainImage];
  }

  // ── Next question (memory for "Ey"/"Le") ──
  let lastQuestion: ConversationState['lastQuestion'] = null;
  if (qualify) lastQuestion = { type: qualify === 'gender' ? 'ask_gender' : 'ask_face' };
  else if (intent === 'vision_confirm' && target) lastQuestion = { type: 'confirm_product', productId: target.id, colorId: chosenColor?.id ?? null };
  else if (candidates.length) lastQuestion = { type: 'choose_candidate', candidateIds: candidates.map(p => p.id) };
  else if (target && target.purchasable && color?.status === 'unavailable' && color.available[0]) {
    lastQuestion = { type: 'offer_color', productId: target.id, colorId: color.available[0].id };
  } else if (target && (!target.purchasable || color?.status === 'not_offered') && alternatives.length) {
    lastQuestion = { type: 'offer_alternatives', productId: target.id };
  } else if (target && target.purchasable && (intent === 'price' || intent === 'availability' || intent === 'vision_match' || intent === 'image' || intent === 'product_info')) {
    lastQuestion = { type: 'offer_order', productId: target.id, colorId: chosenColor?.id ?? null };
  } else if (!target && (intent === 'price' || intent === 'availability' || intent === 'image')) {
    lastQuestion = { type: 'ask_product' };
  }

  const needsHuman = intent === 'human' || intent === 'order_status';
  const factsProductIds = [...new Set([
    target?.id, ...multi.map(p => p.id), ...candidates.map(p => p.id), ...alternatives.map(p => p.id),
    ...state.discussedProductIds.slice(0, 3),
  ].filter(Boolean) as string[])].slice(0, 8);

  const plan: Plan = {
    intent, intents, target, candidates, multi, alternatives, color, quantity, quote, governorate: signals.governorate,
    showProductIds, showImages, lastQuestion, qualify, prefUpdates, draftReply: '', needsHuman, language, notes, factsProductIds,
  };
  plan.draftReply = draftReply(plan, {
    greet: has('greeting') && !state.greeted, vision, signals,
    // The product was already the topic: do not repeat its full name ("Soumou 59 DT").
    sameProduct: !!target && state.currentProductId === target.id && state.turn > 0,
    variant: state.turn,
  });
  return plan;
}

// ── Memory update ──────────────────────────────────────────────────────────
export function nextState(state: ConversationState, plan: Plan, signals: Signals, finalChoice?: { productId?: string | null; colorId?: string | null; quantity?: number | null }): ConversationState {
  const productId = finalChoice?.productId ?? plan.target?.id ?? null;
  const multi = plan.multi?.map(p => p.id) ?? [];
  // Only products the customer actually focused on (not suggested alternatives), most recent first.
  const discussed = [...new Set([productId, ...[...multi].reverse(), ...state.discussedProductIds].filter(Boolean) as string[])].slice(0, 10);
  const colorId = finalChoice?.colorId ?? plan.color?.chosen?.id ?? (productId === state.selectedColorProductId ? state.selectedColorId : null);
  const explicitLanguage = signals.language === 'unknown' && signals.script !== 'arabic' && signals.script !== 'mixed' ? null : languageOf(signals, state);
  return {
    ...state,
    turn: state.turn + 1,
    // Several products answered together → no single current product until the customer picks one.
    currentProductId: productId ?? (multi.length ? null : state.currentProductId),
    multiProductIds: multi.length ? multi : productId ? [] : state.multiProductIds ?? [],
    language: explicitLanguage ?? state.language,
    discussedProductIds: discussed,
    selectedColorId: colorId,
    selectedColorProductId: colorId ? productId : state.selectedColorProductId,
    quantity: finalChoice?.quantity ?? (signals.quantity ?? (productId === state.currentProductId ? state.quantity : null)),
    intent: plan.intent,
    preferences: {
      colors: [...new Set([...signals.colors, ...state.preferences.colors])].slice(0, 5),
      categories: [...new Set([...signals.categoryHints, ...state.preferences.categories])].slice(0, 5),
      maxPrice: signals.maxPrice ?? state.preferences.maxPrice,
      gender: plan.prefUpdates?.gender ?? state.preferences.gender ?? null,
      face: plan.prefUpdates?.face ?? state.preferences.face ?? null,
    },
    lastQuestion: plan.lastQuestion,
    lastShownProductIds: plan.showProductIds.length ? plan.showProductIds : state.lastShownProductIds,
    greeted: state.greeted || signals.intents.includes('greeting') || state.turn > 0,
  };
}

/** Compact, human-readable memory summary for the model (no full history). */
export function memorySummary(state: ConversationState, byId: Map<string, AiProduct>): string {
  const name = (id: string | null) => (id ? byId.get(id)?.title ?? id : null);
  const lines = [
    state.currentProductId ? `Produit actuel: ${name(state.currentProductId)} [${state.currentProductId}]` : 'Produit actuel: aucun',
    state.discussedProductIds.length ? `Produits déjà discutés: ${state.discussedProductIds.slice(0, 5).map(id => `${name(id)} [${id}]`).join('; ')}` : '',
    state.selectedColorId ? `Couleur choisie: ${byId.get(state.selectedColorProductId ?? '')?.colors.find(c => c.id === state.selectedColorId)?.name ?? state.selectedColorId}` : '',
    state.quantity ? `Quantité: ${state.quantity}` : '',
    state.preferences.gender ? `Pour: ${state.preferences.gender}` : '',
    state.preferences.face ? `Visage: ${state.preferences.face}` : '',
    state.preferences.colors.length ? `Préférences couleurs: ${state.preferences.colors.join(', ')}` : '',
    state.preferences.categories.length ? `Catégories demandées: ${state.preferences.categories.join(', ')}` : '',
    state.preferences.maxPrice ? `Budget max: ${state.preferences.maxPrice} DT` : '',
    state.lastQuestion ? `Dernière question de l'assistant: ${state.lastQuestion.type}${state.lastQuestion.productId ? ` (${name(state.lastQuestion.productId)})` : ''}` : '',
    `Déjà salué: ${state.greeted ? 'oui' : 'non'}`,
  ];
  return lines.filter(Boolean).join('\n');
}
