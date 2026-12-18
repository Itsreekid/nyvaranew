# Production database credential rotation (owner-executed)

**Why:** `client/check-db.js` contained the full production `DATABASE_URL` (user, password and Coolify host) in commit `252758e`. The file is fixed in the working tree, but the password is still in Git history and on GitHub (`origin`). **Treat it as compromised until it is changed.** Removing it from the code does not make it invalid.

Claude has **not** rotated anything, connected to production or rewritten history.

---

## 0. Before you start (5 min)
1. Check the GitHub repository visibility (`Itsreekid/nyvaranew` → Settings → General). **If it is or ever was public, rotate today.**
2. In Coolify open the PostgreSQL resource → **Configuration** and check **"Make it publicly available"**. It should be **off** (the leaked host is the internal container name, which is only reachable from the Coolify Docker network while the database is not public). If it is on, turn it off unless something external needs it.
3. Take a backup: Coolify → PostgreSQL resource → **Backups** → *Backup now* (or `pg_dump -Fc`). Verify that it completed.
4. Generate a new password **locally** (do not paste it into chats or tickets), e.g. PowerShell:
   ```powershell
   [Convert]::ToBase64String((1..36 | ForEach-Object { Get-Random -Maximum 256 })) -replace '[+/=]',''
   ```
   Use only letters and digits so it needs no URL-encoding in `DATABASE_URL`.

## 1. Rotation sequence (≈1 minute of possible errors, during a quiet hour)
Postgres checks the password **only when a connection is opened**. Connections that are already open keep working. The app pool (`max 10`, `idle_timeout 20s`) opens new connections continuously, so the gap between steps 2 and 3 must be short.

| Step | Where | Action |
|---|---|---|
| 1 | Coolify → **Application (web)** → Environment Variables | Edit `DATABASE_URL` and replace only the password part. **Save, do not redeploy yet.** If a worker or other service also uses the DB, prepare its variable the same way. |
| 2 | Coolify → **PostgreSQL resource** → Terminal (or `docker exec -it <pg-container> psql -U postgres`) | `ALTER USER postgres WITH PASSWORD '<new password>';` → expect `ALTER ROLE`. (Replace `postgres` with the user name from your current `DATABASE_URL` if different.) |
| 3 | Coolify → Application → **Restart** (or Redeploy) | The app now connects with the new password. |
| 4 | Coolify → PostgreSQL resource → Configuration | Update the **Postgres Password** field to the same new value so Coolify's own connection strings, health checks and backups keep working. *Changing this field alone does NOT change the password of an already-initialized database. Step 2 does that.* |
| 5 | Verify | Open the shop, open `/admin/login` and log in, place a test order flow up to the form (or a real low-value one you cancel), and check that Coolify backups still run. Check app logs for `[db] PostgreSQL connection FAILED`. |

**If something breaks:** run `ALTER USER postgres WITH PASSWORD '<old password>';` in the PostgreSQL terminal and restart the app. The old value is still in your Coolify history and in the leaked commit.

## 2. After rotation
- Look for unknown connections: in psql, `SELECT usename, client_addr, backend_start FROM pg_stat_activity;`. If logging is enabled, check the Postgres logs for connections from unexpected addresses since the date of commit `252758e`.
- **Recommended hardening (separate change):** run the application with a dedicated, non-superuser role instead of `postgres`. Note: the app currently runs DDL at runtime (`lib/homepage-settings.ts` `CREATE TABLE IF NOT EXISTS / ALTER TABLE`, `scripts/migrate-checkout.mjs`), so the new role must own those tables. Plan this together with Stage S0 deployment or later.
- **Git history (optional, owner decision):** after rotation the leaked value is useless, so rewriting history is not required. If you still want it gone: `git filter-repo --path client/check-db.js --invert-paths` (or BFG) on a fresh mirror clone, force-push **all** branches (`main`, `dev`, `ai-image-scan`, `ci-sync-7bb12f`), ask GitHub Support to purge cached views, and have every collaborator re-clone. This is destructive and was **not** done.
- Enable **GitHub secret scanning + push protection** (repo → Settings → Code security).
- Enable the local pre-commit hook once per clone: `git config core.hooksPath .githooks`.

## 3. Other credentials
The full history scan (`npm run check:secrets:history`, all 4 remote branches) found **no other committed secrets**: no Gemini, OpenRouter, R2, Cosmos, Meta, GitHub, JWT or private-key material. Only the database URL above. Values stored only in Coolify environment variables cannot be audited from the repository. Rotate any of them that were ever shared outside Coolify (chat, screenshots, other machines):

| Secret | Where to rotate | After rotating |
|---|---|---|
| `COSMOS_API_TOKEN` | Cosmos dashboard | Update Coolify env, restart |
| `GEMINI_API_KEY` | Google AI Studio / Cloud console → API keys (restrict the key to the Generative Language API) | Update env, restart |
| `OPENROUTER_API_KEY` | openrouter.ai → Keys | Update env, restart |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | Cloudflare → R2 → Manage API tokens (scope to the one bucket, Object Read & Write) | Update env, restart |
| `FB_CONVERSIONS_API_TOKEN` | Meta Events Manager → dataset → Settings → Conversions API → Generate access token | Update env, restart |
| `ADMIN_AUTH_PEPPER` (new) | Generate like the password above | Changing it only resets login-throttle counters |
