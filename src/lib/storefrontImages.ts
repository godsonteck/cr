import { getResponsiveImage } from './productImages';

export const DEFAULT_HERO_IMAGE = '/hero-1600.webp';

export const HERO_IMAGE_SRCSET =
  '/hero-640.webp 640w, /hero-960.webp 960w, /hero-1280.webp 1280w, /hero-1600.webp 1600w';

export const HERO_IMAGE_SIZES =
  '(max-width: 639px) calc(100vw - 2rem), (max-width: 1279px) calc(100vw - 3rem), 1232px';

// The mobile hero is rendered in a 4:3 frame (desktop stays 16:9), so object-cover
// would crop the 16:9 files down to a fraction of their pixels. These variants are
// pre-cropped to 4:3 and only requested below the sm breakpoint.
export const HERO_IMAGE_MOBILE_SRCSET = '/hero-720.webp 720w, /hero-1080.webp 1080w';
export const HERO_IMAGE_MOBILE_SIZES = 'calc(100vw - 2rem)';

export const isInlineImageData = (value: unknown): boolean =>
  typeof value === 'string' && value.startsWith('data:image/');

export const getHeroImageSource = (
  heroImage?: string,
): { src: string; srcSet?: string; sizes?: string; mobileSrcSet?: string; mobileSizes?: string } => {
  const value = heroImage?.trim();
  // Legacy admin uploads were saved as base64 data URLs. They bloat /api/settings
  // and cannot be discovered by the browser early, so serve the optimized static
  // hero in that case (and for the built-in hero).
  if (!value || isInlineImageData(value) || value.startsWith('/hero-')) {
    return {
      src: '/hero-1280.webp',
      srcSet: HERO_IMAGE_SRCSET,
      sizes: HERO_IMAGE_SIZES,
      mobileSrcSet: HERO_IMAGE_MOBILE_SRCSET,
      mobileSizes: HERO_IMAGE_MOBILE_SIZES,
    };
  }

  return getResponsiveImage(value, {
    widths: [640, 960, 1280],
    sizes: HERO_IMAGE_SIZES,
    quality: 74,
    fallbackWidth: 1280,
  });
};
