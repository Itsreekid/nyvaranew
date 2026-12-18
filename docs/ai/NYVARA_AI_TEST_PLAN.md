# NYVARA AI Sales Agent: Test Plan and Acceptance Results (v1)

Updated 2026-11-30. Everything runs locally:
- embedded PostgreSQL (UTF-8) and the public catalog snapshot;
- `next build`/`next start`;
- **mocked Gemini and Cosmos** in the automated suites.

No production database, no real customer data, no paid API.

## 1. Suites
| Suite | Command (in `client/`) | Result 2026-11-30 | What it covers |
|---|---|---|---|
| Unit and static security | `npm test` | **40/40** | **Understanding:** Darija, French and Arabic; spelling variants; one-letter typos in names; cheaper requests; other colors; several products in one message; reply language. <br>**Conversation:** memory, product resolution, color and stock rules, checkout quote parity. <br>**Validator:** colors, discounts, stock claims; arabizi digits are not prices. <br>**Keys (`ai-keys.test.mjs`):** product analysis uses `GEMINI_API_KEY` only; the Sales Agent uses `AI_SALES_GEMINI_API_KEY` only, with no fallback in either direction; a missing Sales key does not affect product analysis; quota errors are not retried; local mode never calls; keys are scrubbed from errors; privacy masking. <br>**Also:** route-policy audit and S0 units. |
| Integration (HTTP, real build) | `npm run test:integration` | **50/50** | **Security:** S0/S0.1 checks. <br>**AI Lab with mocked Gemini:** verified prices, memory, duplicate requests, hallucination blocking, quota exhaustion, invalid key (local fallback plus a 10-minute block), outage, invalid JSON, live product changes, images, settings, admin-only access. <br>**Modes:** hybrid answers simple turns locally and uses the AI interpretation only when unsure (counted in `ai_usage`); local mode never calls. <br>**Keys:** the dedicated key is the only one sent, and **neither key appears** in API responses, the database or server logs. <br>**Privacy:** phone, e-mail, address and name are masked before reaching the provider. <br>**Image index lifecycle (`ai-index.test.mjs`):** new product, changed color image, image replaced behind the same URL, hidden or deleted product. |
| AI evaluation (public catalog) | `node --import ./tests/helpers/register-ts.mjs scripts/ai-lab/eval.mjs --mode=local\|hybrid\|enhanced\|all --set=dev\|holdout\|all` | See section 3 | Dev set (131 scenarios), frozen holdout set (46), real storefront screenshots |

## 2. Datasets
- **Dev set** (used for tuning): 30 single-turn, 20 multi-turn context, 30 synthetic image composites, 3 special scenarios, plus:
  - **15 harder Tunisian conversations:**
    - typos in product names, typos with Arabic-script price words, mixed French;
    - "w l …?" follow-ups, "c cher chwaya", cheaper without a product, "fama couleur o5ra?";
    - "hedhi" without context, two products in one message, two products then "loula";
    - an order with a name and phone (never echoed back), "ey" after a price, off-topic, Arabic quantity, budget ("montre ta7t N dt").
  - **33 real-screenshot scenarios.**
- **Holdout set (never used for tuning):** `scripts/ai-lab/datasets/holdout.mjs` (`holdout-v1`), with its own seed and phrasings.
  - Contents: 16 single-turn, 7 context, 6 hard and 6 image scenarios, plus 11 real screenshots.
  - **Rule:** holdout failures are documented, never fixed by editing the set or adding its exact phrasings. Fixes are made on the dev set, and the holdout shows whether they generalize. The report prints the file's SHA-256.
- **Real website screenshots (not composites):** `scripts/ai-lab/capture-screenshots.mjs` captures the actual storefront with headless Chrome, using the local lab build and the public catalog. 44 pages:
  - **Devices:** 1366×768, 1920×1080, iPhone 390×844 @2×, Android 412×915 @2.6×.
  - **Pages:** product pages, color-variant pages, look-alike pairs, the shop listing and the homepage.
  - **Variants:** full page, cropped to the photo area, and low-resolution JPEG.
  - **Roles:**
    - **outdated price:** the price is changed in the eval database after capture;
    - **unavailable color:** the color shown is marked unavailable after capture;
    - **deleted product:** the product is deleted after capture;
    - **listing:** several products are visible.
  - **Split:** every 4th page is holdout.

## 3. Measured results (local mode, $0, no AI calls), 2026-11-30
Reports: `docs/ai/evals/eval-2026-11-30-local-dev.md` and `eval-2026-11-30-local-holdout.md` (+ `.json` with every reply).

| | Dev | Holdout (frozen) |
|---|---|---|
| Scenarios passed | **114/131 (87 %)** | **37/46 (80 %)** |
| Darija / French / Arabic single-turn | 30/30 | 15/16 |
| Multi-turn context | 20/20 | 6/7 |
| Harder conversations | 14/15 | 3/6 |
| Synthetic images | 26/30 | 6/6 |
| **Real website screenshots** | **21/33 (64 %)** | **7/11 (64 %)** |
| Product identification (checks) | 85 % | 83 % |
| **Wrong-product answers** | **0** (0/55 confident image claims, 0 text, 0 deleted product) | **0** (0/15, 0, 0) |
| Validator | 100 % | 100 % |
| Naturalness measures | language match 100 %, emojis 0, robotic phrases 0, avg 14 words | same |
| Latency | text p50 100 ms · image p50 0.6 s, p95 0.83 s | similar |

**Real screenshots are much harder than composites.** Reasons:
- the product page carousel often shows a lifestyle photo or a **blurred sold-out color** (the site blurs unavailable colors);
- low-resolution captures and look-alike frames.

Local matching then answers "which one?" or "not found", **never a wrong product**. A stricter rule for small images turned the only wrong confident match into a confirmation question. In all of these the **product name is visible on the page**. Reading it is exactly the hybrid mode's AI image step, which has not been measured yet (no key).

Holdout failures, documented and not tuned on:
- "fama X lawn noire?" with an ambiguous name;
- "sawarli" (show me);
- two products when one name is ambiguous ("Miu Miu");
- "barcha 3lia" objection;
- Arabic "which colors?" follow-up;
- 4 screenshots.
- **Naturalness issue:** "bghit nchouf X" ("I want to see X") is read as an order, so the reply asks for name and phone too early. To be fixed on the dev set and confirmed on holdout-v2.

### Not measured yet
- **Hybrid and AI-enhanced modes (real Gemini):** naturalness, AI image reading on real screenshots, model latency, tokens, quota use. **No `AI_SALES_GEMINI_API_KEY` is configured locally.** Run `eval.mjs --mode=all --set=all` once it is added (paced under free-tier limits; stops and reports if the quota runs out).
- **Screenshots from customers' own phones** (other apps, Instagram stories, photos of screens).
- Human rating of naturalness: the reports include sample replies for review.
- **Not production-ready:** the evidence is a local prototype on synthetic conversations and locally rendered pages.

## 4. Acceptance gates for the next steps
| Gate | Criterion |
|---|---|
| Hybrid eval (real Gemini) | ≥ 90 % scenario pass on dev **and** holdout, 0 wrong-product answers, 100 % validator pass, owner rates ≥ 90 % of a ≥ 50-reply sample "natural", ≤ 1.5 API requests per conversation |
| Real screenshots | ≥ 80 % identified or correctly clarified on the storefront set (hybrid), and ≥ 50 owner-provided screenshots with 0 wrong confident matches |
| Quota safety | No request beyond the configured limits. Quota exhaustion and an invalid key always yield a verified local reply |
| Regression | `npm test` + `npm run test:integration` green |
