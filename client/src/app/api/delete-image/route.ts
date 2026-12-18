import { NextResponse } from 'next/server';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getR2Client } from '@/lib/r2';
import { ADMIN_ONLY, authorize } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST: admin only. Delete an image object from the public R2 bucket. */
export async function POST(request: Request) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json().catch(() => ({}));
    const { url } = body;

    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'Missing or invalid url' }, { status: 400 });
    }

    const bucket = process.env.R2_BUCKET_NAME;
    const publicBase = process.env.R2_PUBLIC_URL || 'https://pub-96ecbfcde03642529999eddf062d31f5.r2.dev';

    if (!bucket) {
      return NextResponse.json({ error: 'R2_BUCKET_NAME is not configured' }, { status: 500 });
    }

    // Extract key from url
    if (!url.startsWith(publicBase)) {
        return NextResponse.json({ error: 'Invalid url for this bucket' }, { status: 400 });
    }
    const key = decodeURIComponent(url.slice(publicBase.length).replace(/^\/+/, ''));
    // Only product media folders may be deleted. No traversal, no other prefixes.
    const prefix = process.env.R2_KEY_PREFIX || 'nyvarastore';
    if (key.includes('..') || !/^(?:products|gallery|colors)\//.test(key.startsWith(prefix + '/') ? key.slice(prefix.length + 1) : key)) {
      return NextResponse.json({ error: 'Invalid url for this bucket' }, { status: 400 });
    }

    const command = new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    });

    await getR2Client().send(command);

    return NextResponse.json({ success: true, key });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to delete image';
    console.error('[delete-image] Error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
