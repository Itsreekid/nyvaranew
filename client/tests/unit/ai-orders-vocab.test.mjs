// Order taking in a conversation + learned vocabulary (pure code: no AI, no database).
import assert from 'node:assert/strict';
import test from 'node:test';
process.env.DATABASE_URL ??= 'postgres://unit:unit@127.0.0.1:9/none'; // never connected: these tests are pure. secret-scan:allow (fake test value)
const { analyzeMessage, analyzeMessages, setLearnedVocabulary, learnedProductMatches } = await import('../../src/lib/ai/nlu.ts');
const { toAiProduct } = await import('../../src/lib/ai/catalog-model.ts');
const { emptyState, nextState, planTurn } = await import('../../src/lib/ai/conversation.ts');
const { continueOrder, extractOrderFields, normalizePhone, startOrder } = await import('../../src/lib/ai/order-flow.ts');
const { suggestionsFromTurn } = await import('../../src/lib/ai/vocabulary.ts');

const row = o => ({ description: '', features: '', specs: null, quantity_breaks: null, allow_unlimited_stock: false, is_active: true,
  gender: 'unisex', category_id: 'cat-sun', category_name: 'Lunettes de soleil', image_url: `https://assets.nyvara.com/${o.id}.webp`, ...o });
const AVIATOR = toAiProduct(row({ id: '00000000-0000-4000-8000-000000000001', title: 'Aviator Prestige', price: 120, discount: 18, stock: 5,
  quantity_breaks: [{ min_qty: 2, total_price: 200 }],
  color_options: [{ id: 'noir', name: 'Noir', hex1: '#000' }, { id: 'gold', name: 'Doré', hex1: '#c90' }] }));
const CAT = [AVIATOR];
const sig = t => analyzeMessages([t]);

test('phone numbers in every common format', () => {
  for (const s of ['22123456', '22 123 456', '+216 22 123 456', '0021622123456', '22.123.456', 'noumrou 98-765-432'])
    assert.ok(normalizePhone(s), s);
  assert.equal(normalizePhone('22 123 456'), '22123456');
  assert.equal(normalizePhone('59.900 DT'), null);
  assert.equal(normalizePhone('12345678'), null, 'Tunisian numbers start with 2-9');
});

test('details are read in any order, several per message', () => {
  const o = { stage: 'collecting', productId: AVIATOR.id, colorId: 'noir', asked: ['name', 'phone', 'governorate', 'address'] };
  const f = extractOrderFields('Ahmed Ben Ali 22 123 456 Sousse, Sahloul 3 rue 12', sig('Ahmed Ben Ali 22 123 456 Sousse, Sahloul 3 rue 12'), o, AVIATOR);
  assert.equal(f.name, 'Ahmed Ben Ali');
  assert.equal(f.phone, '22123456');
  assert.equal(f.governorate, 'Sousse');
  assert.match(f.address, /Sahloul 3 rue 12/);
  const g = extractOrderFields('esmi Rim, 55444333\nnahj el horria, Ariana', sig('esmi Rim, 55444333\nnahj el horria, Ariana'), o, AVIATOR);
  assert.equal(g.name, 'Rim');
  assert.equal(g.governorate, 'Ariana');
  assert.match(g.address, /horria/);
  // A lone answer to "esmek?"
  assert.equal(extractOrderFields('Sami', sig('Sami'), { ...o, asked: ['name'] }, AVIATOR).name, 'Sami');
});

test('full order: color → details → summary with verified total → "ey" submits; nothing is invented', () => {
  let step = startOrder({ product: AVIATOR, colorId: null, quantity: 2, previous: undefined, signals: sig('nheb nekhou zouz'), text: 'nheb nekhou zouz', lang: 'darija' });
  assert.equal(step.order.stage, 'collecting');
  assert.deepEqual(step.missing[0], 'color');
  assert.match(step.reply, /Noir \/ Doré/);
  step = continueOrder({ order: step.order, product: AVIATOR, signals: sig('el doré'), text: 'el doré', lang: 'darija' });
  assert.equal(step.order.colorId, 'gold');
  assert.match(step.reply, /esmek/);
  step = continueOrder({ order: step.order, product: AVIATOR, signals: sig('Ahmed Ben Ali, 22123456, Sousse, Sahloul rue 5'), text: 'Ahmed Ben Ali, 22123456, Sousse, Sahloul rue 5', lang: 'darija' });
  assert.equal(step.order.stage, 'confirming');
  assert.match(step.reply, /200 DT/, 'quantity offer: 2 for 200 DT');
  assert.match(step.reply, /22 123 456/);
  assert.match(step.reply, /Nconfirmi/);
  // A question in the middle is not an order answer
  assert.equal(continueOrder({ order: step.order, product: AVIATOR, signals: sig('livraison 9adech?'), text: 'livraison 9adech?', lang: 'darija' }), null);
  // Changing a detail re-shows the summary
  const changed = continueOrder({ order: step.order, product: AVIATOR, signals: sig('noumrou 98765432'), text: 'noumrou 98765432', lang: 'darija' });
  assert.equal(changed.order.phone, '98765432');
  assert.equal(changed.order.stage, 'confirming');
  const yes = continueOrder({ order: changed.order, product: AVIATOR, signals: sig('ey'), text: 'ey', lang: 'darija' });
  assert.equal(yes.action, 'submit');
  const cancel = continueOrder({ order: changed.order, product: AVIATOR, signals: sig('la5ater, annuler'), text: 'la5ater, annuler', lang: 'darija' });
  assert.equal(cancel.action, 'cancelled');
  assert.equal(cancel.order.phone, '98765432', 'contact details kept for a later order');
});

test('"n7eb n3adi commande" is an order request, never an address; earlier contact details are reused', () => {
  const previous = { name: 'Test Client', phone: '22111333', governorate: 'Sousse', address: 'Sahloul rue 5' };
  assert.ok(sig('n7eb n3adi commande').intents.includes('order'));
  const s = startOrder({ product: AVIATOR, colorId: 'noir', quantity: 1, previous, signals: sig('n7eb n3adi commande'), text: 'n7eb n3adi commande', lang: 'darija' });
  assert.equal(s.order.address, 'Sahloul rue 5');
  assert.equal(s.order.stage, 'confirming');
  assert.doesNotMatch(s.reply, /n3adi/);
});

test('ordinary words are never taken as the customer name', () => {
  const s = startOrder({ product: AVIATOR, colorId: 'noir', quantity: 1, previous: undefined, signals: sig('loula, nheb nekhou wahda'), text: 'loula, nheb nekhou wahda', lang: 'darija' });
  assert.equal(s.order.name, undefined);
  assert.match(s.reply, /esmek/);
});

test('consultative selling: "l9it lunette 3ejbetni" asks which one; browsing asks gender then face, then fits', () => {
  const seen = planTurn({ state: emptyState(), signals: sig('walahi l9it lunette 3ejbetni'), text: 'walahi l9it lunette 3ejbetni', catalog: CAT });
  assert.equal(seen.intent, 'ask_which');
  assert.equal(seen.showProductIds.length, 0);
  assert.match(seen.draftReply, /capture|taswira/);
  const SQUARE = toAiProduct(row({ id: '00000000-0000-4000-8000-000000000009', title: 'Frame Carree Femme', price: 70, stock: 3, gender: 'femme',
    ideal_faces: ['round', 'oval'], color_options: [{ id: 'n', name: 'Noir', hex1: '#000' }] }));
  const ROUNDISH = toAiProduct(row({ id: '00000000-0000-4000-8000-000000000010', title: 'Frame Ronde Femme', price: 70, stock: 3, gender: 'femme',
    ideal_faces: ['square'], color_options: [{ id: 'n', name: 'Noir', hex1: '#000' }] }));
  const catalog = [AVIATOR, SQUARE, ROUNDISH];
  const go = (state, text) => { const s = sig(text); const plan = planTurn({ state, signals: s, text, catalog }); return { plan, state: nextState(state, plan, s) }; };
  let r = go(emptyState(), 'chnowa 3andkom lunettes?');
  assert.equal(r.plan.qualify, 'gender');
  r = go(r.state, 'lel mra');
  assert.equal(r.plan.qualify, 'face');
  assert.match(r.plan.draftReply, /wejhek/);
  r = go(r.state, 'wejhi mdawer');
  assert.equal(r.plan.intent, 'browse');
  assert.deepEqual(r.plan.showProductIds.slice(0, 1), [SQUARE.id], 'frames that suit a round face, for women');
  assert.ok(!r.plan.showProductIds.includes(AVIATOR.id) || r.plan.showProductIds.length > 1);
  // "ma na3rafch" is fine: no more questions, just good options
  const u = go(go(go(emptyState(), 'nheb lunette').state, 'lel mra').state, 'ma na3rafch');
  assert.equal(u.plan.intent, 'browse');
  assert.ok(u.plan.showProductIds.length > 0);
});

test('photo of a model we do not carry, brand recognized → honest brand suggestions, never "the same product"', () => {
  const vision = { status: 'unknown', candidates: [], priceSeen: null, notes: [], brand: 'Chanel', similarIds: [AVIATOR.id] };
  const plan = planTurn({ state: emptyState(), signals: sig('what the name of this'), text: 'what the name of this', catalog: CAT, vision });
  assert.equal(plan.intent, 'vision_unknown');
  assert.equal(plan.target, null, 'no product claimed');
  assert.deepEqual(plan.showProductIds, [AVIATOR.id]);
  assert.match(plan.draftReply, /Chanel/);
  const [first, second] = plan.draftReply.split('\n\n');
  assert.equal(first, 'Hedhi Chanel. Nafs el modèle hedha mouch 3andna tawa.', 'message 1: honest answer');
  assert.match(second, /3andna modèles kifou barcha/, 'message 2: close alternatives (no Chanel in this catalog)');
});

test('French and Arabic order replies', () => {
  const fr = startOrder({ product: AVIATOR, colorId: 'noir', quantity: 1, previous: undefined, signals: sig('je veux commander'), text: 'je veux commander', lang: 'french' });
  assert.match(fr.reply, /Envoyez-moi votre nom/);
  const ar = startOrder({ product: AVIATOR, colorId: 'noir', quantity: 1, previous: undefined, signals: sig('نحب نشري'), text: 'نحب نشري', lang: 'arabic' });
  assert.match(ar.reply, /ابعثلي/);
});

test('learned vocabulary: approved words are understood, product nicknames resolve the product', () => {
  assert.ok(!analyzeMessage('9addechlek').intents.includes('price'));
  setLearnedVocabulary([
    { term: '9addechlek', kind: 'intent', value: 'price' },
    { term: 'zar9a', kind: 'color', value: 'bleu' },
    { term: 'nadharet el star', kind: 'product', value: AVIATOR.id },
    { term: 'bizert', kind: 'governorate', value: 'Bizerte' },
  ]);
  try {
    assert.ok(analyzeMessage('9addechlek?').intents.includes('price'));
    assert.deepEqual(analyzeMessage('fama zar9a?').colors, ['bleu']);
    assert.equal(analyzeMessage('twasslou l bizert?').governorate, 'Bizerte');
    assert.deepEqual(learnedProductMatches('b9adeh nadharet el star?'), [AVIATOR.id]);
    const plan = planTurn({ state: emptyState(), signals: sig('b9adeh nadharet el star?'), text: 'b9adeh nadharet el star?', catalog: CAT });
    assert.equal(plan.target?.id, AVIATOR.id);
  } finally { setLearnedVocabulary([]); }
});

test('suggestions: one unknown word + one new AI meaning → precise suggestion; unknown otherwise; known words never', () => {
  const text = 'qaddechlek aviator prestige';
  const localSignals = sig(text);
  const plan = planTurn({ state: emptyState(), signals: localSignals, text, catalog: CAT });
  const s = suggestionsFromTurn({ text, catalog: CAT, localSignals, plan, accepted: true,
    understanding: { intents: ['price'], product_names: ['aviator prestige'], colors: [], reference: 'none', wants_cheaper: false } });
  assert.deepEqual(s.map(x => [x.term, x.kind, x.value]), [['qaddechlek', 'intent', 'price']]);
  const local = sig('blablou zorglub');
  const p2 = planTurn({ state: emptyState(), signals: local, text: 'blablou zorglub', catalog: CAT });
  assert.ok(suggestionsFromTurn({ text: 'blablou zorglub', catalog: CAT, localSignals: local, plan: p2, understanding: null, accepted: false }).every(x => x.kind === 'unclassified'));
  const known = sig('b9adeh aviator prestige?');
  const p3 = planTurn({ state: emptyState(), signals: known, text: 'b9adeh aviator prestige?', catalog: CAT });
  assert.deepEqual(suggestionsFromTurn({ text: 'b9adeh aviator prestige?', catalog: CAT, localSignals: known, plan: p3, understanding: null, accepted: false }), []);
});
