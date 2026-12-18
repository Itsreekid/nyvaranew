# NYVARA AI Sales Agent — Meta Setup Guide

Researched 2026-11-27 from developers.facebook.com and provider documentation. Meta changes these products often, and several points below were inconsistent across sources. **Every item marked ⚠ VERIFY must be re-checked in the official docs and the App Dashboard on setup day.** No account, app or number has been created or changed by this audit.

Official references:
- Instagram messaging (Instagram Login): https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api
- Instagram Messaging (Messenger Platform): https://developers.facebook.com/docs/messenger-platform/instagram
- Instagram app review (own business): https://developers.facebook.com/documentation/business-messaging/instagram-messaging/app-review/apps-for-your-own-business
- Messenger Platform changelog: https://developers.facebook.com/docs/messenger-platform/changelog
- WhatsApp pricing: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- WhatsApp Coexistence onboarding: https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users

> **POSTPONED (owner decision, 2026-11-29).** Meta messaging, OAuth, webhooks and WhatsApp are out of scope until the AI engine is proven in the AI Lab. This guide is kept for later. Nothing here is implemented or connected.
>
> **Earlier MVP note (2026-11-29).** Connections are made by the owner from **AI Sales Center → Connexions** using official mechanisms only: **Facebook Login for Business** (OAuth: choose the Page; the linked Instagram professional account comes through the Page) for Messenger + Instagram, and **WhatsApp Embedded Signup with Coexistence** (or a system-user token entered manually) for WhatsApp. Tokens are stored encrypted (`AI_TOKEN_ENCRYPTION_KEY`). Nothing is connected until (1) the security release is verified in production and (2) the owner explicitly approves. The first connection uses the Meta app in **development mode with app-role test accounts**. Every channel starts in mode `off`, then `receive_only`.

---

## 1. Prerequisites (owner actions)
1. **Meta Business portfolio** (Business Manager) that owns the NYVARA Facebook Page and Instagram professional account. Complete **Business Verification** (legal name, address, documents). It is required for WhatsApp production limits and usually for Advanced Access.
2. The Instagram account must be **Professional (Business)** and linked to the Facebook Page (needed for the Messenger-Platform route).
3. Instagram app → Settings → Privacy → Messages → **"Allow access to messages"** (connected tools) enabled. ⚠ VERIFY the exact menu label.
4. A **privacy policy URL** on nyvara.net that covers chat data, the AI assistant, retention and deletion. Plus a **data-deletion instructions URL or callback**. Both are required for App Review.
5. Two-factor auth on every admin account of the Business portfolio.

## 2. Meta app
- Create **one app of type "Business"** in developers.facebook.com owned by the NYVARA Business portfolio. Add products: **Webhooks**, **Messenger**, **Instagram**, **WhatsApp**.
- One webhook callback URL for all three: `https://nyvara.net/api/ai/webhooks/meta`. Verify token = random 32+ chars in `META_WEBHOOK_VERIFY_TOKEN`.
- **App Secret** → `META_APP_SECRET`. Used for `X-Hub-Signature-256` verification of every POST. If Instagram uses the *Instagram Login* product, it has its **own Instagram app secret** → `META_IG_APP_SECRET`. ⚠ VERIFY which secret signs Instagram webhooks for the chosen setup.
- Graph API version: pin a current version in `META_GRAPH_VERSION` (the existing CAPI code uses `v19.0`, which may be past its support window ⚠ VERIFY).

## 3. Instagram DMs — choose one route
| Route | Permissions | Pros | Cons |
|---|---|---|---|
| **A. Instagram API with Facebook Login (Messenger Platform)** — recommended | `instagram_basic`, `instagram_manage_messages`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement` (⚠ VERIFY exact set) | Same Page token and webhook object model as Messenger, one adapter pattern, Conversations API for history | Requires a linked Facebook Page |
| B. Instagram API with Instagram Login | `instagram_business_basic`, `instagram_business_manage_messages` | No Page needed | Separate token type and secret. A community report describes inbound DM webhooks missing while the Conversations API saw them, so a reconciliation poll is needed. |

Webhook fields (IG): `messages`, `messaging_postbacks`, `messaging_seen`, `messaging_reactions`, `messaging_referrals` (+ `message_echoes` where offered ⚠ VERIFY field naming per route).

## 4. Facebook Messenger
- Permissions: `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list`.
- Subscribe the Page to the app (`POST /{page-id}/subscribed_apps` with fields `messages, messaging_postbacks, message_echoes, message_deliveries, message_reads, messaging_referrals`).
- Token: generate a **long-lived Page access token** from a System User in Business Settings with the Page assigned (it does not expire when created from a system user ⚠ VERIFY). Store it as `META_PAGE_ACCESS_TOKEN`.

## 5. App Review and access level
- Messaging **real customers** (people without a role on the app) normally requires **Advanced Access** for the messaging permissions, which means App Review with a screencast of the inbox, the human escalation path and the data use. Meta has specific review paths for "apps for your own business" ⚠ VERIFY whether Standard Access is enough for a business messaging its own customers on its own assets.
- Instagram requires an **escalation path to a human agent** in the experience. The AI Sales Center inbox and takeover provide it, and it must be shown in the review video.
- **Human Agent feature/tag:** lets a *human* reply after the standard window (docs state up to **7 days** after the user's last message; one page says "outside the 24-hour window" ⚠ VERIFY). It must **only** be used for human-authored messages. NYVARA's outbox enforces this (AI rows can never carry the tag).
- Development: before review, test with app-role accounts only (admins, developers, testers).

## 6. Messaging windows (enforced at send time)
| Channel | Free-form window | Outside window |
|---|---|---|
| Messenger | 24 h after the user's last message | Message tags only (`HUMAN_AGENT` ≤ 7 days, human only). **No AI sends.** |
| Instagram | 24 h | `HUMAN_AGENT` (human only, ≤ 7 days ⚠ VERIFY). **No AI sends.** |
| WhatsApp | 24 h customer service window after the user's last message | **Approved templates only** (utility/marketing), each charged. The AI never sends templates automatically in the MVP. |

## 7. WhatsApp Business Platform (Cloud API)
### 7.1 Important constraint
The owner's existing WhatsApp Business number **must not be migrated or disconnected without explicit approval.** Two paths:

| Path | What happens to the existing number | Notes |
|---|---|---|
| **Coexistence** (onboard the WhatsApp Business *app* number to Cloud API) | The number stays usable in the phone app. Messages are mirrored to the API (`smb_message_echoes` for messages typed in the app). Optional history sync (sources say ~6 months / 180 days of 1:1 chats, groups excluded, start within 24 h of consent ⚠ VERIFY). | Linked companion devices are unlinked on onboarding, and only supported ones can be re-linked. Per-number throughput is limited (provider docs: ~20 msg/s). **Some countries are not eligible ⚠ VERIFY Tunisia (+216) eligibility.** It is done through **Embedded Signup**, which needs a Tech Provider app or a Solution Partner/BSP that supports Coexistence. |
| **New dedicated number** on Cloud API | The existing number is untouched. Customers must be told a new number. | Simplest and lowest risk technically, but splits customer conversations across two numbers. |
| Full migration of the existing number to API-only | The app stops working on the phone for that number | **Not recommended. Requires explicit owner approval.** |

**Recommendation:** first check Coexistence eligibility for +216 and whether NYVARA can run Embedded Signup itself (Tech Provider onboarding) or needs a BSP. Until that is resolved, launch Instagram and Messenger first and keep WhatsApp in receive-only on a test number.

### 7.2 Setup
1. In the Meta app, the WhatsApp product creates or attaches a **WhatsApp Business Account (WABA)**.
2. Add the phone number (or Coexistence via Embedded Signup). Note the `phone_number_id` → `WHATSAPP_PHONE_NUMBER_ID` and `waba_id` → `WHATSAPP_WABA_ID`.
3. Create a **System User** (admin), assign the WABA, and generate a permanent token with `whatsapp_business_messaging` + `whatsapp_business_management` → `WHATSAPP_ACCESS_TOKEN`.
4. Subscribe the app to the WABA (`POST /{waba-id}/subscribed_apps`). Webhook fields: `messages` (inbound + `statuses`), plus `smb_message_echoes` / history fields for Coexistence ⚠ VERIFY names.
5. Display name approval, payment method on the WABA (for template charges), and business verification for messaging-limit tiers.
6. Media: inbound media arrives as an `id`. `GET /{media-id}` returns a short-lived URL that is downloaded **with the bearer token**, from the Meta host allow-list only.

### 7.3 Pricing (⚠ VERIFY on Meta's rate card for Tunisia)
- Meta bills **per delivered template message** by category (marketing, utility, authentication) and recipient country.
- Service replies (free-form within the 24 h window) were free since Nov 2024. **Third-party providers report an October 2026 change:** service-window pricing and free-utility-in-window rules were revised, and a monthly free tier of service messages was added. This could not be confirmed from Meta's own page in this audit. **The owner must confirm the current Tunisia rates before enabling WhatsApp auto-replies,** and the budget module tracks WhatsApp sends separately.
- Messenger and Instagram messaging via the API: no per-message Meta fee (⚠ VERIFY).

## 8. Conversation history import (authorized only)
- Messenger/Instagram: Conversations API (`GET /{page-id}/conversations?platform=instagram|messenger`, then `/messages`) with the Page token. Import only into NYVARA's own inbox, only for the owner's own Page/IG account, only as needed for context, under the stated privacy policy. Rate limits apply (⚠ VERIFY current limits). Import is an explicit admin action with a date range. Nothing is imported automatically.
- WhatsApp: only via Coexistence history sync (consent shown in the WhatsApp Business app). Otherwise there is no API history.
- Imported conversations are **not** used as training examples unless an admin selects and approves individual replies (redacted).

## 9. Rate limits and reliability
- The Graph API returns `X-App-Usage` / `X-Business-Use-Case-Usage` headers. The outbox reads them and backs off at > 80 %.
- WhatsApp throughput per number and per-user pair limits (avoid > 1 msg / 6 s to the same user ⚠ VERIFY).
- Webhooks: Meta retries failed deliveries with backoff and may disable a subscription after prolonged failure. The gateway must stay fast and available, so durable insert then 200.

## 10. Environment variables (names only, no values)
```
META_APP_ID=
META_APP_SECRET=
META_IG_APP_SECRET=              # only if Instagram Login route
META_WEBHOOK_VERIFY_TOKEN=
META_GRAPH_VERSION=              # e.g. v2x.0 — pin current
META_PAGE_ID=
META_PAGE_ACCESS_TOKEN=
META_IG_ACCOUNT_ID=
WHATSAPP_WABA_ID=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCESS_TOKEN=
```
Store them in Coolify's secret environment variables for **both** web and worker services. Never commit them. Rotate on staff changes. The existing `FB_CONVERSIONS_API_TOKEN` / `NEXT_PUBLIC_FB_PIXEL_ID` stay as they are.

## 11. Setup checklist
- [ ] Business verification complete
- [ ] IG professional account linked to the Page. Message access enabled.
- [ ] Privacy policy and data-deletion URL published
- [ ] Meta Business app created. Webhook verified against `/api/ai/webhooks/meta` (receive-only build).
- [ ] Messenger + IG permissions in dev mode, tested with app-role accounts
- [ ] Coexistence eligibility for +216 confirmed / path chosen for WhatsApp (owner decision)
- [ ] App Review submitted (screencast: inbox, AI label, human takeover, data deletion)
- [ ] Advanced Access granted
- [ ] Current Tunisia WhatsApp rates recorded in `ai_settings.budgets`
