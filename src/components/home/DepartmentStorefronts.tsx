import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Flame } from 'lucide-react';
import { ProductCard } from '../product/ProductCard';
import { useStore } from '../../context/StoreContext';
import { storefrontListings } from '../../lib/storefrontListings';
import { getHeroImageSource } from '../../lib/storefrontImages';

const INITIAL_VISIBLE_PRODUCTS = 12;
const PRODUCTS_PAGE_SIZE = 12;

export const HomePage: React.FC = () => {
  const { products, storeSettings, flashDeals, loading } = useStore();
  const publishedProducts = useMemo(() => storefrontListings(products), [products]);
  const [catalogSort, setCatalogSort] = useState<'featured' | 'newest' | 'price-low' | 'price-high' | 'rating'>('featured');
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_PRODUCTS);
  const homepageSections = storeSettings.homepageSections || {
    flashDeal: true,
    hero: true,
    categories: true,
    bestSellers: true,
    groceryFeed: true,
  };

  const activeFlashDeal = flashDeals
    .filter(deal => deal.isActive && new Date(deal.expiresAt).getTime() > Date.now())
    .slice(0, 1)[0];

  const flashDealProducts = activeFlashDeal?.productIds?.length
    ? activeFlashDeal.productIds.map(id => publishedProducts.find(product => product.id === id)).filter((product): product is typeof publishedProducts[number] => Boolean(product)).map(product => ({
        ...product,
        originalPrice: product.price,
        price: Math.max(0.01, product.price * (1 - activeFlashDeal.discountPercentage / 100)),
        discountBadge: `-${activeFlashDeal.discountPercentage}%`,
        badge: 'Sale' as const,
      })) as typeof publishedProducts
    : [];

  const hotDealIds = new Set(flashDealProducts.map(product => product.id));
  const hotDeals = homepageSections.hotDeals
    ? [...flashDealProducts, ...publishedProducts.filter(product => !hotDealIds.has(product.id) && (product.badge === 'Sale' || (product.originalPrice && product.originalPrice > product.price)))].slice(0, 12)
    : [];
  const fullCollection = useMemo(() => {
    const collection = publishedProducts
      .map((product, index) => ({ product, index }));

    return collection.sort((a, b) => {
      if (catalogSort === 'price-low') return a.product.price - b.product.price;
      if (catalogSort === 'price-high') return b.product.price - a.product.price;
      if (catalogSort === 'rating') return b.product.rating - a.product.rating;
      if (catalogSort === 'newest') return b.index - a.index;
      return a.index - b.index;
    }).map(item => item.product);
  }, [publishedProducts, catalogSort]);
  const displayedCollection = useMemo(() => {
    const hotDealIdSet = new Set(hotDeals.map(hotDeal => hotDeal.id));
    const remaining = fullCollection.filter(product => !hotDealIdSet.has(product.id));
    return remaining.length > 0 ? remaining : fullCollection;
  }, [fullCollection, hotDeals]);
  const visibleCollection = useMemo(
    () => displayedCollection.slice(0, visibleCount),
    [displayedCollection, visibleCount],
  );
  const heroImage = getHeroImageSource(storeSettings.heroImage);

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-primary)]">
      {/* Announcement Banner */}
      {storeSettings.announcementVisible && storeSettings.announcementText && (
        <div 
          className="w-full px-3 py-2 text-center text-xs font-semibold text-white sm:px-4 sm:py-3"
          style={{ backgroundColor: storeSettings.announcementBg || '#B27A52' }}
        >
          {storeSettings.announcementText}
        </div>
      )}

      <main className="mx-auto max-w-[1280px] space-y-8 px-4 pb-24 sm:space-y-12 sm:px-6 sm:pb-14">
        {/* Flash Deal Banner */}
        {homepageSections.flashDeal && activeFlashDeal && (
          <section key={activeFlashDeal.id} className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-[var(--accent)]/35 border-l-4 border-l-[var(--accent)] bg-[var(--bg-card-alt)] p-3 text-[var(--text-primary)] sm:p-4">
            <div className="flex items-center gap-2.5">
              <Flame className="h-5 w-5 shrink-0 text-[var(--accent)]" />
              <div className="min-w-0">
                <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-[var(--accent)]">{activeFlashDeal.badgeText || 'Flash Sale'}</p>
                <p className="break-words text-sm font-bold text-[var(--text-primary)] sm:text-base">{activeFlashDeal.title}</p>
              </div>
            </div>
            <Link to="/offers" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-bold uppercase tracking-[0.12em] text-white transition hover:bg-[var(--accent-strong)]">
              -{activeFlashDeal.discountPercentage}% <ArrowRight className="h-3 w-3" />
            </Link>
          </section>
        )}

        {/* Editorial storefront introduction */}
        {homepageSections.hero && (
          <section
            className="editorial-hero relative mt-4 aspect-[4/3] min-h-[18rem] overflow-hidden rounded-[1.75rem] border border-white/20 bg-[var(--bg-soft)] shadow-[0_24px_60px_rgba(32,19,17,0.12)] sm:mt-6 sm:min-h-0 sm:aspect-[16/9] lg:aspect-[21/9]"
            aria-label="Store hero"
          >
            <picture>
              {heroImage.mobileSrcSet && (
                <source
                  media="(max-width: 639px)"
                  srcSet={heroImage.mobileSrcSet}
                  sizes={heroImage.mobileSizes}
                  type="image/webp"
                />
              )}
              <img
                src={heroImage.src}
                srcSet={heroImage.srcSet}
                sizes={heroImage.sizes}
                alt=""
                width={1600}
                height={900}
                fetchPriority="high"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover"
              />
            </picture>
            <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/35 to-black/10" />
            <div className="absolute inset-0 flex max-w-xl flex-col justify-end px-5 py-6 text-white sm:px-10 sm:py-14 lg:px-14">
              <h1 className="max-w-[12ch] break-words font-display text-2xl leading-[1.05] sm:text-4xl lg:text-5xl">
                {storeSettings.heroHeadline || 'Beauty essentials for a better you.'}
              </h1>
              <p className="mt-4 max-w-md break-words text-sm leading-6 text-white/85 sm:mt-5 sm:text-[0.95rem] sm:leading-7">
                {storeSettings.heroSubtitle || 'Skincare, fragrance, and everyday essentials chosen for a cleaner, easier routine.'}
              </p>
              <Link to="/shop" className="mt-5 inline-flex min-h-10 w-fit items-center gap-2 rounded-full bg-white px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#2385ad] shadow-lg transition hover:bg-[var(--accent)] hover:text-white sm:mt-8 sm:rounded-none sm:bg-transparent sm:px-0 sm:py-0 sm:text-white sm:shadow-none sm:border-b sm:border-white/80 sm:hover:border-[var(--accent)] sm:hover:text-[var(--accent)]">
                {storeSettings.heroButtonText || 'Shop now'} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </section>
        )}

        {/* Hot deals: horizontal on mobile and desktop so the row stays compact. */}
        {homepageSections.hotDeals && (loading || hotDeals.length > 0) && (
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-primary)]">{storeSettings.homepageHotDealsTitle || 'Hot deals'}</h2>
              </div>
              <Link to="/offers" className="text-[10px] font-bold text-[var(--accent-strong)] hover:underline">
                See all →
              </Link>
            </div>
            <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-4">
              {loading && hotDeals.length === 0
                ? Array.from({ length: 4 }).map((_, index) => (
                    <div key={index} className="w-[min(72vw,17rem)] shrink-0 snap-start rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-2.5 pb-3 shadow-[var(--shadow-soft)] sm:w-[15rem] lg:w-[16rem]" aria-hidden="true">
                      <div className="aspect-[4/5] w-full animate-pulse rounded-2xl bg-[var(--bg-soft)] lg:aspect-[5/4]" />
                      <div className="mt-2.5 space-y-2 px-0.5">
                        <div className="h-10 animate-pulse rounded bg-[var(--bg-soft)]" />
                        <div className="flex items-center justify-between gap-2">
                          <div className="h-5 w-20 animate-pulse rounded bg-[var(--bg-soft)]" />
                          <div className="h-8 w-8 animate-pulse rounded-full bg-[var(--bg-soft)]" />
                        </div>
                      </div>
                    </div>
                  ))
                : hotDeals.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      imageSizes="(max-width: 378px) calc(72vw - 1.375rem), (max-width: 639px) 15.625rem, (max-width: 1023px) 13.625rem, 14.625rem"
                      className="w-[min(72vw,17rem)] shrink-0 snap-start sm:w-[15rem] lg:w-[16rem]"
                    />
                  ))}
            </div>
          </section>
        )}

        <section className="space-y-4 border-t border-[var(--border-color)] pt-6" aria-label="Store products">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm sm:text-base font-bold uppercase tracking-[0.12em] text-[var(--text-primary)]">
              All Products
            </h2>
            <div className="flex flex-wrap gap-2">
              <select aria-label="Sort collection" value={catalogSort} onChange={event => { setCatalogSort(event.target.value as typeof catalogSort); setVisibleCount(INITIAL_VISIBLE_PRODUCTS); }} className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]">
                <option value="featured">Featured</option>
                <option value="newest">Newest first</option>
                <option value="price-low">Price: low to high</option>
                <option value="price-high">Price: high to low</option>
                <option value="rating">Top rated</option>
              </select>
            </div>
          </div>
          {loading ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 lg:gap-x-5">
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="space-y-3 animate-pulse">
                  <div className="aspect-square rounded-2xl bg-stone-200 dark:bg-stone-800" />
                  <div className="h-4 w-3/4 rounded bg-stone-200 dark:bg-stone-800" />
                  <div className="h-4 w-1/2 rounded bg-stone-200 dark:bg-stone-800" />
                </div>
              ))}
            </div>
          ) : displayedCollection.length > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 lg:gap-x-5">
                {visibleCollection.map(product => <ProductCard key={product.id} product={product} />)}
              </div>
              {visibleCount < displayedCollection.length && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount(count => Math.min(displayedCollection.length, count + PRODUCTS_PAGE_SIZE))}
                    className="rounded-full border border-[var(--border-color)] bg-[var(--bg-card)] px-5 py-2.5 text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-primary)] shadow-[var(--shadow-soft)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    Show more products ({displayedCollection.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="py-16 text-center text-sm text-[var(--text-subtle)]">
              No products found in the catalog.
            </div>
          )}
        </section>

      </main>
    </div>
  );
};
