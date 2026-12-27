'use client';

import { prepareImage } from '@/lib/prepare-image';

type PresignResponse = {
  uploadUrl: string;
  publicUrl: string;
  key: string;
};

type UploadFolder = 'products' | 'gallery' | 'colors';

/**
 * Upload a photo to Cloudflare R2. It is first cropped, resized and compressed in the browser
 * (see prepare-image.ts), so a raw phone photo can be sent as it is.
 */
export async function uploadImageToR2(
  original: File,
  folder: UploadFolder = 'products', requireSquare: boolean = true
): Promise<string> {
  const file = await prepareImage(original, requireSquare);

  const fileName = `${Date.now()}_${crypto.randomUUID()}.${getExtension(file)}`;

  // 1. Get pre-signed upload URL
  const presignRes = await fetch('/api/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, contentType: file.type, folder }),
  });

  if (!presignRes.ok) {
    const errorText = await presignRes.text();
    throw new Error(errorText || 'Unable to create upload URL');
  }

  const { uploadUrl, publicUrl } = (await presignRes.json()) as PresignResponse;

  // 2. Upload file directly to R2
  const uploadRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });

  if (!uploadRes.ok) {
    throw new Error(`R2 upload failed with status ${uploadRes.status}`);
  }

  return publicUrl;
}

function getExtension(file: File): string {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext && ext.length <= 5) return ext;
  switch (file.type) {
    case 'image/jpeg': return 'jpg';
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    case 'image/gif': return 'gif';
    default: return 'jpg';
  }
}

