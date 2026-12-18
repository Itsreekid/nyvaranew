import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ADMIN_ONLY, authorize, isUuid, privateJson, serverError } from '@/lib/auth';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** PATCH: admin only. { customer_text?, reply_text?, active? } */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const body = await request.json().catch(() => null);
    const text = (v: unknown) => (typeof v === 'string' && v.trim() && v.length <= 1000 ? v.trim() : undefined);
    const customer = text(body?.customer_text), reply = text(body?.reply_text);
    const active = typeof body?.active === 'boolean' ? body.active : undefined;
    const [row] = await sql`
      UPDATE ai_examples SET
        customer_text = coalesce(${customer ?? null}, customer_text),
        reply_text = coalesce(${reply ?? null}, reply_text),
        active = coalesce(${active ?? null}::boolean, active)
      WHERE id = ${id}::uuid RETURNING id, customer_text, reply_text, tags, active, created_at`;
    return row ? privateJson({ data: row }) : NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
  } catch (err) { return serverError('PATCH /api/ai/examples/[id]', err); }
}

/** DELETE: admin only. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    await sql`DELETE FROM ai_examples WHERE id = ${id}::uuid`;
    return privateJson({ success: true });
  } catch (err) { return serverError('DELETE /api/ai/examples/[id]', err); }
}
