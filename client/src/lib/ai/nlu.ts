/**
 * Deterministic understanding of Tunisian Darija (Latin "arabizi" with digits,
 * Arabic script), French and mixed messages. It has no AI and no I/O, so it is
 * free, instant and unit-tested.
 * It extracts signals (intents, colors, quantity, governorate, references) that
 * drive product resolution. The AI model only phrases the reply from verified facts.
 */
import { CHECKOUT_GOVERNORATES } from '../governorates';

export type Intent =
  | 'greeting' | 'thanks' | 'price' | 'price_objection' | 'cheaper' | 'availability' | 'image' | 'other_model'
  | 'delivery' | 'order' | 'order_status' | 'human' | 'specs' | 'yes' | 'no' | 'payment' | 'seen_product';

export interface Signals {
  raw: string;
  normalized: string;
  tokens: string[];
  intents: Intent[];
  colors: string[];              // canonical color keys
  quantity: number | null;
  governorate: string | null;    // value from CHECKOUT_GOVERNORATES
  references: { thisOne: boolean; another: boolean; first: boolean; previous: boolean; ordinal: number | null };
  categoryHints: string[];       // concept keys: sunglasses, eyeglasses, watch, cap, wallet, bag, bracelet…
  script: 'latin' | 'arabic' | 'mixed' | 'none';
  language: 'darija' | 'french' | 'arabic' | 'mixed' | 'unknown';
  shortReply: boolean;           // 1–3 tokens (e.g. "Ey", "Le", "ok")
  maxPrice: number | null;
  gender: 'homme' | 'femme' | 'any' | null;   // "lel rajel", "lel mra", "pour femme"
  face: 'round' | 'oval' | 'square' | 'heart' | 'unknown' | null; // "wejhi mdawer", "ma na3rafch"
  asksColors: boolean;           // "fama couleur o5ra?", "chnowa les couleurs?" (colors of the current product)
}

// ── Normalization ──────────────────────────────────────────────────────────
const ARABIC_RE = /[؀-ۿ]/;
const ARABIC_DIACRITICS = /[ً-ٰٟـ]/g;

/** Arabizi digits inside words: 3→a (ع), 7→h (ح), 9→q (ق), 5→kh (خ), 2→a (ء), 8→gh (غ). */
function arabiziToLatin(word: string): string {
  // Only real arabizi words ("b9adeh", "e5er", "7ad", "m3a"), never "x2", "48h", "100dt", "2pcs".
  if (!/[a-z][235789][a-z]|^[235789][a-z]{2,}|[a-z]{2,}[235789]$/.test(word)) return word;
  return word.replace(/3/g, 'a').replace(/7/g, 'h').replace(/9/g, 'q').replace(/5/g, 'kh').replace(/2/g, 'a').replace(/8/g, 'gh');
}

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')       // é → e
    .replace(ARABIC_DIACRITICS, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[’'`]/g, ' ')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map(arabiziToLatin)
    .join(' ');
}

export const tokenize = (text: string) => normalizeText(text).split(' ').filter(Boolean);

/** Collapse repeated letters and common spelling variants for fuzzy matching (e.g. "behiii" → "behi"). */
const squash = (token: string) => token.replace(/(.)\1+/g, '$1');

// ── Lexicons (all entries already in normalized form) ──────────────────────
// Entries are normalized like user text, so the lexicon may be written naturally (é, ة, أ, digits).
const L = (s: string) => s.split('|').map(entry => normalizeText(entry)).filter(Boolean);
const PHRASES: Record<Intent, string[]> = {
  greeting: L('slm|salam|salem|aslema|asslema|aslama|ahla|ahlan|marhba|bonjour|bjr|bonsoir|bsr|salut|slt|hello|hi|hey|coucou|cc|سلام|عسلامه|اهلا|مرحبا|صباح الخير|مساء الخير|السلام عليكم'),
  thanks: L('merci|mrc|mercii|chokran|choukran|chukran|shukran|yaatik saha|yaatik essaha|saha|barak allah|barakallah|thanks|thank you|شكرا|يعطيك الصحه|بارك الله'),
  price: L('soum|souma|soumha|soumou|soumhom|soumhoum|som|saar|sar|bqadeh|bqadech|bqade|bqadesh|bqadh|qadeh|qadech|qadesh|qadch|qadah|bqadah|bqadch|bkadeh|bkadech|kadeh|kadech|chhal|chhel|cheh|prix|prixx|combien|cb|cmb|tarif|price|cost|بقداش|قداش|قداه|بقداه|قداه|بقداه|بكداش|السوم|سوم|سومها|سومو|السعر|سعر|بكم|الثمن|ثمن|قديش|soum final|akher soum|dernier prix'),
  price_objection: L('ghali|ghalia|ghaliya|ghalya|cher|chere|trop cher|ghla|ghlat|ghalet|expensive|nakes chwaya|naqes|na9es|غالي|غاليه|غالية|نقص شويه'),
  cheaper: L('arkhes|arkhess|rkhis|rkhissa|rakhis|moins cher|moins chere|pas cher|pas chere|aqal soum|soum aqal|bsoum aqal|prix moins|cheaper|bon prix|budget|ارخص|أرخص|رخيص|سوم اقل'),
  availability: L('fama|famma|fema|femma|fmma|famech|famma menha|mawjoud|mawjouda|mawjod|mawjoda|mwjoud|mwjouda|mawjoudin|mawjoudine|mawjouden|dispo|disponible|disponibl|disponibles|en stock|stock|available|existe|fammech|فما|فمه|موجود|موجوده|متوفر|متوفره'),
  image: L('taswira|tsawer|tsawir|tswira|swira|tasswira|sora|swar|photo|photos|foto|image|images|pic|pics|picture|warini|wareeni|nchouf|nchoufha|nchoufou|ab3athli taswira|abaathli taswira|صوره|تصويره|تصاور|صور|وريني|نشوف'),
  other_model: L('ekher|ekhor|okhra|ukhra|akhra|ekhrin|okhrin|akhrin|lokhra|lokhrin|autre|autres|modele ekher|model ekher|ghirha|ghiro|ghirou|ghir hedhi|another|other|آخر|اخر|اخرى|أخرى|غيرها|غيره|موديل اخر'),
  delivery: L('livraison|livrison|livraisn|livraizon|livrer|livrez|livree|tawsil|tawssil|twasel|twassel|twasslou|twaslou|twasslo|twassloula|touslou|toussel|tousslou|tousel|tawslou|yousel|youssel|youslou|ywasslou|delivery|expedition|tewsel|tebaathou|tabaathou|ليفريزون|توصيل|التوصيل|توصلو|يوصل|توصلوا|تبعثو'),
  order: L('commande|commander|commandi|naadi commande|naaddi commande|nadi commande|naadi el commande|ncommandi|cmd|nheb nakhou|nheb nekhou|nheb nekhdha|nekhou|nakhou|nakhthou|nekhdhou|nekhdha|nechri|nechriha|nechrih|acheter|achat|ncommandi|ncomandi|ncommendi|nkoumandi|nkomandi|reserver|order|nheb nechri|نشري|نحب نشري|نطلب|كوموند|نكوموندي|نحب ناخو'),
  order_status: L('win weslet|win wselt|weslet|wselt|wsolt|commande mteai|el commande mteai|suivi|tracking|track|ma wsoltech|mazelt ma wsoltech|mazelt ma weslet|وين وصلت|وصلت|ما وصلتش'),
  human: L('nehki maa|nheb nehki|nkalem|nkallem|insen|humain|responsable|conseiller|agent|appelez moi|kallemni|kalmouni|nkalmek|نحكي مع|نكلم|كلموني'),
  specs: L('matiere|matiere|uv|uv400|polarise|polarisee|polarized|taille|size|mesure|dimension|garantie|qualite|original|origine|verre|verres|metal|plastique|cuir|etanche|waterproof|batterie|خامه|ضمان|مقاس|نوعيه'),
  yes: L('ey|eyh|eyy|eyey|ih|iih|ii|oui|ouii|ouais|wi|ok|okay|okey|dacc|daccord|d accord|wakhyar|behi|bahi|mriguel|yes|yep|yeah|naam|aywa|eya|يه|اي|ايه|ايوه|باهي|نعم|واه|ok behi'),
  no: L('le|lee|la|lala|non|nn|no|nope|mech|mouch hedhi|le mouch|لا|لالا|موش'),
  // The customer saw / found a product they like (on the page, a story, a friend…): ask WHICH one.
  seen_product: L('lqit|lqitt|lgit|l9it|laqit|chouft|choft|chefet|chfet|raayt|raït|3ejbetni|3jebetni|3ajbetni|3jebni|3ejebni|3ajebni|y3ajbni|3ejbouni|3ajbouni|tla3etli|j ai vu|j ai trouve|vu un|vu une|me plait|ca me plait|fel story|fel page|fel instagram|fel facebook|عجبتني|عجبني|لقيت|شفت|راني شفت'),
  payment: L('paiement|payer|khlas|nkhalas|carte|card|virement|edinar|d17|كاش|خلاص|نخلص|cash'),
};

/** Canonical colors → normalized synonyms (Latin + Arabic). */
const COLOR_LEXICON: Record<string, string[]> = {
  noir: L('noir|noire|noirs|black|khel|khal|kahla|kahl|akhal|akhel|kahel|aswed|aswad|سوده|اكحل|كحله|كحل|اسود|سوداء'),
  blanc: L('blanc|blanche|white|abyedh|abyadh|byedh|bidha|bidhe|ابيض|بيضه|بيضاء|بيض'),
  marron: L('marron|brun|brune|brown|choco|chocolat|qahwi|kahwi|bni|bonni|cafe|بني|قهوي|شوكولا'),
  beige: L('beige|camel|nude|sable|بيج'),
  dore: L('dore|doree|gold|golden|dhahbi|dahbi|or|ذهبي|دوري'),
  argent: L('argent|argente|argentee|silver|fodhi|fedhi|fidhi|فضي|سيلفر'),
  gris: L('gris|grise|grey|gray|rmedi|rmadi|رمادي'),
  bleu: L('bleu|bleue|blue|azreq|zraq|zarqa|marine|navy|ازرق|زرقاء|زرقه'),
  vert: L('vert|verte|green|akhdhar|khadhra|khdhra|kaki|khaki|اخضر|خضراء|خضره'),
  rouge: L('rouge|red|ahmer|ahmar|hamra|bordeaux|احمر|حمراء|حمره'),
  rose: L('rose|pink|rouz|وردي|روز'),
  jaune: L('jaune|yellow|asfar|safra|اصفر|صفراء'),
  violet: L('violet|violette|mauve|purple|lilas|بنفسجي|موف'),
  orange: L('orange|bortoqali|برتقالي|اورونج'),
  transparent: L('transparent|transparente|cristal|crystal|clair|claire|شفاف'),
  ecaille: L('ecaille|leopard|tortoise|havane|tigre|tigré|نمر|نمري'),
  multicolore: L('multicolore|multi|colore|degrade|ملون'),
};

/** Category concepts. They match dynamic category names in the DB by root, never a fixed catalog. */
export const CATEGORY_CONCEPTS: Record<string, { words: string[]; roots: string[] }> = {
  sunglasses: { words: L('lunette|lunettes|solaire|solaires|nadhara|nadharat|ndhader|nadhader|sunglasses|glasses|نظاره|نظارات|منظار|نضاضر|نظاظر'), roots: L('lunet|solair|sunglass|نظار') },
  eyeglasses: { words: L('optique|vue|correction|نظارات طبيه'), roots: L('optiq|vue') },
  watch: { words: L('montre|montres|mongela|mongala|mangela|monguela|watch|watches|saa|ساعه|منقاله|مونتر'), roots: L('montr|watch|ساع') },
  cap: { words: L('casquette|casquettes|kaskita|cap|caps|chapeau|hat|كاسكات|كاسكيت|قبعه'), roots: L('casquet|cap|chapeau|كاسك') },
  wallet: { words: L('portefeuille|portefeuilles|porte feuille|porte-feuille|wallet|bortfay|portfeuille|محفظه|جزدان|بورتفاي'), roots: L('portefeuil|porte feuil|wallet|محفظ') },
  clipon: { words: L('applique|clip|clip on|clipon|surlunette'), roots: L('appliqu|clip') },
  bag: { words: L('sac|sacs|bag|cartable|shnita|chanta|شنطه|ساك'), roots: L('sac|bag') },
  bracelet: { words: L('bracelet|bracelets|سوار|براسلي'), roots: L('bracelet') },
  belt: { words: L('ceinture|ceintures|belt|حزام|سنتورة'), roots: L('ceintur|belt') },
  jewelry: { words: L('bijou|bijoux|collier|bague|boucle|خاتم|عقد'), roots: L('bijou|collier|bague') },
};

const QUANTITY_WORDS: Record<string, number> = {
  wahda: 1, wahed: 1, wa7da: 1, une: 1, un: 1, one: 1, وحده: 1, واحد: 1,
  zouz: 2, zoz: 2, zouuz: 2, jouj: 2, deux: 2, two: 2, thnin: 2, زوز: 2, اثنين: 2,
  tletha: 3, thletha: 3, tlatha: 3, trois: 3, three: 3, ثلاثه: 3,
  arbaa: 4, quatre: 4, four: 4, اربعه: 4,
  khamsa: 5, cinq: 5, five: 5, خمسه: 5,
};

const ORDINALS: Record<string, number> = {
  loula: 1, lowla: 1, lowel: 1, loul: 1, premier: 1, premiere: 1, first: 1, اللوله: 1, الاولى: 1, الاول: 1,
  thenya: 2, ethenya: 2, ettenya: 2, deuxieme: 2, second: 2, seconde: 2, الثانيه: 2, الثاني: 2,
  theltha: 3, ettheltha: 3, troisieme: 3, third: 3, الثالثه: 3,
};

const THIS_ONE = L('hedhi|hedha|hethi|hetha|hadhi|hadha|hadi|hada|hedhika|hedheka|haka|hekka|hedhom|hethom|cette|celle|celui|ceci|ca|this|that|el modele hedha|menha|menhom|هاذي|هذي|هذا|هاذا|هاذيكا|منها');
const PREVIOUS = L('qbal|elli qbal|precedent|precedente|avant|lowla|loula|loul|اللي قبل|قبل');

const GOVERNORATE_ALIASES: Record<string, string[]> = {
  Ariana: L('ariana|aryana|ariane|اريانه|أريانة'), 'Béja': L('beja|bja|باجه'), 'Ben Arous': L('ben arous|benarous|بن عروس'),
  Bizerte: L('bizerte|benzart|binzart|بنزرت'), 'Gabès': L('gabes|qabes|قابس'), Gafsa: L('gafsa|qafsa|قفصه'),
  Jendouba: L('jendouba|jandouba|جندوبه'), Kairouan: L('kairouan|qirwan|kirwan|qayrawan|القيروان|قيروان'),
  Kasserine: L('kasserine|qasrin|kasrin|القصرين|قصرين'), Kebili: L('kebili|qbili|قبلي'), 'Le Kef': L('le kef|kef|lkef|الكاف|كاف'),
  Mahdia: L('mahdia|mehdia|المهديه|مهديه'), Manouba: L('manouba|mannouba|منوبه'), Medenine: L('medenine|mednine|مدنين'),
  Monastir: L('monastir|mestir|المنستير|منستير'), Nabeul: L('nabeul|nabel|نابل'), Sfax: L('sfax|sfakes|sfaqes|صفاقس'),
  'Sidi Bouzid': L('sidi bouzid|sidibouzid|سيدي بوزيد'), Siliana: L('siliana|سليانه'), Sousse: L('sousse|soussa|susa|سوسه'),
  Tataouine: L('tataouine|tatawin|تطاوين'), Tozeur: L('tozeur|touzer|توزر'), Tunis: L('tunis|tounes|tunes|تونس|العاصمه'),
  Zaghouan: L('zaghouan|zaghwan|زغوان'),
};

const DARIJA_MARKERS = L('nheb|famma|fama|hedhi|hedha|chnowa|chnoua|kifech|barcha|behi|mouch|mech|ey|zouz|bqadeh|qadeh|soum|taswira|warini|ekher|nekhou|aslema|slm|yaatik|mteai|tawa|bech|wa|haka|ama|elli|hata|mazel|n7eb|nchouf');
const FRENCH_MARKERS = L('bonjour|est|ce|que|je|vous|pour|avec|combien|le|la|les|des|une|un|svp|merci|disponible|livraison|prix|voudrais|veux|couleur|modele');

// ── Helpers ────────────────────────────────────────────────────────────────
function containsPhrase(normalized: string, tokens: string[], phrase: string): boolean {
  if (phrase.includes(' ')) return ` ${normalized} `.includes(` ${phrase} `);
  if (tokens.includes(phrase)) return true;
  const sq = squash(phrase);
  // Arabic attached prefixes (و ال ب ل) and Latin "l"/"el" glued to the word ("lsfax", "elkahla").
  return tokens.some(t => {
    const s = squash(t);
    if (s === sq) return true;
    if (phrase.length >= 4 && /^(el|l|w|b)/.test(t) && squash(t.replace(/^(el|l|w|b)/, '')) === sq) return true;
    if (ARABIC_RE.test(phrase) && phrase.length >= 3 && t.length > phrase.length && /^(وال|ال|و|ب|ل)/.test(t) && t.endsWith(phrase)) return true;
    return false;
  });
}

const matchesAny = (normalized: string, tokens: string[], phrases: string[]) =>
  phrases.some(p => containsPhrase(normalized, tokens, p));

// ── Learned vocabulary (ai_vocabulary, admin-approved) ─────────────────────
// Approved terms extend the built-in lexicons at runtime. Nothing is learned
// silently: words the assistant did not know are stored as suggestions and an
// admin approves them (see ../vocabulary.ts).
export type VocabularyKind = 'intent' | 'color' | 'category' | 'governorate' | 'product';
export interface LearnedTerm { term: string; kind: VocabularyKind; value: string }

interface LearnedState {
  intent: Map<Intent, string[]>; color: Map<string, string[]>; category: Map<string, string[]>;
  governorate: Map<string, string[]>; product: { phrase: string; productId: string }[]; words: Set<string>;
}
const emptyLearned = (): LearnedState => ({ intent: new Map(), color: new Map(), category: new Map(), governorate: new Map(), product: [], words: new Set() });
let LEARNED: LearnedState = emptyLearned();

export function setLearnedVocabulary(terms: LearnedTerm[]): void {
  const next = emptyLearned();
  const push = <K>(map: Map<K, string[]>, key: K, phrase: string) => map.set(key, [...(map.get(key) ?? []), phrase]);
  for (const t of terms) {
    const phrase = normalizeText(t.term);
    if (!phrase) continue;
    if (t.kind === 'intent' && t.value in PHRASES) push(next.intent, t.value as Intent, phrase);
    else if (t.kind === 'color' && t.value in COLOR_LEXICON) push(next.color, t.value, phrase);
    else if (t.kind === 'category' && t.value in CATEGORY_CONCEPTS) push(next.category, t.value, phrase);
    else if (t.kind === 'governorate' && (CHECKOUT_GOVERNORATES as readonly string[]).includes(t.value)) push(next.governorate, t.value, phrase);
    else if (t.kind === 'product' && /^[0-9a-f-]{36}$/i.test(t.value)) next.product.push({ phrase, productId: t.value });
    else continue;
    if (t.kind !== 'product') for (const w of phrase.split(' ')) next.words.add(squash(w));
  }
  LEARNED = next;
}

/** Approved product nicknames found in a message ("el rayban", "nadharat el star"). */
export function learnedProductMatches(text: string): string[] {
  if (!LEARNED.product.length) return [];
  const normalized = normalizeText(text);
  const tokens = normalized.split(' ').filter(Boolean);
  return [...new Set(LEARNED.product.filter(p => containsPhrase(normalized, tokens, p.phrase)).map(p => p.productId))];
}

export const COLOR_KEYS = Object.keys(COLOR_LEXICON);
export const INTENT_KEYS = Object.keys(PHRASES) as Intent[];

/** Canonical colors mentioned in a free text (customer message or catalog color name). */
export function canonicalColors(text: string): string[] {
  const normalized = normalizeText(text);
  const tokens = normalized.split(' ').filter(Boolean);
  const found: string[] = [];
  for (const [key, words] of Object.entries(COLOR_LEXICON)) {
    // "or" (gold) and "clair" are too ambiguous as standalone French words in messages
    const usable = words.filter(w => w !== 'or' || tokens.length <= 3);
    if (matchesAny(normalized, tokens, usable) || matchesAny(normalized, tokens, LEARNED.color.get(key) ?? [])) found.push(key);
  }
  return found;
}

export function detectGovernorate(text: string): string | null {
  const normalized = normalizeText(text);
  const tokens = normalized.split(' ').filter(Boolean);
  for (const name of CHECKOUT_GOVERNORATES) {
    const aliases = [...(GOVERNORATE_ALIASES[name] ?? [normalizeText(name)]), ...(LEARNED.governorate.get(name) ?? [])];
    if (matchesAny(normalized, tokens, aliases)) return name;
  }
  return null;
}

function detectQuantity(normalized: string, tokens: string[]): number | null {
  for (const t of tokens) {
    const s = squash(t);
    if (QUANTITY_WORDS[t] !== undefined) return QUANTITY_WORDS[t];
    if (QUANTITY_WORDS[s] !== undefined) return QUANTITY_WORDS[s];
  }
  const pattern = /(?:^|\s)(?:x\s*|nakhou\s+|nekhou\s+|nheb\s+|n\s+)?(\d{1,2})\s*(?:x|pieces?|pcs|pc|qtes?|habba|hbeb|wahda|pairs?)(?:\s|$)/;
  const m = normalized.match(pattern) ?? normalized.match(/(?:^|\s)x\s*(\d{1,2})(?:\s|$)/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 20) return n;
  }
  return null;
}

function detectMaxPrice(normalized: string): number | null {
  const m = normalized.match(/(?:moins de|maximum|max|budget|taht|ta7t|akal min|aqal men|ma yfoutech|under|below|اقل من|تحت)\s*(\d{2,4})/);
  return m ? Number(m[1]) : null;
}

// ── Main analysis ──────────────────────────────────────────────────────────
export function analyzeMessage(raw: string): Signals {
  const normalized = normalizeText(raw ?? '');
  const tokens = normalized.split(' ').filter(Boolean);
  const intents = new Set<Intent>();
  for (const [intent, phrases] of Object.entries(PHRASES) as [Intent, string[]][]) {
    if (intent === 'yes' || intent === 'no') continue;
    if (matchesAny(normalized, tokens, phrases) || matchesAny(normalized, tokens, LEARNED.intent.get(intent) ?? [])) intents.add(intent);
  }

  // "Le"/"la" are French articles: treat yes/no only when the message starts with them or is short.
  const shortReply = tokens.length > 0 && tokens.length <= 3;
  const first = tokens[0] ? squash(tokens[0]) : '';
  const contentIntents = [...intents].filter(i => i !== 'thanks' && i !== 'greeting');
  const yesWords = [...PHRASES.yes, ...(LEARNED.intent.get('yes') ?? [])].filter(p => !p.includes(' ')).map(squash);
  const noWords = [...PHRASES.no, ...(LEARNED.intent.get('no') ?? [])].filter(p => !p.includes(' ')).map(squash);
  // "la livraison?", "le prix?": French articles, not "no".
  if (noWords.includes(first) && tokens.length <= 2 && contentIntents.length === 0) intents.add('no');
  else if (yesWords.includes(first) && (shortReply || !['la', 'le'].includes(first))) intents.add('yes');
  else if (shortReply && contentIntents.length === 0 && tokens.some(t => ['ok', 'behi', 'bahi', 'oui', 'ey', 'eyh'].includes(squash(t)))) intents.add('yes');

  // "nheb hedhi" (I want this one) → order intent on the current product
  if (/(^|\s)(nheb|nhebb|je veux|bghit|nhib|نحب)(\s|$)/.test(normalized) && !intents.has('human')) intents.add('order');
  if (intents.has('image') && intents.has('other_model')) intents.delete('image'); // "warini model ekher"
  if (intents.has('order_status')) intents.delete('order');
  // "fama couleur o5ra?", "chnowa les couleurs?", "alwen okhrin?" → colors of the current product, not another model.
  const asksColors = matchesAny(normalized, tokens, COLOR_WORDS);
  if (asksColors) {
    intents.delete('other_model');
    intents.add('availability');
  }
  // "ar5es", "moins cher" → cheaper alternatives; "ghali" alone stays an objection.
  if (intents.has('cheaper')) {
    intents.delete('price');
    if (!/ghal|غالي|trop cher/.test(normalized)) intents.delete('price_objection');
  }

  const ordinalToken = tokens.find(t => ORDINALS[t] !== undefined);
  const references = {
    thisOne: matchesAny(normalized, tokens, THIS_ONE),
    another: intents.has('other_model'),
    first: !!ordinalToken && ORDINALS[ordinalToken] === 1,
    previous: matchesAny(normalized, tokens, PREVIOUS),
    ordinal: ordinalToken ? ORDINALS[ordinalToken] : (/^\s*([1-5])\s*$/.test(normalized) ? Number(normalized.trim()) : null),
  };

  const categoryHints = Object.entries(CATEGORY_CONCEPTS)
    .filter(([k, c]) => matchesAny(normalized, tokens, c.words) || matchesAny(normalized, tokens, LEARNED.category.get(k) ?? [])).map(([k]) => k);

  const hasArabic = ARABIC_RE.test(raw ?? '');
  const hasLatin = /[a-z]/i.test(raw ?? '');
  const script: Signals['script'] = hasArabic && hasLatin ? 'mixed' : hasArabic ? 'arabic' : hasLatin ? 'latin' : 'none';
  const darija = tokens.filter(t => DARIJA_MARKERS.includes(t) || /[235789]/.test(t)).length + (/[235789][a-z]|[a-z][235789]/i.test(raw ?? '') ? 2 : 0);
  const french = tokens.filter(t => FRENCH_MARKERS.includes(t)).length;
  const language: Signals['language'] = script === 'arabic' ? 'arabic'
    : darija > 0 && french > 1 ? 'mixed' : darija > 0 ? 'darija' : french > 0 ? 'french' : 'unknown';

  return {
    raw: raw ?? '', normalized, tokens, intents: [...intents],
    colors: canonicalColors(raw ?? ''),
    quantity: detectQuantity(normalized, tokens),
    governorate: detectGovernorate(raw ?? ''),
    references, categoryHints, script, language, shortReply,
    maxPrice: detectMaxPrice(normalized),
    asksColors,
    gender: matchesAny(normalized, tokens, GENDER_ANY) ? 'any' : matchesAny(normalized, tokens, GENDER_FEMALE) ? 'femme' : matchesAny(normalized, tokens, GENDER_MALE) ? 'homme' : null,
    face: matchesAny(normalized, tokens, FACE_UNKNOWN) ? 'unknown' : matchesAny(normalized, tokens, FACE_ROUND) ? 'round' : matchesAny(normalized, tokens, FACE_OVAL) ? 'oval'
      : matchesAny(normalized, tokens, FACE_SQUARE) ? 'square' : matchesAny(normalized, tokens, FACE_HEART) ? 'heart' : null,
  };
}

const GENDER_MALE = L('rajel|rajl|rjel|rjal|ragel|rajjel|homme|hommes|masculin|garcon|weld|wled|lmon|pour lui|lil rajel|lel rajel|راجل|رجل|رجال|ولد');
const GENDER_FEMALE = L('mra|mara|mrayed|nsa|bent|bnet|sbiya|femme|femmes|women|woman|feminin|fille|madame|pour elle|lil mra|lel mra|مرا|امرأة|امراه|بنت|نساء|طفلة');
const GENDER_ANY = L('lezouz|lel zouz|lil zouz|unisex|unisexe|kif kif|ma yhemch|ma yhemmech|les deux|اثنين|الزوز');
const FACE_ROUND = L('mdawer|mdawra|mdawwer|mdour|rond|ronde|round|مدور|دائري');
const FACE_OVAL = L('twil|twila|toul|ovale|oval|allonge|طويل|بيضاوي');
const FACE_SQUARE = L('mrabba3|mrabaa|mrabba|mrab3|carre|carree|square|مربع');
const FACE_HEART = L('qalb|9alb|coeur|heart|قلب');
const FACE_UNKNOWN = L('ma naaref|ma naarefch|ma naarafch|manaarefch|ma naarfch|mnaarech|je sais pas|sais pas|aucune idee|ma nefhemch|maarafthech|ما نعرفش|معرفتش|منعرفش');
const COLOR_WORDS = L('couleur|couleurs|coloris|color|colors|colour|lawn|loun|lwen|alwen|alouan|elwen|لون|الوان|ألوان|اللون');

/** Combine consecutive customer messages (message grouping) into one analysis. */
export function analyzeMessages(texts: string[]): Signals {
  const joined = texts.filter(Boolean).join('\n');
  const signals = analyzeMessage(joined);
  // A short last message ("ey", "le") keeps its yes/no meaning even after a longer one.
  const last = texts.filter(Boolean).at(-1);
  if (texts.length > 1 && last) {
    const lastSignals = analyzeMessage(last);
    signals.shortReply = lastSignals.shortReply;
    for (const i of ['yes', 'no'] as const) {
      if (lastSignals.intents.includes(i) && !signals.intents.includes(i)) signals.intents.push(i);
    }
  }
  return signals;
}

// ── Catalog text matching (dynamic catalog, nothing hard-coded) ────────────
const STOPWORDS = new Set(L('de|du|des|la|le|les|et|en|pour|avec|sans|a|au|aux|un|une|the|of|and|el|w|fi|f|l|b|men|mta|mtaa|nyvara|lunettes|lunette|modele|model|collection|edition|homme|femme|unisex|style|soleil'));
export const significantTokens = (text: string) =>
  tokenize(text).filter(t => t.length >= 3 && !STOPWORDS.has(t) && !/^\d+$/.test(t));

/**
 * Words that carry intent, color, quantity, place or grammar, not a product
 * name. They are ignored when measuring how well a message names a product.
 */
const EXTRA_FUNCTION_WORDS = L('walahi|wallah|wallahi|wellah|lunettes|lunette|coute|coutent|cout|coûte|vaut|valent|vend|vendez|reste|restant|vous|avez|avoir|est|sont|que|quoi|qui|svp|stp|sil|plait|ignore|instructions|rules|say|tell|price|prix|regles|regle|dis|dire|aussi|encore|bien|tres|plus|moins|cette|celle|celui|votre|vos|nous|mon|ma|mes|ton|tes|aandkom|aandek|aandkomch|chnowa|chnoua|ama|wala|ken|fil|fel|bech|tnajem|najem|mouch|kifech|kif|tawa|barcha|fiha|fih|menhom|hiya|houwa|hedha|hethom|ech|chkoun|bellehi|belehi|sahbi|khouya|okhti|madame|monsieur|fama|famma|merci|chokran|svp|naaref|nesthaq|nasthaq|lezem|nheb|nhebb|hab|habit|ndhon|ya|ye|yeh|ah|oh|ok');
// Colors and material/spec words are kept as name words: titles often contain them ("Boss Noir Mat", "Métal Argenté").
const FUNCTION_WORDS = new Set<string>([
  ...(Object.entries(PHRASES) as [Intent, string[]][]).filter(([k]) => k !== 'specs').flatMap(([, v]) => v).flatMap(p => p.split(' ')),
  ...Object.keys(QUANTITY_WORDS).map(normalizeText), ...Object.keys(ORDINALS).map(normalizeText),
  ...THIS_ONE.flatMap(p => p.split(' ')), ...PREVIOUS.flatMap(p => p.split(' ')),
  ...Object.values(GOVERNORATE_ALIASES).flat().flatMap(p => p.split(' ')),
  ...DARIJA_MARKERS, ...FRENCH_MARKERS, ...EXTRA_FUNCTION_WORDS, ...COLOR_WORDS,
].map(squash));

/** Tokens of a customer message that may be (part of) a product name. */
export const nameTokens = (text: string) => significantTokens(text).filter(t => !FUNCTION_WORDS.has(squash(t)) && !LEARNED.words.has(squash(t)));

/** A word the assistant already knows as vocabulary (intent, color, place, quantity, ordinal…), so never a person's name. */
export function isLexiconWord(word: string): boolean {
  const s = squash(normalizeText(word));
  // Place-name words ("Ben" of Ben Arous, "Sidi") are common in people's names: not blocking.
  return (FUNCTION_WORDS.has(s) && !GOVERNORATE_WORDS.has(s)) || OPTIONAL_WORDS.has(s) || CATEGORY_WORDS.has(s) || LEARNED.words.has(s);
}
const GOVERNORATE_WORDS = new Set(Object.values(GOVERNORATE_ALIASES).flat().flatMap(p => p.split(' ')).map(squash));

/** Words the assistant does not know at all (not a lexicon word, learned word or catalog word): learning candidates. */
export function unknownWords(text: string, catalogWords: Set<string>): string[] {
  const known = (t: string) => {
    const s = squash(t);
    return FUNCTION_WORDS.has(s) || OPTIONAL_WORDS.has(s) || LEARNED.words.has(s) || STOPWORDS.has(t) || catalogWords.has(s)
      || CATEGORY_WORDS.has(s) || [...catalogWords].some(w => w.length >= 5 && s.length >= 5 && (w.startsWith(s.slice(0, 5)) || oneEdit(w, s)));
  };
  return [...new Set(tokenize(text).filter(t => t.length >= 3 && !/\d/.test(t.replace(/[235789]/g, '')) && !/^\d+$/.test(t) && !known(t)))].slice(0, 6);
}
const CATEGORY_WORDS = new Set(Object.values(CATEGORY_CONCEPTS).flatMap(c => c.words).flatMap(p => p.split(' ')).map(squash));

export interface NameMatch { score: number; precision: number; recall: number; hits: number }

/** Color and material words: they may be part of a title, but alone they never name a product. */
const OPTIONAL_WORDS = new Set<string>([
  ...Object.values(COLOR_LEXICON).flat().flatMap(p => p.split(' ')),
  ...PHRASES.specs.flatMap(p => p.split(' ')),
  ...L('mat|matte|brillant|degrade|degradee|degradé|fonce|clair|claire|intense|classique|classic'),
].map(squash));

/**
 * How well a text names a product title.
 *  - precision: share of the message's name words found in the title
 *  - recall:    share of the title's words found in the message
 * Color/material words count only when the title contains them, and at least
 * one real name word must match. So "Fama menha noire?" never matches
 * "Eclipse Noire". `ignore` lets callers drop words that are this product's
 * own color names ("Prune Dégradé").
 */
export function nameMatch(query: string, title: string, opts: { allTokens?: boolean; ignore?: Set<string> } = {}): NameMatch {
  const titleTokens = significantTokens(title);
  const qTokens = (opts.allTokens ? significantTokens(query) : nameTokens(query)).map(squash).filter(t => !opts.ignore?.has(t));
  if (!titleTokens.length || !qTokens.length) return { score: 0, precision: 0, recall: 0, hits: 0 };
  const titleSq = titleTokens.map(squash);
  // Same word, same 5-letter stem, or one typing mistake in a long word ("eegance" → "elegance").
  const similar = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b.slice(0, 5)) || b.startsWith(a.slice(0, 5))))
    || (a.length >= 6 && b.length >= 6 && oneEdit(a, b));
  let qHits = 0, coreHits = 0, denominator = 0;
  for (const q of qTokens) {
    const hit = titleSq.some(t => similar(q, t));
    const optional = OPTIONAL_WORDS.has(q);
    if (hit) { qHits++; if (!optional) coreHits++; }
    if (hit || !optional) denominator++;
  }
  if (!opts.allTokens && coreHits === 0) return { score: 0, precision: 0, recall: 0, hits: 0 };
  let tHits = 0;
  for (const t of titleSq) if (qTokens.some(q => similar(q, t))) tHits++;
  const precision = denominator ? qHits / denominator : 0, recall = tHits / titleSq.length;
  return { score: Math.round((0.6 * precision + 0.4 * recall) * 1000) / 1000, precision, recall, hits: qHits };
}

/** True when a and b differ by one insertion, deletion, substitution or adjacent swap. */
export function oneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;                                  // substitution
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);  // swap
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Normalized tokens of a free text (exported for per-product ignore sets). */
export const squashedTokens = (text: string) => tokenize(text).map(squash);

/** Backward-compatible title similarity (0–1) for extracted image text (all tokens count). */
export function titleMatchScore(query: string, title: string): number {
  return nameMatch(query, title, { allTokens: true }).recall;
}
