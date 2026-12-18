# NYVARA AI Sales Agent — Implementation Plan (reduced scope)

Revised 2026-11-29 after the owner's priority change: **make the AI intelligent, accurate, natural and inexpensive first. Connect social platforms later.** Development budget: **$0 additional AI spend** (existing free Gemini API only).

References: `NYVARA_AI_ARCHITECTURE.md` (what is built), `NYVARA_AI_DATABASE_PLAN.md` (migration 020), `NYVARA_AI_TEST_PLAN.md` (tests and results), `evals/` (measured accuracy reports), `docs/security/SECURITY_RELEASE_CHECKLIST.md` (security release).

---

## 1. Owner decisions in force
1. **Postponed:** WhatsApp Cloud API, Instagram/Messenger messaging, Meta OAuth, messaging webhooks, external account connections, marketing automation. They stay on the roadmap (§4).
2. **AI provider:** the existing **free Gemini API**, model configurable (default `gemini-3.5-flash-lite`, the same model id already used by `lib/gemini-image.ts`). No paid API or subscription is activated without approval. **Never rotate several free keys to bypass limits.**
3. **Data on the free tier:** only synthetic conversations and public catalog information (the free tier may use submitted data to improve Google products). The AI Lab shows this warning.
4. **Provider independence:** prompts, memory, product tools and business logic do not depend on Gemini. A lightweight adapter covers text, image and tool calling. Only Gemini is implemented.
5. **Future production model:** to be chosen later from measured results (Gemini paid tier, Claude Haiku 5.5, GPT-6 Luna, or another). None is integrated now.
6. Prior decisions remain: never invent facts, product-level stock + color flag, checkout pricing, admin approval before any order, honest virtual-assistant identity.

### Claude subscription vs API (asked by the owner)
A Claude Pro/Max **subscription does not include Claude API credits**. API usage is billed separately (pay-as-you-go in the Claude Console). Check console.anthropic.com → Billing for any credits on your account. For a future comparison: **Claude Haiku 5.5**, model id `claude-haiku-5-5`, **$0.10 per 1M input tokens / $0.50 per 1M output** (prompts ≤ 100K tokens). It is not integrated. It would be one adapter file behind the existing interface.

## 2. Status
| Stage | Status | Evidence |
|---|---|---|
| S0 security hardening | ✅ local, tests green. Production release pending owner steps | `docs/security/S0_SECURITY_REPORT.md` |
| **S0.1** rate limiting, dependency upgrades, legacy Express removal | ✅ **local, tests green** (see §5) | migration `011`, `npm audit` 0 vulnerabilities |
| **AI v1** intelligence engine + AI Lab | ✅ **local prototype working**, measured (see `evals/`) | migration `020`, `tests/unit/ai-engine.test.mjs`, `tests/integration/ai-lab.test.mjs`, `scripts/ai-lab/eval.mjs` |
| Production deployment of the AI Lab | ⏸ needs owner approval (after the security release is verified) | — |
| Channels (Meta) | ⏸ postponed by owner | `NYVARA_AI_META_SETUP.md` |

## 3. Next steps (proposed, each needs owner approval)
| # | Step | Owner action | Claude action |
|---|---|---|---|
| 1 | **Security release** (S0 + S0.1) | Rotate the DB password, apply `010` + `011`, deploy, run `verify-production-security.mjs` | Support / fixes |
| 2 | **Real-model evaluation** with the dedicated free key | Put `AI_SALES_GEMINI_API_KEY=…` in `client/.env.local` (local only, gitignored). Use a separate Google AI Studio project. | Run `eval.mjs --mode=all --set=all` and compare local, hybrid and enhanced (`evals/eval-<date>-comparison.md`) |
| 3 | **Owner tests in the AI Lab** | `node scripts/ai-lab/dev.mjs`, upload real NYVARA screenshots, score replies (good / needs work), add approved examples | Fix the failures found, record them as regression scenarios |
| 4 | Recognition hardening (only if step 3 shows a need) | — | Better crops/regions, threshold calibration. Embeddings only with evidence |
| 5 | Deploy the AI Lab to production (admin-only) | Apply migration `020`. Add **`AI_SALES_GEMINI_API_KEY`** in Coolify (leave `GEMINI_API_KEY` as is, for product analysis). | Deployment checklist |
| 6 | Order drafts (prepared, not built) | Approve scope | Draft table + Commandes IA review → existing `createOrder()` → normal `pending` order |
| 7 | Channel adapters (postponed) | Approve channels + Meta setup | Webhook gateway, worker, adapters calling `runTurn()` |

## 4. Future roadmap (unchanged ideas, postponed)
Messenger / Instagram / WhatsApp (Coexistence preferred for the existing number, which is never migrated or disconnected) · Meta OAuth / account connections · webhooks, worker queue, messaging windows, human takeover · order drafts and admin approval · marketing automation · learning from real conversations, profiling, fine-tuning · voice transcription · image embeddings (only if measured) · production model selection.

## 5. S0.1 delivered (local)
- **G-1 rate limiting:** `src/lib/rate-limit.ts` (PostgreSQL fixed windows, salted keys, fails open) + migration `011-rate-limits.sql`. Public checkout: 5/10 min and 20/day per IP, 3/10 min per phone. Meta events 120/min (silently dropped over the limit), wishlist/tracking 120/min, cart check 300/min. Staff orders are exempt. Limits can be tuned by env (`RATE_LIMIT_*`).
- **G-3 dependencies:** `sharp` 0.34.5 → **0.35.6** (root) and `npm audit fix` (client). `npm audit` reports **0 vulnerabilities** in both the root and `client/`.
- **G-4 legacy API:** `server/` (Express + Supabase service-role key) **removed from the repository**. Owner still to: confirm nothing runs it in Coolify, and rotate the Supabase service-role key.
- **G-2 least-privilege DB role:** owner-executed (SQL in the checklist).

## 6. Environment variables (AI v1)
```
GEMINI_API_KEY=                 # EXISTING product image analysis only. Unchanged, never used by the Sales Agent.
AI_SALES_GEMINI_API_KEY=        # AI Sales Agent only (local: client/.env.local; production: Coolify secret, when deployment is approved). No fallback.
AI_SALES_PROVIDER=gemini        # optional default provider (UI setting wins)
AI_SALES_MODEL=                 # optional default model id (UI setting wins)
AI_SALES_VISION_MODEL=          # optional
AI_CATALOG_TTL_MS=              # optional, search cache (default 10000)
AI_SALES_GEMINI_API_BASE_URL=   # tests only (mock)
AI_INDEX_SYNC_DISABLED=# tests only
NEXT_PUBLIC_SITE_URL=  # optional, product links (default https://nyvara.net)
```

## 7. Operating cost
- **Development:** $0 on the free tier. Local quota protection: 10 requests/min, 400/day by default, configurable.
- **If moved to a paid tier later:** measured tokens per turn are in the eval reports. The AI Lab "Usage" tab shows an estimated cost at the configured paid prices (default $0.30 / $2.50 per 1M tokens, Gemini 3.5 Flash-Lite paid list price, to be confirmed on the official page).
