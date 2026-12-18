// AI engine unit tests: Darija/French/Arabic understanding, memory, product resolution,
// verified drafts and output validation. Pure code with no AI and no database.
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeMessage, analyzeMessages, canonicalColors } from '../../src/lib/ai/nlu.ts';
import { toAiProduct, quoteFor } from '../../src/lib/ai/catalog-model.ts';
import { emptyState, nextState, planTurn } from '../../src/lib/ai/conversation.ts';
import { validateModelOutput } from '../../src/lib/ai/prompt.ts';

const row = (o) => ({ description: '', features: '', specs: null, quantity_breaks: null, allow_unlimited_stock: false, is_active: true,
  gender: 'unisex', category_id: 'cat-sun', category_name: 'Lunettes de soleil', image_url: `https://assets.nyvara.com/${o.id}.webp`, ...o });
const AVIATOR = toAiProduct(row({ id: '00000000-0000-4000-8000-000000000001', title: 'Aviator Prestige', price: 120, discount: 18, stock: 5,
  quantity_breaks: [{ min_qty: 2, total_price: 200 }],
  color_options: [{ id: 'noir', name: 'Noir', hex1: '#000', image_url: 'https://assets.nyvara.com/a-noir.webp' },
    { id: 'marron', name: 'Marron Écaille', hex1: '#630', image_url: 'https://assets.nyvara.com/a-marron.webp', isAvailable: false },
    { id: 'gold', name: 'Doré', hex1: '#c90', image_url: 'https://assets.nyvara.com/a-gold.webp' }] }));
const CAT_EYE = toAiProduct(row({ id: '00000000-0000-4000-8000-000000000002', title: 'Cat Eye Bella', price: 79, discount: null, stock: 3,
  color_options: [{ id: 'rose', name: 'Rose', hex1: '#f9c' }, { id: 'noir', name: 'Noir', hex1: '#000' }] }));
const SOLD = toAiProduct(row({ id: '00000000-0000-4000-8000-000000000003', title: 'Clubmaster Vintage', price: 95, discount: null, stock: 0, color_options: [] }));
const WATCH = toAiProduct(row({ id: '00000000-0000-4000-8000-000000000004', title: 'Montre Chrono Steel', price: 150, discount: 10, stock: 2,
  category_id: 'cat-watch', category_name: 'Montres', color_options: [{ id: 'argent', name: 'Argent', hex1: '#ccc' }] }));
const CATALOG = [AVIATOR, CAT_EYE, SOLD, WATCH];

const turn = (state, text, vision = null) => {
  const signals = analyzeMessages([text]);
  const plan = planTurn({ state, signals, text, catalog: CATALOG, vision });
  return { plan, state: nextState(state, plan, signals) };
};

test('understands the owner phrases (Latin Darija, Arabic, French, mixed)', () => {
  const cases = [
    ['Slm bellehi soum?', ['greeting', 'price']], ['B9adeh hedhi?', ['price']], ['Fama menha noire?', ['availability']],
    ['Ey', ['yes']], ['Le', ['no']], ['Nheb hedhi', ['order']], ['Ab3athli taswira', ['image']],
    ['Warini modèle e5er', ['other_model']], ['Nheb ne5ou zouz', ['order']], ['Livraison l Ariana?', ['delivery']],
    ['بقداش هاذي؟', ['price']], ['فما منها كحلة؟', ['availability']], ['Est-ce que la noire est disponible ?', ['availability']],
    ['ghali barcha', ['price_objection']], ['win weslet commande mte3i', ['order_status']], ['nheb nehki m3a 7ad', ['human']],
  ];
  for (const [text, intents] of cases) {
    const s = analyzeMessage(text);
    for (const i of intents) assert.ok(s.intents.includes(i), `${text} → ${s.intents}`);
  }
  assert.equal(analyzeMessage('Nheb ne5ou zouz').quantity, 2);
  assert.equal(analyzeMessage('x3 svp').quantity, 3);
  assert.equal(analyzeMessage('Livraison l Ariana?').governorate, 'Ariana');
  assert.equal(analyzeMessage('nab3ath l sfax').governorate, 'Sfax');
  assert.equal(analyzeMessage('توصيل لصفاقس؟').governorate, 'Sfax');
  assert.deepEqual(analyzeMessage('Fama menha marron?').colors, ['marron']);
  assert.deepEqual(analyzeMessage('فما منها كحلة؟').colors, ['noir']);
  assert.ok(!analyzeMessage('La livraison ?').intents.includes('no'), 'French article is not "no"');
  assert.deepEqual(canonicalColors('Transparent et Noir').sort(), ['noir', 'transparent']);
});

test('contextual follow-ups resolve the current product (memory)', () => {
  let s = emptyState();
  ({ state: s } = turn(s, 'aviator prestige b9adeh?'));
  assert.equal(s.currentProductId, AVIATOR.id);
  const noir = turn(s, 'Fama menha noire?');
  assert.equal(noir.plan.target.id, AVIATOR.id);
  assert.equal(noir.plan.color.status, 'available');
  assert.match(noir.plan.draftReply, /Noir/);
  const marron = turn(s, 'Fama menha marron?');
  assert.equal(marron.plan.color.status, 'unavailable');
  assert.match(marron.plan.draftReply, /ma3adech mawjoud/);
  assert.doesNotMatch(marron.plan.draftReply, /\b[0-9]+ (pièces|pcs|restant)/, 'never a per-color quantity');
  const price = turn(s, 'W soum?');
  assert.match(price.plan.draftReply, /98 DT/, 'checkout price, not final_price');
  const two = turn(s, 'Nheb ne5ou zouz');
  assert.equal(two.plan.quote.total, 200);
  assert.match(two.plan.draftReply, /200 DT/);
});

test('"Ey" answers the assistant’s last question; "loula" picks the first candidate', () => {
  let s = emptyState();
  ({ state: s } = turn(s, 'aviator prestige fama marron?'));
  assert.equal(s.lastQuestion.type, 'offer_color');
  const yes = turn(s, 'Ey');
  assert.equal(yes.plan.target.id, AVIATOR.id);
  assert.equal(yes.plan.color.chosen.id, s.lastQuestion.colorId);

  s = { ...emptyState(), lastQuestion: { type: 'choose_candidate', candidateIds: [CAT_EYE.id, AVIATOR.id] } };
  assert.equal(turn(s, 'loula').plan.target.id, CAT_EYE.id);
  assert.equal(turn(s, '2').plan.target.id, AVIATOR.id);
});

test('sold-out products are never offered as available; alternatives are in stock', () => {
  const r = turn(emptyState(), 'Clubmaster vintage mawjoud?');
  assert.equal(r.plan.target.id, SOLD.id);
  assert.match(r.plan.draftReply, /ma3adech mawjoud/);
  assert.ok(r.plan.alternatives.length > 0);
  assert.ok(r.plan.alternatives.every(p => p.purchasable));
});

test('"Warini modèle e5er" shows other available products, dynamic categories work', () => {
  let s = emptyState();
  ({ state: s } = turn(s, 'Aviator Prestige'));
  const other = turn(s, 'Warini modèle e5er');
  assert.equal(other.plan.intent, 'other_model');
  assert.ok(!other.plan.showProductIds.includes(AVIATOR.id));
  // Browsing: one discovery question first (for whom?), then recommendations that fit.
  const watches = turn(emptyState(), '3andkom montres?');
  assert.equal(watches.plan.intent, 'qualify');
  assert.equal(watches.plan.showProductIds.length, 0, 'no random products before knowing the customer');
  assert.match(watches.plan.draftReply, /rajel wala lel mra/);
  const forHim = turn(watches.state, 'lel rajel');
  assert.ok(forHim.plan.showProductIds.includes(WATCH.id), JSON.stringify(forHim.plan.showProductIds));
  assert.equal(forHim.state.preferences.gender, 'homme');
});

test('delivery answer uses the checkout rule only (free, no invented delay)', () => {
  const r = turn(emptyState(), 'Livraison l Ariana?');
  assert.match(r.plan.draftReply, /Ariana/);
  assert.match(r.plan.draftReply, /gratuite/);
  assert.doesNotMatch(r.plan.draftReply, /\d+\s?(h|jours|heures)/);
});

test('vision: confident match drives the reply; outdated screenshot price is flagged; unknown → no fabricated match', () => {
  const confident = turn(emptyState(), '', { status: 'confident', candidates: [{ productId: AVIATOR.id, colorId: 'gold', confidence: 0.95, evidence: [] }], priceSeen: 89, notes: [] });
  assert.equal(confident.plan.target.id, AVIATOR.id);
  assert.match(confident.plan.draftReply, /98 DT/);
  assert.match(confident.plan.draftReply, /9dim/);
  const unknown = turn(emptyState(), 'b9adeh?', { status: 'unknown', candidates: [], priceSeen: null, notes: [] });
  assert.equal(unknown.plan.target, null);
  assert.match(unknown.plan.draftReply, /Ma l9ito/);
  const amb = turn(emptyState(), '', { status: 'ambiguous', candidates: [
    { productId: AVIATOR.id, colorId: null, confidence: 0.7, evidence: [] }, { productId: CAT_EYE.id, colorId: null, confidence: 0.65, evidence: [] }], priceSeen: null, notes: [] });
  assert.equal(amb.plan.lastQuestion.type, 'choose_candidate');
  assert.equal(amb.plan.showProductIds.length, 2);
});

test('greeting is not repeated after the first turn', () => {
  let s = emptyState();
  const first = turn(s, 'slm, aviator prestige b9adeh?');
  assert.match(first.plan.draftReply, /^Ahla bik/);
  s = first.state;
  assert.doesNotMatch(turn(s, 'slm fama noir?').plan.draftReply, /Ahla bik/);
});

test('model output validation blocks invented facts', () => {
  const { plan } = turn(emptyState(), 'aviator prestige b9adeh?');
  const products = [AVIATOR, CAT_EYE];
  const ok = validateModelOutput({ reply: 'Aviator Prestige b 98 DT (bdal 120 DT) 😎', intent: 'price', product_id: AVIATOR.id, color_id: null, show_product_ids: [AVIATOR.id], show_image: false, asked: null }, products, plan);
  assert.equal(ok.ok, true, ok.problems.join());
  for (const [reply, why] of [
    ['Soumha 89 DT', 'unverified price'], ['Livraison 48h', 'delivery delay'], ['Garantie 2 ans', 'warranty'],
    ['Chouf https://nyvara.net/shop/x', 'URL'], ['Kallemna 27131431', 'phone'],
  ]) {
    assert.equal(validateModelOutput({ reply, intent: 'price', product_id: null, color_id: null, show_product_ids: [], show_image: false, asked: null }, products, plan).ok, false, why);
  }
  assert.equal(validateModelOutput({ reply: 'ok', product_id: 'invented-id', show_product_ids: [] }, products, plan).ok, false);
  assert.equal(validateModelOutput({ reply: 'ok', product_id: AVIATOR.id, color_id: 'violet', show_product_ids: [] }, products, plan).ok, false);
});

test('several products in one message are answered together, then "loula" picks from them', () => {
  const r = turn(emptyState(), 'b9adeh aviator prestige w cat eye bella?');
  assert.equal(r.plan.intent, 'multi_product');
  assert.deepEqual(r.plan.multi.map(p => p.id), [AVIATOR.id, CAT_EYE.id]);
  assert.match(r.plan.draftReply, /98 DT/);
  assert.match(r.plan.draftReply, /79 DT/);
  assert.equal(r.state.currentProductId, null);
  assert.equal(turn(r.state, 'loula').plan.target.id, AVIATOR.id);
  // A follow-up without a name is ambiguous… unless a color narrows it (only Cat Eye has pink).
  assert.equal(turn(r.state, 'w soum?').plan.intent, 'clarify');
  assert.equal(turn(r.state, 'fama rose?').plan.target.id, CAT_EYE.id);
});

test('cheaper requests, other colors of the same product, spelling variants', () => {
  let s = emptyState();
  ({ state: s } = turn(s, 'aviator prestige'));
  const cheaper = turn(s, 'fama ar5es?');
  assert.equal(cheaper.plan.intent, 'cheaper');
  assert.ok(cheaper.plan.alternatives.length && cheaper.plan.alternatives.every(p => p.price < AVIATOR.price && p.purchasable));
  const colors = turn(s, 'fama couleur o5ra?');
  assert.equal(colors.plan.intent, 'availability');
  assert.equal(colors.plan.target.id, AVIATOR.id);
  assert.match(colors.plan.draftReply, /Noir w Doré/);
  assert.doesNotMatch(colors.plan.draftReply, /Marron/, 'unavailable color not offered');
  for (const text of ['b9adech', 'bkadeh', 'soumha', 'chhal']) assert.ok(analyzeMessage(text).intents.includes('price'), text);
  for (const text of ['mwjoud?', 'fema?']) assert.ok(analyzeMessage(text).intents.includes('availability'), text);
  assert.ok(analyzeMessage('3andkom haja arkhes?').intents.includes('cheaper'));
});

test('replies follow the customer language (Arabic script, French) and do not repeat the product name', () => {
  const ar = turn(emptyState(), 'بقداش aviator prestige؟');
  assert.match(ar.plan.draftReply, /[؀-ۿ]/, 'Arabic-script reply');
  assert.match(ar.plan.draftReply, /98 DT/);
  const fr = turn(emptyState(), 'Bonjour, quel est le prix de aviator prestige ?');
  assert.match(fr.plan.draftReply, /98 DT/);
  assert.match(fr.plan.draftReply, /est à|Prix/);
  let s = emptyState();
  ({ state: s } = turn(s, 'aviator prestige b9adeh?'));
  const again = turn(s, 'w soum?');
  assert.doesNotMatch(again.plan.draftReply, /Aviator Prestige/, 'no repeated full name');
  assert.match(again.plan.draftReply, /98 DT/);
  assert.equal(turn(s, 'ok').state.language, 'darija');
});

test('validator: unverified colors, discounts and stock claims are blocked', () => {
  const { plan } = turn(emptyState(), 'cat eye bella b9adeh?');
  const products = [CAT_EYE];
  const v = reply => validateModelOutput({ reply, intent: 'price', product_id: CAT_EYE.id, color_id: null, show_product_ids: [], show_image: false, asked: null }, products, plan);
  assert.equal(v('Cat Eye Bella b 79 DT, fama Rose w Noir').ok, true);
  assert.equal(v('Cat Eye Bella b 79 DT, fama zar9a').ok, false, 'blue is not offered');
  // Arabizi digits are letters, not prices: natural Darija replies must pass.
  assert.equal(v('Soumha 79DT, 3andna Rose w Noir, n7adherlek el commande?').ok, true, v('Soumha 79DT, 3andna Rose w Noir, n7adherlek el commande?').problems.join());
  assert.equal(v('Soumha 9 DT').ok, false, 'a real wrong price is still caught');
  assert.equal(v('Cat Eye Bella b 79 DT, promo -20%').ok, false, 'no discount on this product');
  const sold = turn(emptyState(), 'clubmaster vintage b9adeh?').plan;
  const vs = validateModelOutput({ reply: 'Ey, Clubmaster Vintage mawjoud', product_id: SOLD.id, show_product_ids: [] }, [SOLD], { ...sold, alternatives: [] });
  assert.equal(vs.ok, false, 'sold-out product presented as available');
});

test('quote uses the checkout formula exactly', () => {
  assert.deepEqual(quoteFor(AVIATOR, 1), { quantity: 1, unitPrice: 98, total: 98, breakApplied: false });
  assert.deepEqual(quoteFor(AVIATOR, 2), { quantity: 2, unitPrice: 100, total: 200, breakApplied: true });
  assert.equal(quoteFor(WATCH, 1).total, 135);
});
