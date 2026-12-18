import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, isUuid, privateJson, serverError } from '@/lib/auth';
import { LabError, processLabMessage } from '@/lib/ai/lab-store';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_UPLOAD = 15 * 1024 * 1024;

/**
 * POST: admin only. Send a test message (multipart: texts[] or text, optional image, requestId).
 * Synchronous: returns the stored user message + assistant reply with diagnostics.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const length = Number(request.headers.get('content-length') ?? 0);
    if (length > MAX_UPLOAD + 100_000) return NextResponse.json({ error: 'Image trop lourde.' }, { status: 413 });
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
    const requestId = String(form.get('requestId') ?? '');
    if (!REQUEST_ID.test(requestId)) return NextResponse.json({ error: 'requestId invalide.' }, { status: 400 });
    const texts = [...form.getAll('texts'), ...form.getAll('text')].filter((v): v is string => typeof v === 'string');
    const file = form.get('image');
    let image: Buffer | null = null;
    if (file && typeof file !== 'string') {
      if (file.size > MAX_UPLOAD) return NextResponse.json({ error: 'Image trop lourde (max 15 Mo).' }, { status: 413 });
      image = Buffer.from(await file.arrayBuffer());
    }
    const out = await processLabMessage({ conversationId: id, texts, image, requestId, adminUserId: auth.session.userId });
    return privateJson({ data: { user: out.user, assistant: out.assistant, duplicate: out.duplicate } });
  } catch (err) {
    if (err instanceof LabError) return NextResponse.json({ error: err.message }, { status: err.status });
    return serverError('POST /api/ai/lab/conversations/[id]/messages', err, "Erreur pendant le traitement du message.");
  }
}
