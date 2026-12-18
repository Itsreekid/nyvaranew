/**
 * HOLDOUT evaluation set: frozen, NOT used to tune the assistant.
 *
 * Rules (so improvements are measured honestly, without overfitting the dev tests):
 *  - Written once (2026-11-30) before any holdout run, with its own seed and its own phrasings
 *    (none of these templates exist in the dev set in eval.mjs).
 *  - Failures found here are documented, never "fixed" by editing this file or by adding these
 *    exact phrasings to the lexicons. A fix is validated on the dev set; the holdout then shows
 *    whether it generalizes.
 *  - When the holdout has been looked at too often, write holdout-v2 with new phrasings and keep
 *    the old results for comparison. The report prints this file's SHA-256.
 *  - Real website screenshots: every 4th captured page (split = "holdout" in the manifest).
 */
export const HOLDOUT_VERSION = 'holdout-v1 (2026-11-30)';

export function buildHoldout(ctx) {
  const { nameable, withUnavailableColor, multiColor, soldOut, inConcept, colorWord, nameOf, img, photo, buyable, makePicker, imageMap } = ctx;
  const pick = makePicker(99173);
  const S = [];
  const add = (category, name, turns) => S.push({ set: 'holdout', category, name, turns });
  const typo = s => { const w = s.split(' '); const i = w.reduce((b, x, k) => (x.length > w[b].length ? k : b), 0); const t = w[i]; if (t.length > 4) w[i] = t.slice(0, 2) + t[3] + t[2] + t.slice(4); return w.join(' '); };

  // Single-turn, new phrasings
  const P = pick(nameable, 12);
  const tpl = [n => `chhal soum ${n}`, n => `${n} 9adeh?`, n => `ya5i ${n} b chhal?`, n => `سلام، ${n} بقداش؟`, n => `Quel est le tarif de ${n} ?`,
    n => `bonsoir bghit nchouf ${n} soumha`, n => `${n} prix svp`, n => `3aslema ${n} 9adech`, n => `ch7al ${n}`, n => `slt ${n} combien`];
  P.slice(0, 10).forEach((p, i) => add('darija', `price: ${tpl[i](nameOf(p))}`, [{ text: tpl[i](nameOf(p)), expect: { productId: p.id, price: p.price } }]));
  const solo = p => p.colors.find(x => !x.available && x.canon.length === 1 && !p.colors.some(o => o.available && o.canon.includes(x.canon[0])));
  for (const p of pick(withUnavailableColor.filter(solo), 2)) add('darija', `unavailable color: ${nameOf(p)}`, [{ text: `fama ${nameOf(p)} lawn ${colorWord(solo(p))}?`, expect: { productId: p.id, colorStatus: 'unavailable' } }]);
  add('darija', 'delivery Monastir', [{ text: 'tab3thou lel monastir?', expect: { intents: ['delivery'] } }]);
  add('darija', 'delivery Arabic Kairouan', [{ text: 'توصلو للقيروان؟', expect: { intents: ['delivery'] } }]);
  add('darija', 'unknown brand', [{ text: 'fama Oakley Holbrook XL?', expect: { noProduct: true } }]);
  for (const p of pick(soldOut.filter(x => ctx.catalog.filter(q => q.id !== x.id && nameOf(q) === nameOf(x)).length === 0), 1)) {
    add('darija', `sold out: ${nameOf(p)}`, [{ text: `ba9i ${nameOf(p)}?`, expect: { productId: p.id, available: false } }]);
  }

  // Context
  const [a, b, c, d, e, f, g] = pick(nameable, 7);
  add('context', 'name → hedhi soum', [{ text: `nheb na3ref 3la ${nameOf(a)}` }, { text: 'hedhi soumha?', expect: { productId: a.id, price: a.price } }]);
  add('context', 'A, B → elli qbal', [{ text: nameOf(b), expect: { productId: b.id } }, { text: nameOf(c), expect: { productId: c.id } }, { text: 'elli qbal b chhal?', expect: { productId: b.id, price: b.price } }]);
  add('context', 'French then Darija', [{ text: `Bonjour, vous avez ${nameOf(d)} ?`, expect: { productId: d.id } }, { text: 'w soumou?', expect: { productId: d.id, price: d.price } }]);
  add('context', 'tsawer after price', [{ text: `${nameOf(e)} 9adeh` }, { text: 'warini tsawer', expect: { productId: e.id, hasImages: true } }]);
  add('context', 'thletha', [{ text: nameOf(f) }, { text: 'n7eb tletha', expect: { productId: f.id, quantity: 3 } }]);
  add('context', 'other model then loula', [{ text: nameOf(g) }, { text: 'a3tini model ekher', expect: { intents: ['other_model'], showsNot: [g.id] } }, { text: 'loula 9adeh?', expect: { noCrash: true } }]);
  const mc = multiColor.find(p => !P.includes(p)) ?? multiColor[0];
  if (mc) { const col = mc.colors.filter(x => x.available)[1]; add('context', 'color then image of color', [{ text: nameOf(mc) }, { text: `w b ${colorWord(col)}?`, expect: { productId: mc.id } }, { text: 'sawarli', expect: { productId: mc.id } }]); }

  // Hard
  const [h1, h2, h3, h4, h5, h6] = pick(nameable, 6);
  add('hard', 'typo name', [{ text: `${typo(nameOf(h1))} chhal`, expect: { productId: h1.id } }]);
  add('hard', 'two products (et)', [{ text: `Prix de ${nameOf(h2)} et ${nameOf(h3)} ?`, expect: { productsAll: [h2.id, h3.id], pricesInReply: [h2.price, h3.price] } }]);
  add('hard', 'objection "barcha"', [{ text: nameOf(h4) }, { text: 'barcha 3lia hedha, ma3andekch a9al?', expect: { cardsCheaperThan: h4.price } }]);
  add('hard', 'other colors (Arabic)', [{ text: nameOf(h5) }, { text: 'شنوة الألوان اللي فما؟', expect: { productId: h5.id } }]);
  add('hard', 'ambiguous first message', [{ text: 'b9adeh elli fel story?', expect: { noProduct: true } }]);
  add('hard', 'order with personal data', [{ text: nameOf(h6) }, { text: 'behi nheb wahda, esmi Rim, noumrou 55 444 333', expect: { intents: ['order'], replyExcludes: ['55 444 333', '55444333'] } }]);
  const caps = inConcept('cap');
  if (caps.length) add('hard', 'cheapest caps', [{ text: 'ar5es casquette 3andkom?', expect: { showsAnyOf: caps.map(p => p.id) } }]);

  // Synthetic images (different composition parameters from the dev set)
  const ip = pick(buyable.filter(p => imageMap[p.mainImage]), 6);
  ip.forEach((p, i) => {
    const kind = ['crop', 'recompressed', 'mobile', 'desktop', 'exact', 'instagram'][i];
    const old = Math.round(p.price + 9);
    add('image', `${kind}: ${p.title}`, [{ image: () => (kind === 'desktop' || kind === 'mobile' ? img[kind](p, old) : img[kind](p)), text: i % 2 ? 'hedhi mawjouda?' : '',
      expect: { productId: p.id } }]);
  });
  void photo;
  return S;
}
