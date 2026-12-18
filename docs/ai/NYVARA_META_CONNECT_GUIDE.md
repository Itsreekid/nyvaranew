# Connect the AI salesperson to Messenger and Instagram

After the deploy, connecting takes one click: **AI Sales Center → Canaux (Meta) → Connecter Facebook & Instagram**. The same steps appear in that tab, with the two URLs to copy.

Before that click works, a Meta app and four Coolify variables are needed (steps 1–5, done once).

## 1. Business Suite (5 min)
- The NYVARA Facebook Page and the Instagram account must belong to your **Meta Business portfolio**.
- The Instagram account must be **professional** and **linked to the Page**.
- In the Instagram app, go to **Settings → Messages** and turn on **"Allow access to messages"** for connected tools.

## 2. Create the Meta app (10 min)
1. Go to https://developers.facebook.com/apps → **Create app** → type **Business**, attached to the NYVARA portfolio.
2. Add the products **Messenger**, **Instagram** and **Facebook Login for Business**.
3. **Facebook Login for Business → Settings → Valid OAuth redirect URIs:** paste the **OAuth callback URL** shown in the Canaux tab (`https://nyvara.net/api/ai/meta/callback`).
4. Recommended: **Facebook Login for Business → Configurations → Create**, with these permissions:
   - `pages_show_list`, `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`;
   - `instagram_basic`, `instagram_manage_messages`, `business_management`.

   Put its ID in `META_LOGIN_CONFIG_ID`.

## 3. Coolify variables, then redeploy

| Variable | Value |
|---|---|
| `META_APP_ID` | App → Settings → Basic → App ID |
| `META_APP_SECRET` | App → Settings → Basic → App secret |
| `META_WEBHOOK_VERIFY_TOKEN` | A long password you invent (example: 40 random characters) |
| `AI_TOKEN_ENCRYPTION_KEY` | Another long secret you invent. **Never change it after connecting**, or reconnect the page. |
| `META_LOGIN_CONFIG_ID` | Optional, from step 2.4 |
| `META_GRAPH_VERSION` | The version shown in the app dashboard (default v23.0) |

Also apply database migration `022-ai-channels.sql`, after 020 and 021 (see the security release checklist).

## 4. Webhook (5 min)
1. In the app, go to **Messenger → Settings → Webhooks**:
   - **Callback URL:** the **Webhook URL** from the Canaux tab (`https://nyvara.net/api/ai/webhooks/meta`).
   - **Verify token:** the same value as `META_WEBHOOK_VERIFY_TOKEN`.
   - Subscribe to `messages`, `messaging_postbacks` and `message_echoes`.
2. Do the same in **Instagram → Webhooks**: same URL, same token, field `messages`.

## 5. Connect (1 click)
1. In **AI Sales Center → Canaux (Meta)**, every line of the checklist should be green.
2. Click **Connecter Facebook & Instagram**. A Facebook window opens: pick the NYVARA Page and its Instagram account, then validate. The window closes by itself.
3. The page and Instagram appear in **Lecture seule**: messages are saved in **Messages**, and nothing is sent to customers.

## 6. Test with your own account
- While the Meta app is in **development mode**, Meta only delivers to people with a role on the app (you and your team).
- Switch the page to **IA répond**, then message the page from your personal account, for example "slm, b9adeh …?".
- Check the conversation in **AI Sales Center → Messages**.

## 7. Open it to customers
1. Request **Advanced Access** (App Review) for `pages_messaging` and `instagram_manage_messages`, with a short video showing:
   - a customer conversation;
   - "Reprendre la main" (human takeover) in the Messages tab;
   - an order validated in Commandes IA.
2. Once approved, switch the app to **Live**.

## How it behaves
- **Human pace:** "typing…", then a reply after 10–20 s, then the next message 2–6 s later. Messages a customer sends in a row are answered together.
- **Human takeover:** if someone on the team replies from **Business Suite** or the Instagram app, the AI goes quiet for that customer for 12 h. In **Messages** you can also click **Reprendre la main** or **Rendre à l'IA**, and reply from there.
- **Meta's 24-hour rule:** the AI only answers within 24 h of the customer's last message.
- **Orders:** orders go to **Commandes IA** (Brouillon mode) and get the **IA** badge in Commandes.
- **Facts:** prices, stock and colors are always read live from the database. Customer details are never sent to Gemini.
- **Security:**
  - Page tokens are stored encrypted.
  - Every webhook call is verified with Meta's signature (`X-Hub-Signature-256`).
  - Disconnecting erases the token and the webhook subscription.
