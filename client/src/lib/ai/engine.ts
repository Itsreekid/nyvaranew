/**
 * The AI salesperson engine: one customer turn in, one verified reply out.
 * It is platform-independent (AI Lab today; Messenger/Instagram/WhatsApp
 * adapters later) and provider-independent (see ./provider).
 */
import { formatPrice, productUrl, type AiProduct } from './catalog-model';
import { freshProducts, loadCatalog } from './catalog';
import {
  coerceState, memorySummary, nextState, planTurn, type ConversationState, type Plan, type VisionOutcome,
} from './conversation';
import { callModel, type CallContext, type CallLog } from './llm';
import { analyzeMessages, canonicalColors, CATEGORY_CONCEPTS, detectGovernorate, nameTokens, significantTokens, type Intent, type Signals } from './nlu';
import { continueOrder, orderReminder, startOrder, submittedReply, type OrderStep } from './order-flow';
import { submitAiOrder, type SubmitResult } from './orders';
import { redactText } from './privacy';
import { loadVocabulary, recordSuggestions, suggestionsFromTurn } from './vocabulary';
import {
  buildFacts, buildSystemPrompt, OUTPUT_SCHEMA, UNDERSTAND_PROMPT, UNDERSTAND_SCHEMA, validateModelOutput,
  type Example, type ModelOutput, type Understanding,
} from './prompt';
import type { ChatTurn } from './provider/types';
import { loadSettings, type AiSettings } from './settings';
import { estimateCostMicros } from './usage';
import { recognizeProducts, type NormalizedImage, type RecognitionDiagnostics } from './vision/recognize';

export interface HistoryMessage { role: 'user' | 'assistant'; text: string; createdAt?: string }

export interface ProductCard {
  productId: string;
  title: string;
  price: number;
  originalPrice: number | null;
  discountPercent: number | null;
  available: boolean;
  colorId: string | null;
  colorName: string | null;
  availableColors: string[];
  image: string | null;
  url: string;
}

export interface TurnDiagnostics {
  mode: AiSettings['assistant']['mode'];
  order: { stage: string | null; missing: string[]; action: string; result: { ok: boolean; kind?: string; ref?: string; error?: string } | null; mode: string } | null;
  intent: string;
  understanding: { used: boolean; reason: string | null; accepted: boolean; result: Understanding | null };
  replyDecision: string;
  /** Human-like delivery: wait before each message of the reply (split on blank lines), with "typing…". */
  deliveryDelaysMs: number[];
  signals: Pick<Signals, 'intents' | 'colors' | 'quantity' | 'governorate' | 'language' | 'categoryHints'> & { references: Signals['references'] };
  productId: string | null;
  colorId: string | null;
  colorName: string | null;
  candidates: { productId: string; title: string; confidence?: number }[];
  recognition: (RecognitionDiagnostics & { status: VisionOutcome['status']; confidence: number | null }) | null;
  verified: { price: number | null; originalPrice: number | null; available: boolean | null; colorStatus: string | null; stock: number | null; unlimitedStock: boolean | null; quote: Plan['quote'] };
  tools: string[];
  context: { recentMessages: number; summary: string; olderMessages: string[]; factsProductIds: string[] };
  planNotes: string[];
  draftReply: string;
  replySource: 'model' | 'draft';
  fallbackReason: string | null;
  validationProblems: string[];
  calls: CallLog[];
  apiRequests: number;
  tokens: { input: number; output: number; total: number };
  estimatedCostUsd: number;
  latencyMs: number;
  errors: string[];
}

export interface TurnResult {
  reply: string;
  cards: ProductCard[];
  images: string[];
  state: ConversationState;
  diagnostics: TurnDiagnostics;
}

function cardFor(p: AiProduct, colorId: string | null): ProductCard {
  const color = colorId ? p.colors.find(c => c.id === colorId) ?? null : null;
  const shownColor = color ?? p.colors.find(c => c.available) ?? null;
  return {
    productId: p.id, title: p.title, price: p.price, originalPrice: p.originalPrice, discountPercent: p.discountPercent,
    available: color ? color.available : p.purchasable,
    colorId: color?.id ?? null, colorName: color?.name ?? null,
    availableColors: p.colors.filter(c => c.available && c.name.trim()).map(c => c.name.trim()),
    image: (shownColor?.image ?? p.mainImage) || null,
    url: productUrl(p.id, color?.available ? color.id : shownColor?.available ? shownColor.id : null),
  };
}

const VALID_INTENTS = new Set<Intent>(['greeting', 'thanks', 'price', 'price_objection', 'cheaper', 'availability', 'image', 'other_model',
  'delivery', 'order', 'order_status', 'human', 'specs', 'yes', 'no', 'payment']);

/** Why local understanding is uncertain (→ ask the AI to interpret), or null when it is clear. */
export function understandingGap(plan: Plan, signals: Signals, text: string): string | null {
  if (!text.trim()) return null;
  if (plan.intent === 'unknown') return 'intent not understood';
  if (plan.intent === 'not_found') return 'product words not found in the catalog';
  if (plan.intent === 'clarify' && !plan.candidates.length) return 'nothing to clarify locally';
  if (plan.intent === 'browse' && !signals.categoryHints.length && nameTokens(text).length >= 2) return 'loose product search';
  return null;
}

/** Hybrid mode: which turns deserve an AI-written reply (everything else is answered locally). */
export function hybridReplyReason(plan: Plan, signals: Signals, understood: boolean): string | null {
  if (understood) return 'understood by the AI';
  if (['price_objection', 'cheaper', 'other_model', 'multi_product', 'specs', 'unknown'].includes(plan.intent)) return `open-ended turn (${plan.intent})`;
  const contentIntents = signals.intents.filter(i => !['greeting', 'thanks', 'yes', 'no'].includes(i));
  if (contentIntents.length >= 3) return 'several questions in one message';
  return null;
}

/** Merge the AI interpretation into local signals (the planner stays the only source of facts). */
function mergeUnderstanding(signals: Signals, u: Understanding): { signals: Signals; text: string } {
  const intents = new Set<Intent>(signals.intents);
  for (const i of u.intents ?? []) if (VALID_INTENTS.has(i as Intent)) intents.add(i as Intent);
  if (u.wants_cheaper) { intents.add('cheaper'); intents.delete('price'); }
  const colors = [...new Set([...signals.colors, ...canonicalColors((u.colors ?? []).join(' '))])];
  const ordinal = u.reference === 'first' ? 1 : u.reference === 'second' ? 2 : u.reference === 'third' ? 3 : signals.references.ordinal;
  const category = u.category && CATEGORY_CONCEPTS[u.category] ? [u.category] : [];
  return {
    signals: {
      ...signals,
      intents: [...intents],
      colors,
      quantity: signals.quantity ?? (Number.isInteger(u.quantity) && u.quantity! > 0 && u.quantity! <= 20 ? u.quantity! : null),
      governorate: signals.governorate ?? (u.governorate ? detectGovernorate(u.governorate) : null),
      references: { ...signals.references, thisOne: signals.references.thisOne || u.reference === 'current', previous: signals.references.previous || u.reference === 'previous', first: signals.references.first || u.reference === 'first', ordinal },
      categoryHints: [...new Set([...signals.categoryHints, ...category])],
      maxPrice: signals.maxPrice ?? (typeof u.max_price === 'number' && u.max_price > 0 ? u.max_price : null),
    },
    text: (u.product_names ?? []).map(s => String(s).slice(0, 80)).filter(Boolean).join(' w '),
  };
}

const resolves = (p: Plan) => !!(p.target || p.multi.length || p.candidates.length || p.alternatives.length) || !['unknown', 'not_found', 'clarify'].includes(p.intent);

/**
 * A person reads, thinks and types: the first message comes after min–max seconds (longer replies take
 * longer, with a little randomness), each following message 2–6 s later. Applied by whoever delivers the
 * reply (the AI Lab today, the Messenger/Instagram sender later). The server never sleeps.
 */
export function deliveryDelays(reply: string, settings: AiSettings): number[] {
  const min = (settings.assistant.replyDelayMinSec ?? 0) * 1000, max = Math.max(min, (settings.assistant.replyDelayMaxSec ?? 0) * 1000);
  return reply.split(/\n{2,}/).filter(Boolean).map((part, i) => {
    if (!max) return 0;
    if (i === 0) return Math.round(Math.min(max, min + part.length * 60 + Math.random() * 2500));
    return Math.round(Math.min(6000, 1800 + part.length * 45 + Math.random() * 800));
  });
}

/** Older messages beyond the recent window that share product words with the current message. */
function olderRelevant(history: HistoryMessage[], recentCount: number, text: string, products: AiProduct[]): HistoryMessage[] {
  const older = history.slice(0, Math.max(0, history.length - recentCount));
  if (!older.length) return [];
  const words = new Set([...significantTokens(text), ...products.flatMap(p => significantTokens(p.title))]);
  if (!words.size) return [];
  return older.filter(m => significantTokens(m.text).some(t => words.has(t))).slice(-3);
}

export async function runTurn(input: {
  conversationId: string | null;
  state: unknown;
  history: HistoryMessage[];        // previous messages, oldest first (excluding this turn)
  userTexts: string[];              // this turn (grouped consecutive messages)
  image?: NormalizedImage | null;
  examples?: Example[];
  source?: 'lab' | 'eval' | 'channel';
  settings?: AiSettings;
}): Promise<TurnResult> {
  const started = Date.now();
  const settings = input.settings ?? await loadSettings();
  const state: ConversationState = coerceState(input.state);
  const log: CallLog[] = [];
  const ctx: CallContext = { settings, budget: { remaining: settings.limits.maxCallsPerTurn }, conversationId: input.conversationId, source: input.source ?? 'lab', log };
  const errors: string[] = [];
  const tools: string[] = ['catalog.load'];
  const text = input.userTexts.filter(Boolean).join('\n');
  // Admin-approved vocabulary extends the language understanding before the message is analyzed.
  if (await loadVocabulary()) tools.push('vocabulary.learned');
  const signals = analyzeMessages(input.userTexts);

  let catalog = await loadCatalog();

  // Vision
  let vision: VisionOutcome | null = null;
  let recognition: TurnDiagnostics['recognition'] = null;
  if (input.image) {
    tools.push('vision.recognize');
    try {
      const r = await recognizeProducts({ image: input.image, catalog, ctx });
      vision = r.outcome;
      recognition = { ...r.diagnostics, status: r.outcome.status, confidence: r.outcome.candidates[0]?.confidence ?? null };
    } catch (error) {
      errors.push(`vision: ${(error as Error).message}`);
      vision = { status: 'error', candidates: [], priceSeen: null, notes: [(error as Error).message] };
    }
  }

  // Plan on the cached catalog, then re-plan on FRESH rows for every product involved.
  const planFresh = async (sig: Signals, planText: string) => {
    let p = planTurn({ state, signals: sig, text: planText, catalog, vision });
    const involved = [...new Set([...p.factsProductIds, ...(vision?.candidates.map(c => c.productId) ?? []), state.currentProductId ?? ''].filter(Boolean))];
    if (involved.length) {
      if (!tools.includes('catalog.fresh')) tools.push('catalog.fresh');
      const fresh = await freshProducts(involved);
      const freshById = new Map(fresh.map(x => [x.id, x]));
      catalog = catalog.map(x => freshById.get(x.id) ?? x).filter(x => !involved.includes(x.id) || freshById.has(x.id));
      p = planTurn({ state, signals: sig, text: planText, catalog, vision });
    }
    return p;
  };
  let plan = await planFresh(signals, text);
  let activeSignals = signals;
  const mode = settings.assistant.mode;

  // ── Order taking (always local: customer details are never sent to an AI provider) ──
  const ordersOn = settings.orders.mode !== 'off';
  const activeOrder = state.order?.stage === 'collecting' || state.order?.stage === 'confirming' ? state.order : null;
  let orderProduct: AiProduct | null = null;
  let orderStep: OrderStep | null = null;
  let orderResult: SubmitResult | null = null;
  if (activeOrder?.productId && ordersOn && !input.image) {
    tools.push('order.collect');
    [orderProduct] = await freshProducts([activeOrder.productId]);
    if (orderProduct?.purchasable) orderStep = continueOrder({ order: activeOrder, product: orderProduct, signals, text, lang: plan.language });
  }
  if (!orderStep && ordersOn && plan.intent === 'order' && plan.target?.purchasable) {
    tools.push('order.start');
    orderProduct = plan.target;
    orderStep = startOrder({ product: plan.target, colorId: plan.color?.chosen?.id ?? null, quantity: plan.quantity,
      previous: state.order, signals, text, lang: plan.language });
  }
  if (orderStep?.action === 'submit' && orderProduct) {
    tools.push('order.submit');
    try {
      orderResult = await submitAiOrder({ order: orderStep.order, product: orderProduct, settings, conversationId: input.conversationId, source: input.source ?? 'lab' });
    } catch (error) {
      errors.push(`order: ${(error as Error).message}`);
      orderResult = { ok: false, error: 'erreur technique, réessayez.' };
    }
    orderStep = { ...orderStep, reply: submittedReply(orderResult.ok ? { ok: true, ref: orderResult.ref } : orderResult, plan.language),
      order: orderResult.ok ? { stage: 'done', ref: orderResult.ref, name: orderStep.order.name, phone: orderStep.order.phone,
        governorate: orderStep.order.governorate, address: orderStep.order.address } : { ...orderStep.order, stage: 'confirming' } };
  }
  const orderTurn = !!orderStep;

  // Hybrid/enhanced: when local understanding is uncertain, the AI interprets the message
  // (intent, product words, colors, references). The planner then resolves the facts locally.
  const understanding: TurnDiagnostics['understanding'] = { used: false, reason: understandingGap(plan, signals, text), accepted: false, result: null };
  if (mode !== 'local' && understanding.reason && !orderTurn) {
    const out = await callModel(ctx, 'understand', {
      model: settings.assistant.model, system: UNDERSTAND_PROMPT,
      turns: [
        ...input.history.slice(-4).map(m => ({ role: m.role, parts: [{ type: 'text' as const, text: redactText(m.text.slice(0, 400)) }] })),
        { role: 'user' as const, parts: [{ type: 'text' as const, text: `MESSAGE TO INTERPRET:\n${redactText(text.slice(0, 800))}` }] },
      ].filter((t, i, a) => i > 0 || t.role === 'user' || a.length === 1),
      json: { schema: settings.assistant.useJsonSchema ? UNDERSTAND_SCHEMA : undefined },
      temperature: 0, maxOutputTokens: 220, reasoning: 'off',
    });
    if (out.ok && out.result.json && typeof out.result.json === 'object') {
      understanding.used = true;
      understanding.result = out.result.json as Understanding;
      tools.push('ai.understand');
      const merged = mergeUnderstanding(signals, understanding.result);
      const candidate = await planFresh(merged.signals, merged.text || (merged.signals.colors.length ? merged.signals.colors.join(' ') : ''));
      if (resolves(candidate) && !(candidate.intent === 'unknown')) {
        plan = candidate; understanding.accepted = true; activeSignals = merged.signals;
        plan.notes.push('plan from AI interpretation (facts resolved locally)');
      } else plan.notes.push('AI interpretation did not resolve more than local understanding');
    } else if (!out.ok) plan.notes.push(`AI interpretation unavailable (${out.reason})`);
  }
  if (plan.quote) tools.push('pricing.quote');
  if (plan.color) tools.push('availability.colors');
  if (plan.alternatives.length) tools.push('catalog.similar');
  if (plan.intent === 'delivery') tools.push('checkout.delivery');

  const byId = new Map(catalog.map(p => [p.id, p]));
  let factsProducts = plan.factsProductIds.map(id => byId.get(id)).filter(Boolean) as AiProduct[];
  const recentCount = settings.assistant.recentMessages;
  const recent = input.history.slice(-recentCount);
  const older = olderRelevant(input.history, recentCount, text, factsProducts);
  const summary = memorySummary(state, byId);

  // Model call (rewrites the verified draft naturally). It falls back to the draft on any problem.
  let reply = plan.draftReply;
  let replySource: TurnDiagnostics['replySource'] = 'draft';
  let fallbackReason: string | null = null;
  let validationProblems: string[] = [];
  let output: ModelOutput | null = null;

  const system = buildSystemPrompt(settings.assistant.instructions, input.examples ?? []);
  const buildTurns = (products: AiProduct[]): ChatTurn[] => {
    const facts = buildFacts(plan, products, { visionPriceSeen: vision?.priceSeen ?? null });
    // Customer texts are redacted (phones, e-mails, addresses, names) before leaving the server.
    const turns: ChatTurn[] = recent.map(m => ({ role: m.role, parts: [{ type: 'text', text: redactText(m.text.slice(0, 1200)) }] }));
    while (turns.length && turns[0].role !== 'user') turns.shift();
    turns.push({ role: 'user', parts: [{ type: 'text', text: [
      `MEMORY:\n${summary}`,
      older.length ? `OLDER RELEVANT MESSAGES:\n${older.map(m => `${m.role === 'user' ? 'Client' : 'Assistant'}: ${m.role === 'user' ? redactText(m.text.slice(0, 300)) : m.text.slice(0, 300)}`).join('\n')}` : '',
      vision ? `IMAGE: the customer sent an image. Recognition: ${vision.status}${vision.candidates[0] ? ` (best ${vision.candidates[0].productId}, ${vision.candidates[0].confidence})` : ''}.` : '',
      `REPLY LANGUAGE: ${plan.language === 'arabic' ? 'Tunisian Darija in Arabic script' : plan.language === 'french' ? 'French' : 'Tunisian Darija in Latin letters (arabizi)'}.`,
      `FACTS:\n${JSON.stringify(facts)}`,
      `DRAFT (correct, rewrite naturally in the customer's style): ${plan.draftReply}`,
      `CUSTOMER MESSAGE:\n${redactText(text) || (vision ? '(image only)' : '')}`,
    ].filter(Boolean).join('\n\n') }] });
    return turns;
  };

  const attempt = async (products: AiProduct[]) => {
    const out = await callModel(ctx, 'reply', {
      model: settings.assistant.model, system, turns: buildTurns(products),
      json: { schema: settings.assistant.useJsonSchema ? OUTPUT_SCHEMA : undefined },
      temperature: settings.assistant.temperature, maxOutputTokens: settings.assistant.maxOutputTokens, reasoning: settings.assistant.reasoning,
    });
    if (!out.ok) return { ok: false as const, reason: out.reason };
    const v = validateModelOutput(out.result.json, products, plan);
    return { ok: true as const, v };
  };

  // Mode policy: local never calls; hybrid only for turns that benefit; enhanced always.
  const hybridReason = hybridReplyReason(plan, activeSignals, understanding.accepted);
  const replyDecision = orderTurn ? 'order step: local reply (customer details never sent to an AI provider)'
    : mode === 'local' ? 'local mode: verified local reply'
    : mode === 'enhanced' ? 'enhanced mode: AI rewrites every reply'
    : hybridReason ? `hybrid: AI reply (${hybridReason})` : 'hybrid: simple turn answered locally (no API call)';
  const wantModelReply = !orderTurn && (mode === 'enhanced' || (mode === 'hybrid' && !!hybridReason));

  const first = wantModelReply ? await attempt(factsProducts) : { ok: false as const, reason: orderTurn ? 'order_turn_local' : mode === 'local' ? 'mode_local' : 'hybrid_local_turn' };
  if (!first.ok) fallbackReason = first.reason;
  else {
    let v = first.v;
    // The model mentions a product that is not in FACTS → look it up and retry once.
    const lookup = v.output?.needs_product_lookup;
    if (lookup && ctx.budget.remaining > 0) {
      tools.push('catalog.search');
      const found = planTurn({ state: { ...state, currentProductId: null, lastQuestion: null }, signals: analyzeMessages([lookup]), text: lookup, catalog });
      const extra = [found.target, ...found.candidates].filter(Boolean) as AiProduct[];
      if (extra.length) {
        factsProducts = [...new Map([...factsProducts, ...extra].map(p => [p.id, p])).values()];
        const second = await attempt(factsProducts);
        if (second.ok) v = second.v;
      }
    }
    validationProblems = v.problems;
    if (v.ok && v.output) { output = v.output; reply = v.output.reply; replySource = 'model'; }
    else fallbackReason = `validation: ${v.problems.slice(0, 3).join('; ')}`;
  }

  // Final choices: the model may refine the plan only within verified facts.
  const factsById = new Map(factsProducts.map(p => [p.id, p]));
  const productId = (output?.product_id && factsById.has(output.product_id) ? output.product_id : null) ?? plan.target?.id ?? null;
  const product = productId ? factsById.get(productId) ?? byId.get(productId) ?? null : null;
  const colorId = (output?.color_id && product?.colors.some(c => c.id === output.color_id) ? output.color_id : null)
    ?? (plan.target?.id === productId ? plan.color?.chosen?.id ?? null : null);
  const showIds = (output?.show_product_ids?.filter(id => factsById.has(id)).slice(0, 3) ?? [])
    .concat(output ? [] : plan.showProductIds);
  const finalShow = showIds.length ? showIds : plan.showProductIds;
  let cards = finalShow.map(id => factsById.get(id) ?? byId.get(id)).filter(Boolean)
    .map(p => cardFor(p!, p!.id === productId ? colorId : null));
  // Order step: its own reply; the product card only on the first step and the summary.
  if (orderStep && orderProduct) {
    reply = orderStep.reply;
    const o = orderStep.order;
    cards = o.stage === 'confirming' || (o.stage === 'collecting' && !activeOrder) ? [cardFor(orderProduct, o.colorId ?? null)] : [];
  } else if (activeOrder && orderProduct === null && activeOrder.productId) {
    const p = byId.get(activeOrder.productId) ?? (await freshProducts([activeOrder.productId]))[0];
    if (p) reply = `${reply} ${orderReminder(activeOrder, p, plan.language)}`;
  } else if (activeOrder && orderProduct) {
    reply = `${reply} ${orderReminder(activeOrder, orderProduct, plan.language)}`;
  }
  let images = plan.showImages;
  if (output?.show_image && product && !images.length) {
    const c = colorId ? product.colors.find(x => x.id === colorId) : null;
    images = [c?.image ?? product.mainImage].filter(Boolean) as string[];
  }

  // Memory
  const asked = output?.asked;
  const validAsked = asked && ['choose_candidate', 'confirm_product', 'offer_color', 'offer_alternatives', 'offer_order', 'ask_product'].includes(asked.type)
    ? {
      type: asked.type as NonNullable<ConversationState['lastQuestion']>['type'],
      productId: asked.product_id && factsById.has(asked.product_id) ? asked.product_id : productId,
      colorId: asked.color_id ?? null,
      candidateIds: (asked.candidate_ids ?? []).filter(id => factsById.has(id)),
    } : null;
  const planForState: Plan = { ...plan, lastQuestion: validAsked?.type === 'choose_candidate' && !validAsked.candidateIds?.length ? plan.lastQuestion : (validAsked ?? plan.lastQuestion), showProductIds: finalShow };
  const newState = nextState(state, planForState, activeSignals, { productId, colorId, quantity: output?.quantity ?? null });
  if (orderStep) {
    newState.order = orderStep.order;
    newState.lastQuestion = null;            // "ey" now answers the order question, handled by the order flow
    if (orderProduct) newState.currentProductId = orderProduct.id;
  }

  // Learning: words it did not know become suggestions for an admin (never during an order step,
  // never from a message containing contact details).
  if (!orderTurn && !activeOrder && redactText(text) === text && (input.source ?? 'lab') !== 'eval') {
    const suggestions = suggestionsFromTurn({ text, catalog, localSignals: signals, plan, understanding: understanding.result, accepted: understanding.accepted });
    if (suggestions.length) { await recordSuggestions(suggestions, text, understanding.accepted ? 'ai' : 'local'); tools.push('vocabulary.suggest'); }
  }

  const tokens = log.reduce((t, c) => ({ input: t.input + c.inputTokens, output: t.output + c.outputTokens, total: t.total + c.inputTokens + c.outputTokens }), { input: 0, output: 0, total: 0 });
  const costMicros = estimateCostMicros({ inputTokens: tokens.input, outputTokens: tokens.output, totalTokens: tokens.total }, settings.pricing);
  const color = product && colorId ? product.colors.find(c => c.id === colorId) ?? null : null;

  return {
    reply,
    cards,
    images,
    state: newState,
    diagnostics: {
      mode,
      intent: orderStep ? `order:${orderStep.order.stage ?? 'cancelled'}` : output?.intent ?? plan.intent,
      order: orderStep || activeOrder ? { stage: (orderStep?.order ?? activeOrder)?.stage ?? null, missing: orderStep?.missing ?? [], action: orderStep?.action ?? 'none',
        result: orderResult ? (orderResult.ok ? { ok: true, kind: orderResult.kind, ref: orderResult.ref } : { ok: false, error: orderResult.error }) : null, mode: settings.orders.mode } : null,
      understanding,
      replyDecision,
      deliveryDelaysMs: deliveryDelays(reply, settings),
      signals: { intents: activeSignals.intents, colors: activeSignals.colors, quantity: activeSignals.quantity, governorate: activeSignals.governorate, language: activeSignals.language, categoryHints: activeSignals.categoryHints, references: activeSignals.references },
      productId, colorId, colorName: color?.name ?? null,
      candidates: (vision?.candidates.length ? vision.candidates.map(c => ({ productId: c.productId, title: byId.get(c.productId)?.title ?? c.productId, confidence: c.confidence }))
        : plan.candidates.map(p => ({ productId: p.id, title: p.title }))),
      recognition,
      verified: {
        price: product?.price ?? null, originalPrice: product?.originalPrice ?? null, available: product ? product.purchasable : null,
        colorStatus: plan.color?.status ?? null, stock: product?.stock ?? null, unlimitedStock: product?.unlimitedStock ?? null, quote: plan.quote,
      },
      tools,
      context: { recentMessages: recent.length, summary, olderMessages: older.map(m => m.text.slice(0, 120)), factsProductIds: factsProducts.map(p => p.id) },
      planNotes: plan.notes,
      draftReply: plan.draftReply,
      replySource,
      fallbackReason,
      validationProblems,
      calls: log,
      apiRequests: log.filter(c => c.status !== 'skipped' && c.status !== 'limited').length,
      tokens,
      estimatedCostUsd: costMicros / 1e6,
      latencyMs: Date.now() - started,
      errors,
    },
  };
}

export { formatPrice };
