export const isSupabaseStorageImage = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && url.hostname.endsWith('.supabase.co')
      && url.pathname.includes('/storage/v1/object/');
  } catch {
    return false;
  }
};

export const isRenderableProductImage = (value: unknown): value is string =>
  typeof value === 'string' && (value.startsWith('data:image/') || /^https:\/\//.test(value));

export const productImageUrls = (images: unknown[]): string[] =>
  Array.from(new Set(images.filter(isRenderableProductImage)));

const PRODUCT_IMAGE_WIDTHS = [240, 320, 400, 480, 560, 640, 800];

const buildSupabaseRenderUrl = (
  value: string,
  width: number,
  quality: number,
  format?: 'webp',
): string | null => {
  try {
    const url = new URL(value);
    if (
      !url.hostname.endsWith('.supabase.co')
      || !url.pathname.startsWith('/storage/v1/object/public/')
      || !/\.(jpe?g|png|webp)$/i.test(url.pathname)
    ) {
      return null;
    }
    const renderPath = url.pathname.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
    const params = new URLSearchParams();
    params.set('width', String(width));
    params.set('quality', String(quality));
    if (format) params.set('format', format);
    return `${url.origin}${renderPath}?${params.toString()}`;
  } catch {
    return null;
  }
};

interface ResponsiveImageOptions {
  widths: number[];
  sizes: string;
  quality?: number;
  fallbackWidth?: number;
}

export const getResponsiveImage = (
  value: string,
  { widths, sizes, quality = 64, fallbackWidth = 640 }: ResponsiveImageOptions,
): { src: string; srcSet?: string; sizes?: string } => {
  const fallback = buildSupabaseRenderUrl(value, fallbackWidth, quality);
  if (!fallback) return { src: value };
  const srcSet = widths
    .map(width => {
      const transformed = buildSupabaseRenderUrl(value, width, Math.max(50, quality - 2), 'webp');
      return transformed ? `${transformed} ${width}w` : null;
    })
    .filter((entry): entry is string => Boolean(entry))
    .join(', ');
  return srcSet ? { src: fallback, srcSet, sizes } : { src: value };
};

export const getResponsiveProductImage = (
  value: string,
  sizes: string,
): { src: string; srcSet?: string; sizes?: string } =>
  getResponsiveImage(value, {
    widths: PRODUCT_IMAGE_WIDTHS,
    sizes,
    quality: 64,
    fallbackWidth: 640,
  });

export { isR2Image, isValidProductImageUrl } from './r2Upload';
