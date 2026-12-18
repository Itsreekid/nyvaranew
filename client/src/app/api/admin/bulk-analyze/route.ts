import { NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize } from '@/lib/auth';

/** Retired endpoint (admin only). Kept to return a clear message. */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  return NextResponse.json({ error: 'Use scripts/backfill-morphology.mjs for dry-run or approved backfill.' }, { status: 410 });
}

export const POST = GET;
