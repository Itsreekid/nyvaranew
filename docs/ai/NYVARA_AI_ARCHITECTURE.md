# NYVARA AI Sales Agent — Architecture (v1: local intelligence engine + AI Lab)

Status 2026-11-29: **v1 implemented locally** (not deployed). Scope was reduced by the owner: build an intelligent, accurate, natural and inexpensive salesperson first. **Meta channels (Messenger, Instagram, WhatsApp), OAuth, webhooks and marketing automation are postponed** (see §9). The engine is platform-independent, so channels plug in later without rewriting it.

---

## 1. Principles (as built)
1. **Facts come only from NYVARA code.** Price = the checkout formula (`lib/pricing.ts`). Availability = product-level stock + color `isAvailable` flag (`lib/product-availability.ts`). Links and images come from the product rows. The model never supplies a fact.
2. **The model only rephrases a verified draft.** For every turn the engine computes a correct reply deterministically, and the AI rewrites it naturally in the customer's style. Code validates every ID, number, URL and claim, so an invalid output is discarded and the draft is sent.
3. **Works at $0.** Without an API key, when the quota is exhausted or the provider is down, the engine still answers correctly from the draft. Vision first runs a local, free hash search.
4. **Provider-independent.** Prompts, memory, tools and rules know nothing about Gemini. Only `lib/ai/provider/gemini.ts` does.
5. **No new infrastructure.** Same Next.js app, PostgreSQL, R2 and Coolify. The only image library is the existing `sharp`. No pgvector, Redis, CLIP/SigLIP, Python or new hosting.

## 2. Components (`client/src/lib/ai/`)
```
                     ┌────────── AI Lab UI (/admin/ai) ──────────┐   future: channel adapters
                     │ chat · images · diagnostics · settings    │   (Messenger / IG / WhatsApp)
                     └───────────────┬───────────────────────────┘              │
                       /api/ai/* (admin only, S0 guards)                         │
                                     ▼                                           ▼
 lab-store.ts ──► engine.ts runTurn() ◄──────────── platform-independent entry point
                     │
   nlu.ts ───────────┤  deterministic understanding (Darija/arabizi/Arabic/French/mixed)
   conversation.ts ──┤  memory state, product resolution, color/quantity, verified draft
   catalog.ts ───────┤  live DB reads (products/categories/product_images), fresh facts
   catalog-model.ts ─┤  AiProduct via existing availability + pricing rules
   vision/* ─────────┤  recognition pipeline (hash search → AI extraction → AI comparison)
   prompt.ts ────────┤  system prompt, FACTS, JSON contract, output validation
   llm.ts ───────────┤  quota/limits, call budget, bounded retries, usage logging
   provider/* ───────┘  AiProvider interface + Gemini adapter (REST)
   settings.ts · usage.ts   ai_settings / ai_usage
```

| Module | Responsibility |
|---|---|
| `provider/types.ts` | `AiProvider.generate({system, turns[text|image], json schema, tools, temperature, maxOutputTokens, reasoning})` → `{text, json, toolCalls, usage, latency}`. Typed `ProviderError` kinds: `quota`, `rate_limit`, `auth`, `bad_request`, `safety`, `server`, `timeout`, `network`, `parse`, `not_configured`. |
| `provider/gemini.ts` | The only provider code. It never reads environment keys itself: the registry (`provider/index.ts`) passes the Sales Agent's **dedicated `AI_SALES_GEMINI_API_KEY`**, sent only in the `x-goog-api-key` header. Provider error texts are scrubbed of the key. Also handles JSON mode with a response schema, function declarations, usage metadata (thinking tokens counted as output) and retry-after parsing. `AI_SALES_GEMINI_API_BASE_URL` points to mocks in tests. |
| `provider/index.ts` | Registry plus the `SALES_KEY_ENV` map (provider → dedicated variable) and `isProviderConfigured`. **There is no fallback to the product-analysis `GEMINI_API_KEY`.** A missing, invalid or exhausted key means local intelligence. |
| `privacy.ts` | Masks customer phone numbers, e-mails, street addresses and self-introduced names in every customer text before it is sent to a provider. |
| `replies.ts` | Verified draft replies in three registers (Darija in Latin letters, Darija in Arabic script, French). Phrasing is varied and greetings are not repeated. The product name is not repeated when it is already the topic, and there is at most one useful question. |
| `provider/index.ts` | Registry. Adding OpenAI/Claude/OpenRouter = one new adapter file + one registry line. |
| `nlu.ts` | Normalization (accents, Arabic letter variants, arabizi digits `3/7/9/5/2/8` only inside words), lexicons for intents, 17 canonical colors, quantities (`zouz`, `x3`), the 24 governorates with aliases, category concepts matched against the **dynamic** DB categories, references (`hedhi`, `menha`, `loula`, `elli qbal`, ordinals), language detection, message grouping. |
| `conversation.ts` | `ConversationState` memory (current product, discussed products, selected color, quantity, intent, preferences from the conversation, last question asked, last shown products, greeted). `planTurn()` resolves the product (vision → answer to last question → product name → references → current product), the color answer (`available` / `unavailable` / `not_offered`), the quote, alternatives, cards/images and the next question, then writes the verified draft (Darija Latin or French). |
| `catalog.ts` | Live queries on the existing tables (10 s search cache, `AI_CATALOG_TTL_MS`). **Facts for the products in play are always re-read fresh**, so new products, price, stock and color changes need no training. |
| `prompt.ts` | Owner-editable style instructions + non-editable truth rules + approved examples. FACTS JSON (store delivery/payment rules from checkout, products with checkout price, colors, offers, quote, specs verbatim). JSON output contract. `validateModelOutput()`: unknown product/color IDs, unverified numbers, URLs, phone numbers, delivery-time and warranty/UV claims → reject. |
| `llm.ts` | Every call: local per-minute/per-day limits (free-tier protection), 10-minute block after a provider quota error, per-turn call budget (default 3), retries only for transient errors (max 1 by default), structured-output fallback, `ai_usage` rows. |
| `vision/hash.ts` | 64- and 256-bit dHash + 4×4 color grid on any region via integral images. Multi-scale sliding-window search finds a catalog photo inside a website, Instagram or mobile screenshot or a crop, locally and for free. |
| `vision/index-store.ts` | `ai_image_index`: one row per product × color × image (main, color 1/2, gallery). Incremental sync from the live catalog (new, changed or deleted images), so no manual step is needed. |
| `vision/recognize.ts` | Upload validation/normalization → cache (sha256 + index version) → exact file match → local search → (if uncertain) AI extraction of visible text, product boxes and screenshot price, with catalog text search and box hashing → (if still ambiguous) AI comparison with ≤ 4 candidate photos → `confident` / `ambiguous` / `multiple` / `unknown`. The screenshot price is recorded but never trusted. |
| `engine.ts` | `runTurn()`: signals → vision → plan → fresh re-plan → model call → validation → optional second call when the model names a product missing from FACTS → cards/images → memory → structured diagnostics. |
| `lab-store.ts` | AI Lab persistence (separate `ai_lab_*` tables), duplicate-request protection, one turn at a time per conversation. |

## 2b. Processing modes and credentials (2026-11-30)
- **Modes** (`assistant.mode`, set by the admin; default `hybrid`):
  - **local**: no provider call.
  - **hybrid** (economical):
    - **AI interpretation** (`understand`) only when local understanding is uncertain: unknown intent, product words not found, nothing to clarify, or a loose search. The AI returns intents, product words, colors and references. The **planner then resolves every fact locally from the database**.
    - **AI reply** only for open-ended turns: objection, cheaper, other model, several products, specs, a turn the AI interpreted, or 3+ questions in one message.
    - **Images:** vision calls only when local matching is not confident.
  - **enhanced**: the AI rewrites every reply, plus everything hybrid does.
  - `diagnostics.replyDecision` records why.
- **Two separate Gemini integrations:**

  | Integration | Key | Usage tracking and limits |
  |---|---|---|
  | Product image analysis (`/api/analyze-glasses`, `lib/gemini-image.ts`) | `GEMINI_API_KEY` | Untouched; not counted in `ai_usage` |
  | AI Sales Agent | `AI_SALES_GEMINI_API_KEY` only | `ai_usage` (`integration = 'sales_agent'`), its own per-minute/per-day limits, error and cost tracking |

  A rejected key (`auth`) or provider quota exhaustion blocks Sales Agent calls for 10 minutes and switches to local intelligence. Product analysis is not affected.
- **Validator, also in every mode:** besides numbers, URLs, phones, delivery delays and specification claims, it now blocks:
  - colors not offered by a product in FACTS;
  - discount claims when no product has a discount or offer;
  - "available" claims for a sold-out product;
  - "free delivery" when the fee is not 0;
  - "demain/ghodwa"-style delivery promises.

  Digits inside arabizi words ("9bal", "n7adher") are not treated as prices.
- **Image index lifecycle:**
  - new, changed and deleted catalog images are synced automatically on image turns;
  - deleted or hidden products are excluded from recognition immediately, even before the next sync;
  - the admin sync re-verifies the oldest images, so a photo replaced behind the same URL is re-hashed;
  - prices and stock are always re-read after recognition.
- **Small images** (product under about 220 px) need a stricter match before "confident". A look-alike becomes a confirmation question ("Tqassed X?") instead of a wrong answer.

## 3. One turn (data flow)
1. Customer text(s) (grouped if typed consecutively) and optional image.
2. `analyzeMessages` → intents, colors, quantity, governorate, references, language.
3. Image → `recognizeProducts` (local first, AI only if needed, cached).
4. `planTurn` on the cached catalog → involved product IDs → **fresh DB read** → `planTurn` again → verified draft + FACTS.
5. Model call (if enabled, within limits): system prompt + last N messages + memory summary + older relevant messages (keyword retrieval, ≤ 3) + FACTS + DRAFT + message → JSON.
6. Validation → model reply or draft. Cards/images are built **by code** from FACTS (links via `productUrl`, images from product/color rows).
7. Memory updated (including the question asked, so "Ey"/"Le" make sense next turn), persisted, diagnostics returned.

Typical cost: **1 model call per text turn**, and 0–2 additional calls per image (0 when the local match is confident or cached).

## 4. Context strategy (adaptive, not full history)
| Sent to the model | Size |
|---|---|
| System prompt (stable prefix: style + truth rules + ≤ 8 approved examples) | ~700–1,100 tokens |
| Last 8 messages (configurable 2–20) | ~200–600 |
| Structured memory summary | ~100 |
| Older relevant messages (only when they share product words with the current message) | 0–150 |
| FACTS (≤ 8 products) + DRAFT + current message | ~400–1,200 |

## 5. AI Lab (`/admin/ai`, admin only)
Tabs: **Tester l'assistant** (persistent test conversations: new / resume / reset / delete, chat, image and screenshot upload, product cards with image, price, availability and link, verified images, message grouping while a reply is pending) with a **diagnostics panel** (intent and signals, product/color identified, candidates and confidence, recognition steps, verified DB price/availability/stock/quote, tools called, memory and context sent, model vs draft, validation problems, API requests, tokens, estimated cost, latency, errors). It shows structured application data only, never secrets or model reasoning. **Configuration IA** (provider/model/vision model with a live model list for the key, temperature, max tokens, reasoning, JSON schema, AI on/off, vision AI on/off, limits, vision thresholds, cost estimate, communication instructions). **Exemples approuvés** (CRUD). **Usage & index images** (quota state, calls/tokens/latency/errors, estimated cost if paid, image index status and sync).

A warning banner reminds the operator that the **free Gemini tier may use submitted data**: only synthetic conversations and public catalog data.

## 6. Security (inherited from S0, enforced in code)
All `/api/ai/*` routes are admin-only (`authorize(ADMIN_ONLY)` before any work) and listed in `src/lib/auth/route-policy.ts`, and the static test fails on any unguarded route. `/admin/ai` is admin-only in the proxy. Uploads: 15 MB cap, format whitelist, pixel limit, re-encoded to JPEG without metadata, stored in the DB (`ai_lab_attachments`) and served only to admins. Catalog images are fetched only from the allow-listed NYVARA hosts (`fetchProductImage`). Text inside images and messages is treated as data. The API key is never returned by any endpoint. Lab data is separate from future customer data.

## 7. Cost and quota controls
Configurable requests/minute (default 10) and requests/day (default 400), counted from `ai_usage`. A provider `quota` error blocks AI calls for 10 minutes. Per-turn call cap (3). Image downscaling (≤ 1280 px to the model, 320 px candidate thumbnails). The recognition cache and local hash search avoid repeated vision calls. Token usage comes from the provider's real usage metadata, and the cost estimate uses configurable paid-tier prices (the real cost on the free tier is $0). **Never rotates multiple free keys.**

## 8. Prepared for later (not built)
- **Order drafts:** memory already holds the product, color, quantity and the `order` intent. The draft step will reuse `quoteFor`/checkout validators and `createOrder()` (see the implementation plan). The lab never creates orders.
- **Other providers:** implement `AiProvider` (text + image parts + JSON + tools) and register it.
- **Embeddings:** only if measured recognition accuracy requires it. `ai_image_index` can take an extra column.

## 9. Postponed (future roadmap)
Meta Messenger / Instagram / WhatsApp Cloud API · Meta OAuth and account connections · messaging webhooks, worker queue, messaging-window enforcement · marketing automation · advanced learning, profiling, fine-tuning · voice messages · image embeddings / vector search. The earlier channel design (webhook gateway, outbox, send-time policy, takeover) remains in git history and in `NYVARA_AI_META_SETUP.md`. It will be revisited when channels are scheduled, and channel adapters will call `runTurn()`.
