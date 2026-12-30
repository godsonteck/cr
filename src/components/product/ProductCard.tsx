import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Product } from '../../types';
import { useWishlist } from '../../context/WishlistContext';
import { useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { Heart, Minus, Plus, ShoppingCart } from 'lucide-react';
import { getResponsiveProductImage, isRenderableProductImage } from '../../lib/productImages';

interface ProductCardProps {
  product: Product;
  mode?: 'beauty' | 'grocery' | 'auto';
  onQuickView?: (product: Product) => void;
  className?: string;
  imageSizes?: string;
}

// Card image width = card width minus its 1px border and p-2.5 (20px) padding.
// Matching this tightly avoids serving 480w/640w files for ~160-270px thumbnails.
const DEFAULT_IMAGE_SIZES = '(max-width: 639px) calc(50vw - 2.75rem), (max-width: 1023px) calc(33.33vw - 2.875rem), (max-width: 1280px) calc(25vw - 3.0625rem), 17rem';

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  mode = 'auto',
  onQuickView,
  className = '',
  imageSizes = DEFAULT_IMAGE_SIZES,
}) => {
  const navigate = useNavigate();
  const { isInWishlist, toggleWishlist } = useWishlist();
  const { addToCart, cartItems, updateQuantity } = useCart();
  const { showToast } = useToast();
  const { user } = useAuth();

  const isWholesaleUser = user?.isWholesale ?? false;
  const isFavorited = isInWishlist(product.id);
  const effectiveMode = mode === 'auto' ? (product.department === 'groceries' ? 'grocery' : 'beauty') : mode;
  const retailPrice = Number(product.price || 0);
  const wholesalePriceVal = product.wholesalePrice != null ? Number(product.wholesalePrice) : null;
  // The price shown and added to cart for this tier
  const price = (isWholesaleUser && wholesalePriceVal !== null) ? wholesalePriceVal : retailPrice;
  const originalPrice = product.originalPrice == null ? undefined : Number(product.originalPrice);
  const showWholesaleBadge = isWholesaleUser && wholesalePriceVal !== null;
  const parentId = product.listingParentId || product.id;
  const listingVariant = product.listingVariantId ? product.variants?.find(variant => variant.id === product.listingVariantId) : undefined;
  const cartItem = cartItems.find(item => item.product.id === parentId && (listingVariant ? item.selectedVariant?.id === listingVariant.id : !item.selectedOption && !item.selectedVariant));
  const cartQuantity = cartItem?.quantity || 0;

  const handleAddToCart = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (listingVariant || product.options?.length) {
      navigate(`/product/${product.seoSlug || parentId}${listingVariant ? `?variant=${encodeURIComponent(listingVariant.id)}` : ''}`);
      return;
    }
    // Use the correct price tier so cart totals and checkout reflect the right amount
    const cartProduct = showWholesaleBadge ? { ...product, id: parentId, price } : { ...product, id: parentId };
    addToCart(cartProduct, 1, undefined, listingVariant);
    showToast(`Added ${product.name} to cart`);
  };

  const handleToggleWishlist = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    toggleWishlist(product.id);
    showToast(isFavorited ? 'Removed from saved items' : 'Saved to wishlist');
  };

  const handleQuantityChange = (e: React.MouseEvent, nextQuantity: number) => {
    e.stopPropagation();
    e.preventDefault();
    if (cartItem) {
      updateQuantity(parentId, nextQuantity, listingVariant?.id);
    }
  };

  const handleCardClick = () => {
    navigate(`/product/${product.seoSlug || parentId}${listingVariant ? `?variant=${encodeURIComponent(listingVariant.id)}` : ''}`);
  };

  const responsiveImage = isRenderableProductImage(product.image)
    ? getResponsiveProductImage(product.image, imageSizes)
    : null;

  return (
    <div
      onClick={handleCardClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleCardClick();
        }
      }}
      role="link"
      tabIndex={0}
      className={`group relative flex min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-2.5 pb-3 text-[var(--text-primary)] shadow-[var(--shadow-soft)] transition-shadow hover:shadow-md ${className}`}
    >
      <div className={`relative w-full overflow-hidden rounded-2xl bg-[var(--bg-soft)] ${effectiveMode === 'beauty' ? 'aspect-[4/5] lg:aspect-[5/4]' : 'aspect-square lg:aspect-[5/4]'}`}>
        {responsiveImage ? (
          <img
            src={responsiveImage.src}
            srcSet={responsiveImage.srcSet}
            sizes={responsiveImage.sizes}
            alt={product.name}
            width="600"
            height="600"
            decoding="async"
            className={`h-full w-full transition-transform duration-300 group-hover:scale-[1.03] ${effectiveMode === 'beauty' ? 'object-cover' : 'object-contain p-3'}`}
            loading="lazy"
          />
        ) : <div className="h-full w-full animate-pulse bg-[var(--border-color)]" aria-label="Product image unavailable" />}

        <div className="absolute left-3 top-3 z-10 flex flex-col gap-1">
          {(product.discountBadge || product.badge) && (
            <span className="inline-flex w-fit items-center rounded-full border border-[var(--border-color)] bg-[var(--bg-card)] px-2 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-[var(--text-primary)] shadow-sm">
              {product.discountBadge || product.badge}
            </span>
          )}
        </div>

        <button
          onClick={handleToggleWishlist}
          aria-label="Wishlist"
          className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-muted)] shadow-sm transition-all hover:bg-[var(--bg-card-alt)] hover:text-[var(--accent)]"
        >
          <Heart className={`h-3.5 w-3.5 ${isFavorited ? 'fill-[var(--accent)] text-[var(--accent)]' : ''}`} />
        </button>
      </div>

      <div className="mt-2.5 flex flex-1 flex-col gap-2 px-0.5 text-left">
        <h3 className="line-clamp-2 h-10 break-words text-[13px] font-semibold leading-5 text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)]">
          {product.name}
        </h3>

        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  GH₵{price.toFixed(2)}
                </span>
                {showWholesaleBadge && (
                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)]">
                    Wholesale
                  </span>
                )}
                {!showWholesaleBadge && originalPrice && originalPrice > price && (
                  <span className="text-[10px] text-[var(--text-subtle)] line-through">
                    GH₵{originalPrice.toFixed(2)}
                  </span>
                )}
              </div>
            </div>

            <div className="shrink-0" onClick={event => { event.stopPropagation(); }}>
              {cartQuantity > 0 && !product.options?.length ? (
                <div
                  className="flex h-8 items-center overflow-hidden rounded-full bg-[var(--text-primary)] text-[var(--bg-card)] shadow-xs"
                  onClick={event => { event.stopPropagation(); event.preventDefault(); }}
                >
                  <button
                    onClick={event => handleQuantityChange(event, cartQuantity - 1)}
                    className="flex h-8 w-6 sm:w-7 items-center justify-center transition hover:bg-[var(--accent)] active:scale-95"
                    aria-label={`Decrease quantity of ${product.name}`}
                  >
                    <Minus className="h-3 w-3" strokeWidth={2.5} />
                  </button>
                  <span className="min-w-4 px-0.5 text-center text-[11px] font-bold" aria-label={`${cartQuantity} in cart`}>
                    {cartQuantity}
                  </span>
                  <button
                    onClick={event => handleQuantityChange(event, Math.min(product.stockCount, cartQuantity + 1))}
                    disabled={cartQuantity >= product.stockCount}
                    className="flex h-8 w-6 sm:w-7 items-center justify-center transition hover:bg-[var(--accent)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={`Increase quantity of ${product.name}`}
                  >
                    <Plus className="h-3 w-3" strokeWidth={2.5} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleAddToCart}
                  disabled={!product.inStock || product.stockCount <= 0}
                  className="flex h-8 w-8 sm:h-8.5 sm:w-8.5 items-center justify-center rounded-full bg-[var(--text-primary)] text-[var(--bg-card)] shadow-xs transition-all hover:bg-[var(--accent)] hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label={product.options?.length ? `Choose options for ${product.name}` : product.inStock && product.stockCount > 0 ? `Add ${product.name} to cart` : `${product.name} is out of stock`}
                  title={product.options?.length ? "Choose options" : "Add to cart"}
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
