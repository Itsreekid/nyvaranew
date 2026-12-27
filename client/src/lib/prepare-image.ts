'use client';

/**
 * Turns any photo (straight from a phone, any size or shape) into a light web image, in the
 * browser, before it is uploaded: correct rotation, optional centred square crop, reduced size.
 * JPEG is used because the Meta catalog reads these files; the site itself serves AVIF/WebP.
 */
const MAX_SIDE = 1600;
const SMALL_ENOUGH = 400 * 1024;
const JPEG_QUALITY = 0.86;
const WEB_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

export const isImageFile = (file: File) => file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name);

/** Source rectangle and output size. Exported for tests. */
export function imagePlan(width: number, height: number, square: boolean, maxSide = MAX_SIDE) {
  const side = Math.min(width, height);
  const sw = square ? side : width, sh = square ? side : height;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  return {
    sx: Math.floor((width - sw) / 2), sy: Math.floor((height - sh) / 2), sw, sh,
    width: Math.max(1, Math.round(sw * scale)), height: Math.max(1, Math.round(sh * scale)),
  };
}

export async function prepareImage(file: File, square: boolean): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = await decode(url);
    const { naturalWidth: w, naturalHeight: h } = image;
    const plan = imagePlan(w, h, square);
    const unchanged = plan.width === w && plan.height === h;
    if (unchanged && file.size <= SMALL_ENOUGH && WEB_TYPES.has(file.type)) return file;

    const canvas = document.createElement('canvas');
    canvas.width = plan.width; canvas.height = plan.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Impossible de traiter cette photo sur cet appareil.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, plan.sx, plan.sy, plan.sw, plan.sh, 0, 0, plan.width, plan.height);

    // A cut-out picture (transparent background) stays PNG; every normal photo becomes JPEG.
    const type = file.type !== 'image/jpeg' && hasTransparency(canvas) ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, JPEG_QUALITY));
    if (!blob) throw new Error('Impossible de convertir cette photo.');
    const name = file.name.replace(/\.[^.]*$/, '') || 'photo';
    return new File([blob], `${name}.${type === 'image/png' ? 'png' : 'jpg'}`, { type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function decode(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Photo illisible sur cet appareil. Pour une photo iPhone (HEIC), envoyez-la depuis l’iPhone, ou choisissez Réglages > Appareil photo > Formats > Le plus compatible.'));
    image.src = url;
  });
}

function hasTransparency(canvas: HTMLCanvasElement): boolean {
  const sample = document.createElement('canvas');
  sample.width = sample.height = 64;
  const context = sample.getContext('2d');
  if (!context) return false;
  context.drawImage(canvas, 0, 0, 64, 64);
  const { data } = context.getImageData(0, 0, 64, 64);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}
