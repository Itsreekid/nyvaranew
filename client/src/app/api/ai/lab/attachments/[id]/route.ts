import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, isUuid, serverError } from '@/lib/auth';
import { getAttachment } from '@/lib/ai/lab-store';

export const dynamic = 'force-dynamic';

/** GET: admin only. Image uploaded in an AI Lab conversation (private, never public). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const row = await getAttachment(id);
    if (!row) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    return new NextResponse(new Uint8Array(row.bytes), {
      headers: { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (err) { return serverError('GET /api/ai/lab/attachments/[id]', err); }
}
