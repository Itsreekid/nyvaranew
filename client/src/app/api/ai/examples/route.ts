import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** GET: admin only. Approved Tunisian Darija response examples. */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const rows = await sql`SELECT id, customer_text, reply_text, tags, active, created_at FROM ai_examples ORDER BY created_at DESC LIMIT 200`;
    return privateJson({ data: rows });
  } catch (err) { return serverError('GET /api/ai/examples', err); }
}

/** POST: admin only. Add an approved example (synthetic or redacted text only). */
export async function POST(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json().catch(() => null);
    const customer = typeof body?.customer_text === 'string' ? body.customer_text.trim() : '';
    const reply = typeof body?.reply_text === 'string' ? body.reply_text.trim() : '';
    const tags = Array.isArray(body?.tags) ? body.tags.filter((t: unknown) => typeof t === 'string' && t.length <= 30).slice(0, 8) : [];
    if (!customer || !reply || customer.length > 1000 || reply.length > 1000) {
      return NextResponse.json({ error: 'Message client et réponse requis (max 1000 caractères).' }, { status: 400 });
    }
    const [row] = await sql`
      INSERT INTO ai_examples (customer_text, reply_text, tags, created_by) VALUES (${customer}, ${reply}, ${tags}, ${auth.session.userId})
      RETURNING id, customer_text, reply_text, tags, active, created_at`;
    return privateJson({ data: row }, { status: 201 });
  } catch (err) { return serverError('POST /api/ai/examples', err); }
}
