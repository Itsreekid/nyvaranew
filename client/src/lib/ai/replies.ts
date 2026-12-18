/**
 * Verified draft replies: what local intelligence sends (mode "local", quota exhausted,
 * provider down), and the factual base the AI rewrites in hybrid/enhanced modes.
 *
 * Every number, color and availability comes from the plan (database facts).
 * Tone: a friendly Tunisian salesperson. Short, direct, varied phrasing, no repeated
 * greeting, at most one emoji (usually none), a question only when it moves the sale on.
 * Three registers: Darija in Latin letters, Darija in Arabic script, French.
 */
import { CHECKOUT_DELIVERY_FEE } from '../pricing';
import { formatPrice, type AiProduct } from './catalog-model';
import type { Plan, ReplyLanguage, VisionOutcome } from './conversation';
import { normalizeText, type Signals } from './nlu';

export interface DraftContext {
  greet: boolean;
  vision: VisionOutcome | null;
  signals: Signals;
  sameProduct?: boolean;   // the product is already the topic → no need to repeat its name
  variant?: number;        // rotates equivalent phrasings so replies do not sound scripted
}

type Variants = { d: string[]; f: string[]; a: string[] };

const dt = (n: number) => `${formatPrice(n)} DT`;

/** "A, B w C" / "A, B et C" / "A، B و C" */
function joinList(items: string[], lang: ReplyLanguage): string {
  const clean = items.map(s => s.trim()).filter(Boolean);
  if (clean.length <= 1) return clean[0] ?? '';
  const and = lang === 'french' ? ' et ' : lang === 'arabic' ? ' و ' : ' w ';
  return `${clean.slice(0, -1).join(', ')}${and}${clean.at(-1)}`;
}

export function draftReply(plan: Plan, ctx: DraftContext): string {
  const lang = plan.language;
  const v = ctx.variant ?? 0;
  const pick = (x: Variants) => { const arr = lang === 'french' ? x.f : lang === 'arabic' ? x.a : x.d; return arr[v % arr.length]; };
  const say = (d: string | string[], f: string | string[], a: string | string[]) =>
    pick({ d: ([] as string[]).concat(d), f: ([] as string[]).concat(f), a: ([] as string[]).concat(a) });

  const t = plan.target;
  const parts: string[] = [];
  if (ctx.greet) parts.push(say(['Ahla bik!', 'Aslema!'], 'Bonjour !', 'أهلا بيك!'));

  const priceOf = (p: AiProduct) => p.originalPrice
    ? say(`${dt(p.price)} (9bal ${dt(p.originalPrice)})`, `${dt(p.price)} au lieu de ${dt(p.originalPrice)}`, `${dt(p.price)} (عوض ${dt(p.originalPrice)})`)
    : dt(p.price);
  const outdated = ctx.vision?.priceSeen && t && Math.abs(ctx.vision.priceSeen - t.price) >= 0.5;
  const outdatedNote = () => say('(El soum elli fel capture ynajem ykoun 9dim.)', '(Le prix de la capture peut être ancien.)', '(السوم اللي في التصويرة ينجم يكون قديم.)');
  const colorsOf = (list: { name: string }[]) => joinList(list.map(c => c.name).filter(n => n.trim()), lang);
  const askOrder = say(['Ken t7eb, n7adherlek el commande.', 'T7eb n7adherhoulek?'], 'Je vous prépare la commande ?', 'تحب نحضرهولك؟');

  switch (plan.intent) {
    case 'human':
      parts.push(say('Behi, wa7ed mel équipe NYVARA bech yjawbek 9rib.', "D'accord, un membre de l'équipe NYVARA va vous répondre.", 'باهي، واحد من فريق NYVARA باش يجاوبك قريب.'));
      break;
    case 'order_status':
      parts.push(say('Wa7ed mel équipe bech ythabet fel commande mte3ek w yjawbek.', "Un membre de l'équipe va vérifier votre commande et vous répondre.", 'واحد من الفريق باش يثبت في الكوموند متاعك و يجاوبك.'));
      break;
    case 'thanks':
      parts.push(say(['Bel ferha!', '3la rasi! Ken t7eb haja o5ra, ana hna.'], ['Avec plaisir !', 'Avec plaisir, je reste disponible.'], ['بالفرحة!', 'على راسي! كان تحب حاجة أخرى أنا هنا.']));
      break;
    case 'greeting':
      if (!ctx.greet) parts.push(say(['Ahla bik!', 'Aslema!'], 'Bonjour !', 'أهلا بيك!'));
      parts.push(say(['Chnowa t7eb tchouf?', 'Kifech najem n3awnek?'], 'Que puis-je faire pour vous ?', 'شنوة تحب تشوف؟'));
      break;
    case 'delivery': {
      const free = CHECKOUT_DELIVERY_FEE === 0;
      const g = plan.governorate;
      parts.push(say(
        `Ey, nwasslou${g ? ` l ${g}` : ' l ga3 el wileyet'}${free ? ' w el livraison gratuite' : ''}. Tkhalles ki tousel el commande.`,
        `Oui, nous livrons${g ? ` à ${g}` : ' partout en Tunisie'}${free ? ', livraison gratuite' : ''}. Paiement à la livraison.`,
        `إيه، نوصلو${g ? ` لـ${g}` : ' لكل الولايات'}${free ? ' و التوصيل بلاش' : ''}. تخلص كي توصلك الكوموند.`));
      break;
    }
    case 'payment':
      parts.push(say('Tkhalles cash ki tousel el commande.', 'Le paiement se fait à la livraison, en espèces.', 'الخلاص كاش كي توصلك الكوموند.'));
      break;
    case 'multi_product': {
      const lines = plan.multi.map(p => p.purchasable
        ? `${p.title}: ${priceOf(p)}`
        : say(`${p.title}: kemel tawa`, `${p.title} : épuisé pour le moment`, `${p.title}: ما عادش موجود توا`));
      parts.push(`${lines.join(' · ')}.`);
      parts.push(say('Anehou y3ajbek akther?', 'Lequel vous plaît le plus ?', 'أنهو يعجبك أكثر؟'));
      break;
    }
    case 'vision_ambiguous':
    case 'clarify':
      if (plan.candidates.length) {
        const list = plan.candidates.map((c, i) => `${i + 1}) ${c.title}`).join(' · ');
        parts.push(say(`Tqassed anehou fihom? ${list}`, `Vous parlez duquel ? ${list}`, `تقصد أنهو فيهم؟ ${list}`));
      } else {
        parts.push(say('Anehou el modèle? Ab3athli taswira wala esmou w nchoufhoulek.', 'Quel modèle exactement ? Une photo ou le nom me suffit.', 'أنهو الموديل؟ ابعثلي تصويرة ولا الإسم و نشوفهولك.'));
      }
      break;
    case 'vision_confirm':
      if (t) {
        parts.push(say(`Tqassed ${t.title}?`, `C'est bien ${t.title} ?`, `تقصد ${t.title}؟`));
        parts.push(t.purchasable
          ? say(`Soumou tawa ${priceOf(t)}.`, `Prix actuel : ${priceOf(t)}.`, `سومو توا ${priceOf(t)}.`)
          : say('Ama kemel tawa lel asef.', "Il n'est plus disponible pour le moment.", 'أما ما عادش موجود توا للأسف.'));
        if (outdated) parts.push(outdatedNote());
      }
      break;
    case 'vision_unknown':
      if (plan.alternatives.length) {
        // Two messages: the honest answer, then close alternatives so the customer is not lost.
        const b = ctx.vision?.brand;
        const sameBrand = !!b && plan.alternatives.some(p => normalizeText(p.title).replace(/ /g, '').includes(normalizeText(b).replace(/ /g, '')));
        parts.push(b
          ? say(`Hedhi ${b}. Nafs el modèle hedha mouch 3andna tawa.`,
            `C'est un modèle ${b}. Nous n'avons pas exactement celui-ci pour le moment.`,
            `هذي ${b}. نفس الموديل هذا موش عندنا توا.`)
          : say('Nafs el modèle hedha mouch 3andna tawa.', "Nous n'avons pas exactement ce modèle pour le moment.", 'نفس الموديل هذا موش عندنا توا.'));
        parts.push(PARAGRAPH);
        parts.push(sameBrand
          ? say(`Ama 3andna ${b} o5rin mawjoudin, chouf ken y3ajbek 7aja:`, `Mais nous avons d'autres ${b} disponibles, regardez si l'un vous plaît :`, `أما عندنا ${b} أخرين موجودين، شوف كان يعجبك حاجة:`)
          : say('Ama 3andna modèles kifou barcha w mawjoudin, chouf ken y3ajbek 7aja:', 'Mais nous avons des modèles très proches, disponibles :', 'أما عندنا موديلات كيفو برشا و موجودين، شوف كان يعجبك حاجة:'));
        break;
      }
      parts.push(say("Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.",
        "Je ne le trouve pas dans notre catalogue. Envoyez-moi une autre capture ou le nom du modèle.",
        'ما لقيتوش في الكاتالوغ متاعنا. ابعثلي تصويرة أخرى ولا اسم الموديل.'));
      break;
    case 'not_found':
      parts.push(say("Ma l9itech el modèle hedha 3andna. Ab3athli taswira wala capture w nchoufhoulek.",
        "Je ne trouve pas ce modèle chez nous. Envoyez-moi une photo ou une capture, je vérifie.",
        'ما لقيتش الموديل هذا عندنا. ابعثلي تصويرة ولا كابتير و نشوفهولك.'));
      break;
    case 'ask_which':
      parts.push(say(
        ['Mzyan! Ab3athli taswira wala capture mte3ha (men el site wala Instagram), wala esmha, w nchoufhalek tawa.',
          'Behi! Chnowa el lunette elli 3ejbetek? Ab3athli capture wala esmha w n3awnek.'],
        'Avec plaisir ! Envoyez-moi une capture ou une photo du modèle, ou son nom, et je vous dis tout.',
        'مزيان! ابعثلي تصويرة ولا كابتير متاعها، ولا الإسم متاعها، و نشوفهالك.'));
      break;
    case 'qualify':
      if (plan.qualify === 'gender') {
        parts.push(say(
          ['Bech nwarik elli yli9 bik: lel rajel wala lel mra?', 'Bech nekhtarlek a7sen 7aja: lel rajel wala lel mra?'],
          'Pour vous proposer les bons modèles : c’est pour homme ou pour femme ?',
          'باش نوريك اللي يليق بيك: للراجل ولا للمرا؟'));
      } else {
        parts.push(say(
          'W wejhek kifech, mdawer, twil wala mrabba3? Ken ma t3rafch, mouch mochkla.',
          'Et votre visage est plutôt rond, ovale ou carré ? Si vous ne savez pas, aucun souci.',
          'و وجهك كيفاش، مدور، طويل ولا مربع؟ كان ما تعرفش موش مشكل.'));
      }
      break;
    case 'other_model':
    case 'browse':
      if (plan.intent === 'browse' && plan.alternatives.length && (plan.prefUpdates.gender || plan.prefUpdates.face)) {
        parts.push(say('Behi, hedhom elli yli9ou bik w mawjoudin. Anehou y3ajbek?', 'Très bien, voici ceux qui vous iront bien, disponibles :', 'باهي، هاذوما اللي يليقو بيك و موجودين. أنهو يعجبك؟'));
        break;
      }
      parts.push(plan.alternatives.length
        ? say(['Chouf hedhom, mawjoudin:', 'Hedhom modèles o5rin mawjoudin:'], 'Voici d’autres modèles disponibles :', 'شوف هاذوما، موجودين:')
        : say('Ma famech modèle o5ra kifou mawjoud tawa.', "Je n'ai pas d'autre modèle similaire disponible pour le moment.", 'ما فماش موديل آخر كيفو موجود توا.'));
      break;
    case 'cheaper':
      parts.push(plan.alternatives.length
        ? say('Hedhom b soum aqal:', 'Voici des modèles moins chers :', 'هاذوما بسوم أقل:')
        : say('Hedha a7sen soum 3andna fel modèles hedhom.', "C'est déjà notre meilleur prix sur ce type de modèle.", 'هذا أحسن سوم عندنا في الموديلات هاذي.'));
      break;
    case 'price_objection':
      parts.push(say('Nefhmek.', 'Je comprends.', 'نفهمك.'));
      if (t && t.quantityBreaks.length) {
        const b = t.quantityBreaks[0];
        parts.push(say(`Fama offre: ${b.min_qty} b ${dt(b.total_price)}.`, `Il y a une offre : ${b.min_qty} pour ${dt(b.total_price)}.`, `فما عرض: ${b.min_qty} بـ ${dt(b.total_price)}.`));
      }
      parts.push(plan.alternatives.length
        ? say('Ama 3andi modèles b soum aqal:', 'Voici des modèles moins chers :', 'أما عندي موديلات بسوم أقل:')
        : say('Hedha a7sen soum 3andna 3lih.', 'C’est notre meilleur prix pour ce modèle.', 'هذا أحسن سوم عندنا عليه.'));
      break;
    default: {
      if (!t) {
        parts.push(say('Anehou el modèle elli y3ajbek? Ab3athli taswira wala esmou.', 'Quel modèle vous intéresse ? Envoyez-moi une photo ou son nom.', 'أنهو الموديل اللي يعجبك؟ ابعثلي تصويرة ولا الإسم.'));
        break;
      }
      const name = ctx.sameProduct ? null : t.title;
      if (!t.purchasable) {
        parts.push(say(`${name ?? 'Hedha'} kemel lel asef, ma3adech mawjoud tawa.`, `${name ?? 'Ce modèle'} n'est plus disponible pour le moment.`, `${name ?? 'هذا'} ما عادش موجود توا للأسف.`));
        if (plan.alternatives.length) parts.push(say('Ama chouf hedhom, kifou w mawjoudin:', 'Voici des modèles similaires disponibles :', 'أما شوف هاذوما، كيفو و موجودين:'));
        break;
      }
      const c = plan.color;
      const namedAvailable = c ? c.available.filter(x => x.name.trim()) : [];
      const listColors = c && plan.intent === 'availability' && c.status === 'none_requested' && namedAvailable.length > 0;
      if (c && c.status === 'available' && c.chosen) {
        parts.push(say(
          [`Ey, ${name ? `${name} mawjoud b` : 'fama'} ${c.chosen.name}.`, `Ey, el ${c.chosen.name} mawjoud${name ? ` fel ${name}` : ''}.`],
          `Oui, ${name ?? 'il'} est disponible en ${c.chosen.name}.`,
          `إيه، ${name ? `${name} موجود بـ` : 'فما'} ${c.chosen.name}.`));
      } else if (c && c.status === 'unavailable' && c.chosen) {
        parts.push(say(`Lel asef, el ${c.chosen.name} ma3adech mawjoud.`, `Désolé, le ${c.chosen.name} n'est plus disponible.`, `للأسف ${c.chosen.name} ما عادش موجود.`));
        if (namedAvailable.length) {
          parts.push(say(`Fama ${colorsOf(c.available)}.`, `Disponible en ${colorsOf(c.available)}.`, `فما ${colorsOf(c.available)}.`));
          parts.push(say(`T7eb el ${namedAvailable[0].name}?`, `Le ${namedAvailable[0].name} vous irait ?`, `تحب ${namedAvailable[0].name}؟`));
        }
      } else if (c && c.status === 'not_offered') {
        parts.push(say(`${name ?? 'Hedha'} ma fihech el couleur hedhi.`, `${name ?? 'Ce modèle'} n'existe pas dans cette couleur.`, `${name ?? 'هذا'} ما فيهوش اللون هذا.`));
        if (namedAvailable.length) parts.push(say(`Mawjoud b ${colorsOf(c.available)}.`, `Couleurs disponibles : ${colorsOf(c.available)}.`, `موجود بـ ${colorsOf(c.available)}.`));
      } else if (listColors) {
        parts.push(namedAvailable.length > 1
          ? say(`${name ? `${name}: ` : ''}fama ${colorsOf(c!.available)}.`, `${name ? `${name} : ` : ''}disponible en ${colorsOf(c!.available)}.`, `${name ? `${name}: ` : ''}فما ${colorsOf(c!.available)}.`)
          : say(`${name ? `${name} ` : ''}mawjoud ken b ${colorsOf(c!.available)}.`, `${name ? `${name} est ` : 'Il est '}disponible uniquement en ${colorsOf(c!.available)}.`, `${name ? `${name} ` : ''}موجود كان بـ ${colorsOf(c!.available)}.`));
      } else if (plan.intent === 'image') {
        parts.push(say(`Hedhi taswira ${name ?? 'mte3ou'}${c?.chosen ? ` b ${c.chosen.name}` : ''}:`, `Voici ${name ?? 'la photo'}${c?.chosen ? ` en ${c.chosen.name}` : ''} :`, `هاي تصويرة ${name ?? 'متاعو'}${c?.chosen ? ` بـ ${c.chosen.name}` : ''}:`));
      } else if (plan.intent === 'specs') {
        const specs = Object.entries(t.specs).slice(0, 4).map(([k, val]) => `${k}: ${val}`).join(' · ');
        parts.push(specs ? `${t.title} — ${specs}` : say('El info hedhi mouch 3andi, el équipe tnajem t2akedhalek.', "Je n'ai pas cette information, l'équipe peut vous la confirmer.", 'المعلومة هذي موش عندي، الفريق ينجم يأكدهالك.'));
      }

      if (plan.intent !== 'specs' && plan.intent !== 'image' && !listColors) {
        const priced = c && (c.status === 'available' || c.status === 'unavailable' || c.status === 'not_offered');
        if (plan.quantity > 1 && plan.quote) {
          parts.push(say(`${plan.quantity} b ${dt(plan.quote.total)}${plan.quote.breakApplied ? ' (b el offre)' : ''}.`,
            `${plan.quantity} pour ${dt(plan.quote.total)}${plan.quote.breakApplied ? ' (prix spécial)' : ''}.`,
            `${plan.quantity} بـ ${dt(plan.quote.total)}${plan.quote.breakApplied ? ' (بالعرض)' : ''}.`));
        } else if (priced) {
          parts.push(say(`Soumou ${priceOf(t)}.`, `Prix : ${priceOf(t)}.`, `سومو ${priceOf(t)}.`));
        } else {
          parts.push(name
            ? say([`${name} b ${priceOf(t)}.`, `${name} soumou ${priceOf(t)}.`], `${name} est à ${priceOf(t)}.`, `${name} سومو ${priceOf(t)}.`)
            : say([`Soumou ${priceOf(t)}.`, `Howa b ${priceOf(t)}.`], `Il est à ${priceOf(t)}.`, `سومو ${priceOf(t)}.`));
        }
        if (outdated) parts.push(outdatedNote());
        const showColors = (plan.intent === 'price' || plan.intent === 'vision_match' || plan.intent === 'product_info')
          && c?.status === 'none_requested' && namedAvailable.length > 1;
        if (showColors) parts.push(say(`Mawjoud b ${colorsOf(c!.available)}.`, `Disponible en ${colorsOf(c!.available)}.`, `موجود بـ ${colorsOf(c!.available)}.`));
      }
      if (plan.intent === 'order') {
        parts.push(say("Behi! Ab3athli esmek, noumrou w l'adresse w n7adherlek el commande.",
          'Parfait ! Envoyez-moi votre nom, numéro de téléphone et adresse pour la commande.',
          'باهي! ابعثلي إسمك، النومرو و العنوان و نحضرلك الكوموند.'));
      } else if (plan.intent === 'vision_match' && !ctx.signals.intents.length) {
        parts.push(askOrder);
      }
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').replace(/ ?¶ ?/g, '\n\n').trim();
}

/** Marks a break between two messages ("we don't have it" / "but here are close ones"). Channels may send them separately. */
const PARAGRAPH = '¶';
