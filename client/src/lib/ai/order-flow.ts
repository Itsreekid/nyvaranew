/**
 * Order taking inside a conversation (pure, no I/O, no AI).
 *
 *   "nheb nekhou hedhi" → color (if several) → name, phone, governorate, address
 *   (any order, one or several per message) → summary with the verified total →
 *   explicit confirmation ("ey", "nconfirmi") → the engine submits it.
 *
 * Customer details stay on the server: these turns are always answered by local
 * intelligence (never rewritten by the AI provider), and texts sent to a provider
 * are redacted (./privacy). The order itself is written by lib/orders/create.ts,
 * the same code as the website checkout (prices, colors, stock lock).
 */
import { CHECKOUT_DELIVERY_FEE } from '../pricing';
import { formatPrice, matchColors, quoteFor, type AiProduct } from './catalog-model';
import type { ReplyLanguage } from './conversation';
import { analyzeMessage, detectGovernorate, isLexiconWord, normalizeText, type Signals } from './nlu';

export type OrderField = 'color' | 'name' | 'phone' | 'governorate' | 'address';
export interface OrderState {
  stage?: 'collecting' | 'confirming' | 'done' | null;
  productId?: string; colorId?: string | null; quantity?: number;
  name?: string; phone?: string; governorate?: string; address?: string;
  asked?: OrderField[];
  ref?: string;           // reference given to the customer after submission
}

export interface OrderStep {
  reply: string;
  order: OrderState;
  action: 'none' | 'submit' | 'cancelled';
  missing: OrderField[];
}

const PHONE_RE = /(?:\+|00)?(?:216)?[\s.-]*([2-9](?:[\s.-]?\d){7})(?![\d])/;
const ADDRESS_WORDS = /\b(rue|avenue|av|cite|cité|hay|nahj|nhej|route|rte|imm|immeuble|residence|résidence|appartement|appart|etage|étage|bloc|lotissement|cartier|quartier|zone|pres|près|9oddem|qoddem|9rib|qrib|ba7dha|bahdha|jemaa|jem3a|poste|lycee|lycée|ecole|école|km|centre|sahloul|menzah|manar|marsa|ennasr|nasr|lac)\b|(?:نهج|شارع|حي|عمارة|عماره|قرب|بحذا|الطريق)/i;
const NAME_INTRO = /(?:\b(?:esmi|ismi|asmi|je m'?appelle|mon nom est|nom\s*:?|name\s*:?)\s+|(?:اسمي|إسمي)\s+)([\p{L}'-]+(?:\s+[\p{L}'-]+){0,2})/iu;
const CONFIRM_RE = /\b(confirm\w*|nconfirm\w*|valid\w*|t2akked|n2akked|akked|ok\s*behi|c'?est bon|sajjel|sajel|ثبت|نأكد|أكد|موافق)\b/i;
const CANCEL_RE = /\b(annul\w*|la5ater|lakhater|ma3adech|maadech|bla\s*bih|mech\s*lazem|cancel|stop)\b|(?:ما عادش|نلغي|بلاش)/i;
const NOT_NAME_WORDS = new Set(normalizeText('ey|eyh|ok|behi|bahi|oui|non|le|la|merci|slm|aslema|bonjour|svp|nheb|nekhou|commande|livraison|soum|chhal|b9adeh|hedhi|hedha|wahda|zouz|tel|numero|noumrou|adresse|esmi|w|et').split(' '));

export const missingFields = (o: OrderState, product: AiProduct | null): OrderField[] => {
  const needsColor = !!product && product.colors.filter(c => c.available).length > 1 && !o.colorId;
  return [...(needsColor ? ['color' as const] : []), ...(['name', 'phone', 'governorate', 'address'] as const).filter(f => !o[f])];
};

export const normalizePhone = (raw: string): string | null => {
  const m = raw.match(PHONE_RE);
  if (!m) return null;
  const digits = m[1].replace(/\D/g, '');
  return digits.length === 8 ? digits : null;
};

const formatPhone = (p: string) => `${p.slice(0, 2)} ${p.slice(2, 5)} ${p.slice(5)}`;

/** Read whatever order details a message contains (several at once is fine). */
export function extractOrderFields(text: string, signals: Signals, o: OrderState, product: AiProduct | null): Partial<OrderState> {
  const out: Partial<OrderState> = {};
  const phone = normalizePhone(text);
  if (phone) out.phone = phone;
  const named = text.match(NAME_INTRO);
  if (named) out.name = named[1].trim();

  if (product) {
    const avail = product.colors.filter(c => c.available);
    const matched = signals.colors.length ? matchColors(product, signals.colors).filter(c => c.available) : [];
    const byName = avail.filter(c => normalizeText(c.name) && normalizeText(text).includes(normalizeText(c.name)));
    const pick = byName[0] ?? matched[0];
    if (pick) out.colorId = pick.id;
    else if (avail.length === 1 && !o.colorId) out.colorId = avail[0].id;
    // "loula"/"1" right after the color question
    if (!pick && o.asked?.[0] === 'color' && signals.references.ordinal && avail[signals.references.ordinal - 1]) out.colorId = avail[signals.references.ordinal - 1].id;
  }
  if (signals.quantity && signals.quantity >= 1 && signals.quantity <= 10) out.quantity = signals.quantity;

  // Segments: split on commas/new lines and around the phone number.
  let rest = text.replace(NAME_INTRO, ' , ');
  if (phone) rest = rest.replace(PHONE_RE, ' , ');
  const segments = rest.split(/[,\n;|]+|\s-\s|\s\/\s/).map(s => s.trim()).filter(s => normalizeText(s).length > 0);
  const addressParts: string[] = [];
  for (const seg of segments) {
    const norm = normalizeText(seg);
    const words = norm.split(' ');
    const gov = detectGovernorate(seg);
    if (gov && !out.governorate) out.governorate = gov;
    const onlyGovernorate = gov && words.length <= 2 && !ADDRESS_WORDS.test(seg);
    const letters = /^[\p{L}\s'-]+$/u.test(seg);
    const looksLikeName = letters && words.length >= 1 && words.length <= 3 && !ADDRESS_WORDS.test(seg) && !gov
      && !words.some(w => NOT_NAME_WORDS.has(w) || isLexiconWord(w)) && !signals.colors.length;
    if (onlyGovernorate) continue;
    // A question ("livraison 9adech?", "fama noir?") is never an order detail.
    const segIntents = analyzeMessage(seg).intents.filter(i => !['greeting', 'thanks', 'yes', 'no', 'order'].includes(i));
    if (/[?؟]\s*$/.test(seg) || segIntents.length) continue;
    // A bare name is read only when we asked for it or it comes with a phone number ("Rim, 22 123 456").
    if (!out.name && !o.name && looksLikeName && (o.asked?.includes('name') || phone)) { out.name = seg; continue; }
    // An address needs a street word or a number, unless we just asked for the address ("Sahloul, 9oddem el jem3a").
    const addressy = ADDRESS_WORDS.test(seg) || /\d/.test(norm) || (o.asked?.includes('address') && words.length >= 2 && !looksLikeName && !words.every(w => isLexiconWord(w)))
      || (gov && words.length > 2);
    if (addressy && !words.every(w => NOT_NAME_WORDS.has(w))) addressParts.push(seg);
  }
  if (addressParts.length) out.address = addressParts.join(', ').slice(0, 300);
  // A lone answer to "esmek?" that the rules above did not classify.
  if (!out.name && !o.name && o.asked?.[0] === 'name' && !phone && segments.length === 1 && /^[\p{L}\s'-]{2,40}$/u.test(segments[0]) && !detectGovernorate(segments[0])) {
    out.name = segments[0];
    if (out.address === segments[0]) delete out.address;
  }
  if (out.name) out.name = out.name.replace(/\s+/g, ' ').slice(0, 80);
  return out;
}

// ── Replies (verified facts only) ─────────────────────────────────────────────
function say(lang: ReplyLanguage, d: string, f: string, a: string) { return lang === 'french' ? f : lang === 'arabic' ? a : d; }

function askFor(missing: OrderField[], product: AiProduct, lang: ReplyLanguage): string {
  if (missing[0] === 'color') {
    const colors = product.colors.filter(c => c.available).map(c => c.name.trim()).filter(Boolean).join(' / ');
    return say(lang, `Anehou el loun elli t7eb: ${colors}?`, `Quelle couleur souhaitez-vous : ${colors} ?`, `أنهو اللون اللي تحب: ${colors}؟`);
  }
  const labels: Record<Exclude<OrderField, 'color'>, [string, string, string]> = {
    name: ['esmek', 'votre nom', 'إسمك'], phone: ['noumrou el téléphone', 'votre numéro de téléphone', 'نومرو التليفون'],
    governorate: ['el wileya', 'votre gouvernorat', 'الولاية'], address: ["l'adresse", 'votre adresse', 'العنوان'],
  };
  const list = missing.filter((f): f is Exclude<OrderField, 'color'> => f !== 'color').map(f => labels[f][lang === 'french' ? 1 : lang === 'arabic' ? 2 : 0]);
  const joined = list.length > 1 ? `${list.slice(0, -1).join(', ')} ${say(lang, 'w', 'et', 'و')} ${list.at(-1)}` : list[0];
  return say(lang, `Ab3athli ${joined}.`, `Envoyez-moi ${joined}.`, `ابعثلي ${joined}.`);
}

export function orderSummary(o: OrderState, product: AiProduct, lang: ReplyLanguage): string {
  const qty = o.quantity ?? 1;
  const q = quoteFor(product, qty);
  const color = o.colorId ? product.colors.find(c => c.id === o.colorId)?.name : null;
  const delivery = CHECKOUT_DELIVERY_FEE === 0
    ? say(lang, 'livraison gratuite', 'livraison gratuite', 'التوصيل بلاش')
    : `${say(lang, 'livraison', 'livraison', 'التوصيل')} ${formatPrice(CHECKOUT_DELIVERY_FEE)} DT`;
  const total = q.total + CHECKOUT_DELIVERY_FEE;
  return [
    say(lang, 'Hedha el récap:', 'Récapitulatif :', 'هذا الملخص:'),
    `${product.title}${color ? ` (${color})` : ''} × ${qty} = ${formatPrice(total)} DT (${delivery}, ${say(lang, 'tkhalles ki tousel', 'paiement à la livraison', 'تخلص كي توصل')}).`,
    `${o.name} · ${formatPhone(o.phone!)} · ${o.governorate}, ${o.address}.`,
    say(lang, 'Nconfirmi el commande?', 'Je confirme la commande ?', 'نأكد الكوموند؟'),
  ].join(' ');
}

/** Start taking an order for `product` (the customer said "nheb nekhou", "ey" to "n7adherlek?"…). */
export function startOrder(input: { product: AiProduct; colorId: string | null; quantity: number; previous: OrderState | undefined;
  signals: Signals; text: string; lang: ReplyLanguage }): OrderStep {
  const { product, lang } = input;
  // Contact details already given earlier in the conversation are kept.
  const prev = input.previous ?? {};
  const colorOk = input.colorId && product.colors.some(c => c.id === input.colorId && c.available) ? input.colorId : null;
  let order: OrderState = { stage: 'collecting', productId: product.id, colorId: colorOk, quantity: input.quantity || 1,
    name: prev.name, phone: prev.phone, governorate: prev.governorate, address: prev.address };
  order = { ...order, ...dropUndefined(extractOrderFields(input.text, input.signals, order, product)) };
  return advance(order, product, lang, true);
}

/** A message while an order is being taken. Returns null when the message is about something else. */
export function continueOrder(input: { order: OrderState; product: AiProduct; signals: Signals; text: string; lang: ReplyLanguage }): OrderStep | null {
  const { order, product, signals, text, lang } = input;
  if (CANCEL_RE.test(text)) {
    return { reply: say(lang, 'Behi, ma sajjaltech el commande. Ken t7eb haja o5ra, ana hna.', "D'accord, je n'enregistre pas la commande.", 'باهي، ما سجلتش الكوموند.'),
      order: { name: order.name, phone: order.phone, governorate: order.governorate, address: order.address, stage: null }, action: 'cancelled', missing: [] };
  }
  const found = dropUndefined(extractOrderFields(text, signals, order, product));
  const changed = Object.keys(found).length > 0;
  if (order.stage === 'confirming' && !changed) {
    if (signals.intents.includes('yes') || CONFIRM_RE.test(text) || signals.intents.includes('order')) {
      return { reply: '', order: { ...order, stage: 'done' }, action: 'submit', missing: [] };
    }
    if (signals.intents.includes('no')) {
      return { reply: say(lang, 'Chnowa t7eb tbaddel? (el loun, el 9adr, esm, noumrou wala l\'adresse)', 'Que souhaitez-vous modifier ?', 'شنوة تحب تبدل؟'),
        order: { ...order, stage: 'confirming' }, action: 'none', missing: [] };
    }
  }
  if (!changed) return null; // another question ("livraison 9adech?") → normal answer + reminder
  return advance({ ...order, ...found }, product, lang, false);
}

function advance(order: OrderState, product: AiProduct, lang: ReplyLanguage, starting: boolean): OrderStep {
  const missing = missingFields(order, product);
  if (missing.length) {
    const intro = starting ? say(lang, `Mrigel, n7adherlek ${product.title}.`, `Parfait, je prépare votre commande : ${product.title}.`, `مريقل، نحضرلك ${product.title}.`) : say(lang, 'Behi.', 'Merci.', 'باهي.');
    // Color first (it changes nothing else), then every contact detail in one question.
    const asking: OrderField[] = missing[0] === 'color' ? ['color'] : missing;
    return { reply: `${intro} ${askFor(asking, product, lang)}`, order: { ...order, stage: 'collecting', asked: asking }, action: 'none', missing };
  }
  return { reply: orderSummary(order, product, lang), order: { ...order, stage: 'confirming', asked: [] }, action: 'none', missing: [] };
}

/** One line reminding what is still needed, appended when the customer asked something else mid-order. */
export function orderReminder(order: OrderState, product: AiProduct, lang: ReplyLanguage): string {
  const missing = missingFields(order, product);
  if (order.stage === 'confirming' || !missing.length) return say(lang, '(Nconfirmi el commande?)', '(Je confirme la commande ?)', '(نأكد الكوموند؟)');
  return `(${say(lang, 'Bech nkammlou el commande', 'Pour finaliser la commande', 'باش نكملو الكوموند')}: ${askFor(missing[0] === 'color' ? ['color'] : missing, product, lang).replace(/\.$/, '')})`;
}

export function submittedReply(result: { ok: true; ref: string } | { ok: false; error: string }, lang: ReplyLanguage): string {
  if (result.ok) {
    return say(lang,
      `Mrigel, talabtek tsajlet (réf. ${result.ref}). Wa7ed mel équipe bech ykallmek bech y2akked el commande w el livraison.`,
      `C'est noté, votre commande est enregistrée (réf. ${result.ref}). Un membre de l'équipe vous appellera pour la confirmer.`,
      `مريقل، طلبك تسجل (réf. ${result.ref}). واحد من الفريق باش يكلمك باش يأكد الكوموند.`);
  }
  return say(lang, `Lel asef, ma najamtech nsajjel el commande: ${result.error}`, `Désolé, la commande n'a pas pu être enregistrée : ${result.error}`, `للأسف ما نجمتش نسجل الكوموند: ${result.error}`);
}

const dropUndefined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Partial<T>;
