# NYVARA AI Sales Agent — Database Plan (v1)

Status 2026-11-29: migration **`020-ai-lab.sql` written and tested locally** (embedded PostgreSQL, applied twice in tests = idempotent). **Not applied to production**: the owner applies it after approving the AI Lab deployment. Purely additive. **No existing table is modified.**

## Migrations
| File | Purpose | Rollback |
|---|---|---|
| `client/scripts/010-admin-auth.sql` | S0 admin sessions + login throttle | `rollback/010-admin-auth.down.sql` |
| `client/scripts/011-rate-limits.sql` | S0.1 `rate_limit_hits` (salted bucket keys, fixed windows) | `rollback/011-rate-limits.down.sql` |
| `client/scripts/020-ai-lab.sql` | AI engine + AI Lab tables below | `rollback/020-ai-lab.down.sql` (drops only `ai_*`) |

Apply (owner, after a backup):
```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f client/scripts/020-ai-lab.sql
```

## Tables in 020
| Table | Content | Notes |
|---|---|---|
| `ai_settings` | key → jsonb (`assistant`, `limits`, `vision`, `pricing`), version, updated_by | Missing rows fall back to code defaults. No secrets stored |
| `ai_examples` | approved customer message → ideal reply, tags, active | Owner-curated. Synthetic or redacted text only |
| `ai_usage` | One row per **AI Sales Agent** provider call. <br>• purpose: `reply` / `understand` / `vision_extract` / `vision_compare` / `models` <br>• `integration` = `sales_agent` <br>• model, tokens in/out/total/cached, latency <br>• status: `ok` / `error` / `quota` / `limited`, plus error kind <br>• estimated cost (µUSD) | Drives quota protection and the usage page. No message content and no key. Product image analysis (`GEMINI_API_KEY`) is not recorded here. <br>**Revision 2026-11-30, still unapplied:** the purpose check constraint is dropped and re-created idempotently (adds `understand`), and the `integration` column is added with `IF NOT EXISTS`. Safe on databases created by the earlier draft. |
| `ai_image_index` | product × color × image URL (main / color 1 / color 2 / gallery), sha256, **ternary gradient signatures at 4 center crops (jsonb)**, status | FK to `products` ON DELETE CASCADE. Unique `(product_id, image_url, color_key)`. **No vectors** |
| `ai_vision_cache` | sha256 + index version → recognition result (product/color IDs, confidence, steps) | Identification only. Prices are never cached |
| `ai_lab_conversations` | test conversation title, memory `state` jsonb, created_by, archived | **Playground only**, separate from future customer data |
| `ai_lab_attachments` | uploaded test images (normalized JPEG ≤ 1280 px, metadata stripped), sha256 | Served only to admins |
| `ai_lab_messages` | user/assistant messages, cards, verified images, diagnostics jsonb, client_request_id | Unique `(conversation_id, client_request_id, role)` = duplicate-request protection |

## Future (not created)
Customer channel tables (`ai_channel_accounts`, `ai_webhook_events`, `ai_contacts`, `ai_conversations`, `ai_messages`, `ai_jobs`, `ai_outbound_messages`) and `ai_order_drafts`. Their designs are kept in git history (previous version of this document) and will be revisited when channels and order drafts are scheduled.

## Retention (lab)
Lab conversations and images are kept until reset or deleted in the UI. `ai_usage` can be purged after 13 months. `ai_vision_cache` entries are invalidated automatically when the image index changes (version key).
