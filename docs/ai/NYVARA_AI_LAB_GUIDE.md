# AI Lab: how to run and test the assistant locally

Everything runs on your PC: a separate local database, the public NYVARA catalog, no production access, no messages to customers.

## 1. One-time setup
1. Node.js 22.6+ (or newer LTS) installed. From `client/`: `npm install`.
2. Optional (for the hybrid and AI-enhanced modes): create `client/.env.local` with **the Sales Agent's own key**:
   ```
   AI_SALES_GEMINI_API_KEY=your-dedicated-free-gemini-key
   ```
   - The file is gitignored.
   - Use a key created for the AI Sales Agent only, ideally in a **separate Google AI Studio project** so its quota is separate from the product-analysis key. Google applies free-tier quotas per project, not per key.
   - The existing `GEMINI_API_KEY` (admin product image analysis) is **never** used by the assistant, and there is **no fallback** to it.
   - Without the dedicated key, or if it is invalid or exhausted, the assistant runs on **local intelligence**: verified replies and local image matching.
3. Snapshot of the public catalog (prices, colors, photos; about 1.5 GB of photos):
   ```
   node scripts/ai-lab/fetch-public-catalog.mjs
   ```
   Re-run it whenever you want fresh public data.

## 2. Start the lab
```
node scripts/ai-lab/dev.mjs
```
- The first start creates the local DB (`client/.ai-lab-data/pg`), loads the catalog, builds the image index (a few minutes) and creates a local admin.
- The local admin password is in `client/.ai-lab-data/lab-admin.txt`.
- Open http://localhost:3200/admin/login, log in, then go to **AI Sales Center**.
- Stop it with **Ctrl+C**. Ctrl+C also restores `tsconfig.json` and `AGENTS.md`, which `next dev` rewrites. If the process was killed another way, run `git checkout -- client/tsconfig.json client/AGENTS.md`.

## 3. Processing modes (Configuration IA → Mode de traitement)

| Mode | What calls the AI | When to use |
|---|---|---|
| **Intelligence locale** | Nothing ($0, instant) | No key, quota exhausted, or maximum privacy |
| **Hybride économique** (default, recommended candidate) | Only when it helps (see below) | Normal use |
| **IA renforcée** | Every reply is rewritten by the AI | Most natural replies, most quota used |

In Hybride économique mode, simple, clearly understood turns are answered locally: price, colors, stock, delivery, payment, greetings. The AI is called only for:
- messages local understanding is unsure about, such as spelling mistakes in names or unknown wording. The AI interprets the message, then the database facts are resolved locally;
- open-ended sales turns: price objections, cheaper or other models, several products, specifications;
- images the local matcher cannot identify confidently. The AI reads the visible product name and compares candidates.

In every mode:
- prices, stock, colors and links come from the database and are re-read live, including after an image is recognized;
- every AI reply is validated before it is sent. Unverified prices, discounts, colors, stock claims, links, phone numbers, delivery promises or specifications are blocked and replaced by the verified reply;
- customer phone numbers, e-mails, addresses and names are masked before anything is sent to the provider.

## 4. What to test
- **Tester l'assistant:** write like a customer, for example:
  - "Slm bellehi soum?", "Fama menha noire?", "b9adeh X w Y?", "fama ar5es?", "fama couleur o5ra?", "Livraison l Ariana?";
  - Arabic script ("بقداش …؟") or French.

  You can also upload or paste (Ctrl+V) real screenshots or photos.
  - **Layout:** the conversation list and the diagnostics panel can be hidden to give the chat more room. Diagnostic sections fold. Click any image to enlarge it.
  - **Diagnostics:** click any assistant reply to see the mode and the reason for its decision, the intent, the AI interpretation (if used), the product and color found, image candidates and confidence, the verified database facts, tools, context, API calls, tokens, estimated cost, latency, and validation problems.
- **Configuration IA:**
  - mode;
  - whether the dedicated key is configured (its value is never shown);
  - model ("Charger les modèles" lists what the key can use);
  - communication style;
  - request limits (free-tier protection);
  - image-matching thresholds.
- **Exemples approuvés:** model answers in your style.
- **Usage & index images:** Sales Agent quota state, requests, tokens, latency, errors, and the image index.
  - **Sync:** the sync button also re-verifies images replaced behind the same URL.
  - **Scope:** product-analysis usage is not counted here.

⚠ The free Gemini tier may use what you send to improve Google products. Use **fictitious conversations only** and public catalog information.

## 4b. Orders and vocabulary (v1.1, migration 021)
- **Orders in the conversation:** the customer says "nheb nekhou…" (or "ey" to "n7adherlek?"). The assistant asks for the color (if several), then name, phone, governorate and address, in any order and several per message. It shows a summary with the verified total and waits for "ey" / "nconfirmi". "annuler" / "la5ater" cancels. These steps are answered locally: customer details are never sent to Gemini.
- **Configuration IA → Commandes dans la conversation:**
  - **Brouillon** (default): the order waits in **Commandes IA**. "Créer la commande" creates it with the website's rules (price, color, stock).
  - **Création directe:** the order goes straight into Commandes.
  - **Désactivé:** no orders are taken in the conversation.
- **Vocabulaire:** words the assistant did not understand appear as suggestions. Choose their meaning and click Valider: from then on they are understood locally, at $0. You can also add words or product nicknames ("nadharet el star" → a product) directly.

## 5. Measure
```
# Real storefront screenshots (lab server running): actual pages at 4 device resolutions
node scripts/ai-lab/capture-screenshots.mjs

# Evaluation: --mode=local|hybrid|enhanced|all  --set=dev|holdout|all
node --import ./tests/helpers/register-ts.mjs scripts/ai-lab/eval.mjs --mode=local --set=all
node --import ./tests/helpers/register-ts.mjs scripts/ai-lab/eval.mjs --mode=all --set=all   # needs AI_SALES_GEMINI_API_KEY; paced for the free tier
```
- **Reports** go to `docs/ai/evals/`, one per mode and set, plus `eval-<date>-comparison.md`. They cover:
  - accuracy by category;
  - product, color and screenshot accuracy;
  - wrong-product answers;
  - naturalness measures;
  - API requests per conversation, tokens, latency, and the cost per 1,000 conversations if paid;
  - failures and sample replies.
- **Quota:** a Gemini run stops early, and says so, if the provider reports quota exhaustion.
- **Holdout rule:** `scripts/ai-lab/datasets/holdout.mjs` and the "holdout" screenshots are **never used for tuning**. Fix problems on the dev set, then check that the holdout improves. When the holdout has been looked at too often, write a new version.
