import { NextRequest } from 'next/server';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { META_SCOPES, metaConfigStatus, redirectUri, webhookUrl } from '@/lib/ai/channels/meta';
import { listAccounts } from '@/lib/ai/channels/service';

export const dynamic = 'force-dynamic';

/** GET: admin only. Meta configuration checklist (booleans only, never values), URLs to paste, connected accounts. */
export async function GET(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const origin = request.nextUrl.origin;
    let accounts: unknown[] = [];
    let tablesReady = true;
    try { accounts = await listAccounts(); } catch { tablesReady = false; }
    return privateJson({ data: { config: { ...metaConfigStatus(), tablesReady }, webhookUrl: webhookUrl(origin), redirectUri: redirectUri(origin),
      scopes: META_SCOPES, accounts } });
  } catch (err) { return serverError('GET /api/ai/channels', err); }
}
