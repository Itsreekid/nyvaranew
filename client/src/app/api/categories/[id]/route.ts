import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { readCategoryConfig } from '@/lib/category-icons';
import { ADMIN_ONLY, authorize, isUuid } from '@/lib/auth';

/** PATCH: admin only. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Catégorie introuvable.' }, { status: 404 });
    const { name, homepage_config } = await req.json();
    if ((name !== undefined && (typeof name !== 'string' || !name.trim()))
      || (name === undefined && homepage_config === undefined)) {
      return NextResponse.json({ error: 'Nom ou réglages de catégorie requis.' }, { status: 400 });
    }
    const rename = name === undefined ? sql`` : sql`name = ${name.trim()},`;
    const rows = homepage_config !== undefined
      ? await sql`UPDATE categories SET ${rename}
          homepage_config = COALESCE(homepage_config, '{}'::jsonb)
            || (${sql.json(readCategoryConfig(homepage_config))}::jsonb - 'order')
          WHERE id = ${id}::uuid RETURNING id`
      : await sql`UPDATE categories SET name = ${name.trim()} WHERE id = ${id}::uuid RETURNING id`;
    if (!rows.length) return NextResponse.json({ error: 'Catégorie introuvable.' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    const error = err.code === '42703' ? 'Appliquez la migration des catégories pour enregistrer les réglages d’accueil.' : err.message;
    return NextResponse.json({ error }, { status: 500 });
  }
}

/** DELETE: admin only. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Catégorie introuvable.' }, { status: 404 });
    // Set category_id to null for products in this category before deleting it (one transaction)
    await sql.begin(async tx => {
      await tx`UPDATE products SET category_id = NULL WHERE category_id = ${id}::uuid`;
      await tx`DELETE FROM categories WHERE id = ${id}::uuid`;
    });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    const error = err.code === '42703' ? 'Appliquez la migration des catégories pour enregistrer les réglages d’accueil.' : err.message;
    return NextResponse.json({ error }, { status: 500 });
  }
}