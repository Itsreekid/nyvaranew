import { NextRequest, NextResponse } from 'next/server';
import { fetchProductImage, GeminiResponseError, readInlineImage, requestGeminiImage } from '@/lib/gemini-image';
import { normalizeMorphology } from '@/lib/morphology';
import { ADMIN_ONLY, authorize } from '@/lib/auth';

// Fields the model must never supply: they would be fabricated claims.
const FORBIDDEN_AI_FIELDS = ['rating_score', 'rating_count', 'rating', 'review_count', 'promo_badge', 'badge'];

const buildSystemPrompt = () => {
  return `You are an e-commerce copywriter for Nyvara, a Tunisian accessories brand. Describe ONLY what is visible in the provided product image and return STRICT valid JSON — no Markdown fences, no extra keys, no commentary outside the JSON object.

Required schema (return ALL fields, use null if not applicable or not visible):
{
  "name_suggestions": ["Nom reel axe sur le design", "Nom creatif", "Nom modele elegant"],
  "price_original": 89.900,
  "price_discounted": 69.900,
  "cost_price": 25.000,
  "stock_initial": 15,
  "gender": "unisex",
  "highlights_bullets": "Ligne 1\nLigne 2\nLigne 3\nLigne 4",
  "full_description": "2 paragraphes marketing detaillant le style, le confort et les finitions.",
  "product_type": "Type du produit (ex: lunettes_solaires, montre, bague, etc.)",
  "color_analysis": {
    "variant_name": "Couleur principale",
    "primary_hex": "#000000",
    "secondary_hex": "#FFFFFF"
  },
  "technical_specs": [
    { "key": "Caractéristique 1", "value": "Valeur" },
    { "key": "Caractéristique 2", "value": "Valeur" },
    { "key": "Caractéristique 3", "value": "Valeur" },
    { "key": "Caractéristique 4", "value": "Valeur" },
    { "key": "Caractéristique 5", "value": "Valeur" },
    { "key": "Caractéristique 6", "value": "Valeur" }
  ],
  "frame_shape": "Rond Classique",
  "style_vibe": "Retro",
  "optical_fit": null,
  "ideal_faces": ["Rond", "Oval"]
}

Rules:
- name_suggestions: EXACTLY 3 distinct titles in FRENCH based on visible traits.
- price_original, price_discounted, cost_price, stock_initial: internal PLACEHOLDER suggestions for the administrator's form only (TND between 49.900 and 249.900; price_discounted lower; cost_price roughly 25-35% of price_original; stock integer 10-30). They are never shown to customers as facts.
- gender: must be exactly "unisex", "homme", or "femme".
- NEVER output ratings, review counts, testimonials, popularity claims ("best-seller", "#1"), promotions or badges. Those fields do not exist in this schema.
- highlights_bullets: exactly 4 lines IN FRENCH separated by newline, describing only visible design traits.
- full_description: 2 French paragraphs about visible style and design only.
- technical_specs: UP TO 6 entries as { key, value } objects describing ONLY visually verifiable features in French (e.g. shape, visible color, visible finish). NEVER state materials, UV/UV400 protection, polarization, lens category, certifications (CE, ISO…), warranty, water resistance, dimensions or weight — those cannot be verified from a photo. Return fewer entries rather than guessing.
- style_vibe: MUST BE ONE OF: Retro | Minimaliste | Audacieux | Chic | Sport | Elegant
- color_analysis.secondary_hex: null if the item is uniform in color.
- frame_shape: IF THE PRODUCT IS EYEWEAR/GLASSES, MUST BE ONE OF: Rond Classique | Aviateur | Oeil-de-chat | Carree | Rectangulaire | Geometrique (otherwise null)
- optical_fit: IF THE PRODUCT IS EYEWEAR/GLASSES, use Petit / Etroit | Moyen / Standard | Large only when reliable scale or a visible size marking supports it. Otherwise return null. Never infer physical frame width from a photo without scale.
- ideal_faces: IF THE PRODUCT IS EYEWEAR/GLASSES, array from: Rond | Oval | Carre | Coeur (otherwise null)
- Output ONLY the JSON object. No prefix, no suffix, no markdown.`;
};

/** POST: admin only (spends the paid Gemini quota). */
export async function POST(req: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return NextResponse.json({ success: false, error: 'Google API key is missing' }, { status: 500 });

  let body;
  try { body = await req.json(); }
  catch { return NextResponse.json({ success: false, error: 'Invalid JSON body.' }, { status: 400 }); }
  if (typeof body?.imageBase64 !== 'string' && typeof body?.imageUrl !== 'string') {
    return NextResponse.json({ success: false, error: 'No imageBase64 or imageUrl provided.' }, { status: 400 });
  }
  try {
    const image = typeof body.imageBase64 === 'string' ? readInlineImage(body.imageBase64) : await fetchProductImage(body.imageUrl);
    const data = await requestGeminiImage(image, buildSystemPrompt(), apiKey) as Record<string, unknown>;
    // Defense in depth: strip fabricated-claim fields even if the model returns them.
    for (const field of FORBIDDEN_AI_FIELDS) delete data[field];
    return NextResponse.json({ success: true, data: { ...data, ...normalizeMorphology(data) } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Analysis failed';
    return NextResponse.json({ success: false, error: message }, {
      status: error instanceof GeminiResponseError && error.status === 429 ? 429 : 502,
    });
  }
}
